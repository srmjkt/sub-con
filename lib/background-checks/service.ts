// Background Check Service
// Orchestrates third-party background check requests with full
// consent audit trail and compliance tracking.
//
// LEGAL NOTICE: This service does NOT perform background checks itself.
// It only tracks requests and stores results from a third-party
// FCRA-compliant provider (Checkr, HireRight, Sterling, etc.).
//
// Before using this module:
// 1. Obtain written consent from each subject
// 2. Configure a licensed background check provider
// 3. Follow FCRA (US) / GDPR (EU) / local privacy laws
// 4. Provide adverse action notices when required

import { prisma } from '@/lib/prisma'
import { BackgroundCheckProvider, BackgroundCheckRequestInput } from './provider'

export interface CreateBackgroundCheckInput {
  providerId: string
  subjectName: string
  subjectEmail?: string
  packageType: 'BASIC' | 'STANDARD' | 'PREMIUM' | 'CUSTOM'
  consentGiven: boolean
  consentDate: Date
  consentIp?: string
  consentMethod: 'electronic' | 'paper' | 'verbal'
  consentDocumentUrl?: string
  requestedById: string
}

export interface BackgroundCheckRequestSummary {
  id: string
  providerName: string
  subjectName: string
  subjectEmail?: string
  packageType: string
  status: string
  overallStatus?: string
  createdAt: Date
  updatedAt: Date
}

export async function getProviders() {
  return prisma.backgroundCheckProvider.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
  })
}

export async function createBackgroundCheckRequest(input: CreateBackgroundCheckInput) {
  if (!input.consentGiven) {
    throw new Error('Consent must be given before requesting a background check')
  }

  const consent = await prisma.consentRecord.create({
    data: {
      subjectName: input.subjectName,
      subjectEmail: input.subjectEmail,
      subjectIp: input.consentIp,
      consentType: 'employment',
      consentGiven: input.consentGiven,
      consentDate: input.consentDate,
      consentMethod: input.consentMethod,
      consentDocumentUrl: input.consentDocumentUrl,
    },
  })

  const request = await prisma.backgroundCheckRequest.create({
    data: {
      providerId: input.providerId,
      subjectName: input.subjectName,
      subjectEmail: input.subjectEmail,
      packageType: input.packageType,
      status: 'PENDING',
      consentGiven: true,
      consentDate: input.consentDate,
      consentIp: input.consentIp,
      requestedById: input.requestedById,
    },
    include: {
      provider: true,
    },
  })

  await prisma.consentRecord.update({
    where: { id: consent.id },
    data: {
      backgroundCheckRequestId: request.id,
    },
  })

  return request
}

export async function submitToProvider(requestId: string): Promise<{ externalId: string; resultUrl?: string }> {
  const request = await prisma.backgroundCheckRequest.findUnique({
    where: { id: requestId },
    include: { provider: true },
  })

  if (!request) {
    throw new Error('Background check request not found')
  }

  if (!request.provider.isActive) {
    throw new Error('Background check provider is not active')
  }

  if (request.status !== 'PENDING') {
    throw new Error(`Request is already ${request.status.toLowerCase()}`)
  }

  const provider = await instantiateProvider(request.provider)

  const input: BackgroundCheckRequestInput = {
    subjectName: request.subjectName,
    subjectEmail: request.subjectEmail ?? undefined,
    packageType: request.packageType,
    consentGiven: true,
    consentDate: request.consentDate!,
    consentIp: request.consentIp ?? undefined,
    consentMethod: 'electronic',
    consentDocumentUrl: undefined,
  }

  const { externalId, resultUrl } = await provider.submitRequest(input)

  const updated = await prisma.backgroundCheckRequest.update({
    where: { id: requestId },
    data: {
      status: 'IN_PROGRESS',
      externalId,
      resultUrl,
    },
  })

  return { externalId, resultUrl: updated.resultUrl ?? undefined }
}

export async function pollProviderStatus(requestId: string) {
  const request = await prisma.backgroundCheckRequest.findUnique({
    where: { id: requestId },
    include: { provider: true },
  })

  if (!request) {
    throw new Error('Background check request not found')
  }

  if (!request.externalId) {
    throw new Error('Request has not been submitted to provider yet')
  }

  const provider = await instantiateProvider(request.provider)
  const status = await provider.checkStatus(request.externalId)

  const updated = await prisma.backgroundCheckRequest.update({
    where: { id: requestId },
    data: {
      status: mapProviderStatus(status.status),
    },
  })

  if (status.status === 'completed' && status.result) {
    await storeResult(requestId, status.result)
  }

  return updated
}

async function storeResult(requestId: string, result: any) {
  const existing = await prisma.backgroundCheckResult.findUnique({
    where: { requestId },
  })

  const data = {
    providerReportId: result.providerReportId,
    overallStatus: result.overallStatus,
    summary: result.summary,
    rawData: result.rawData,
    criminalRecord: result.criminalRecord,
    civilRecord: result.civilRecord,
    sexOffenderRegistry: result.sexOffenderRegistry,
    globalWatchlist: result.globalWatchlist,
    nationalSexOffender: result.nationalSexOffender,
    countyCriminal: result.countyCriminal,
    federalCriminal: result.federalCriminal,
    employmentVerification: result.employmentVerification,
    educationVerification: result.educationVerification,
  }

  if (existing) {
    return prisma.backgroundCheckResult.update({
      where: { requestId },
      data: {
        ...data,
        updatedAt: new Date(),
      },
    })
  }

  return prisma.backgroundCheckResult.create({
    data: {
      requestId,
      ...data,
    },
  })
}

function mapProviderStatus(status: string): 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'CANCELLED' {
  switch (status.toLowerCase()) {
    case 'pending': return 'PENDING'
    case 'in_progress': return 'IN_PROGRESS'
    case 'completed': return 'COMPLETED'
    case 'failed': return 'FAILED'
    case 'cancelled': return 'CANCELLED'
    default: return 'PENDING'
  }
}

export async function getBackgroundCheckRequests({
  page = 1,
  limit = 20,
  status,
  providerId,
}: {
  page?: number
  limit?: number
  status?: string
  providerId?: string
}) {
  const where: Record<string, unknown> = {}
  if (status) where.status = status
  if (providerId) where.providerId = providerId

  const [requests, total] = await Promise.all([
    prisma.backgroundCheckRequest.findMany({
      where,
      include: {
        provider: { select: { id: true, name: true } },
        results: true,
        requestedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.backgroundCheckRequest.count({ where }),
  ])

  return {
    requests: requests.map((r) => ({
      id: r.id,
      providerName: r.provider.name,
      subjectName: r.subjectName,
      subjectEmail: r.subjectEmail,
      packageType: r.packageType,
      status: r.status,
      overallStatus: r.results?.overallStatus,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      requestedBy: r.requestedBy,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  }
}

export async function getConsentRecords({
  page = 1,
  limit = 20,
  subjectEmail,
  consentType,
}: {
  page?: number
  limit?: number
  subjectEmail?: string
  consentType?: string
}) {
  const where: Record<string, unknown> = {}
  if (subjectEmail) where.subjectEmail = subjectEmail
  if (consentType) where.consentType = consentType

  const [records, total] = await Promise.all([
    prisma.consentRecord.findMany({
      where,
      include: {
        backgroundCheckRequest: { select: { id: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.consentRecord.count({ where }),
  ])

  return { records, total, page, limit, totalPages: Math.ceil(total / limit) }
}

async function instantiateProvider(provider: any): Promise<BackgroundCheckProvider> {
  throw new Error(
    `Background check provider "${provider.name}" is not implemented. ` +
    'Please implement the provider integration in lib/background-checks/provider.ts'
  )
}