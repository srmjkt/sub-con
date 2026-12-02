import { NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { verifyVendor } from '@/lib/osint/collectors/vendor'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET /api/osint/vendor — list vendor verifications
export async function GET(request: Request) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const page = Number(searchParams.get('page') || '1')
  const limit = Number(searchParams.get('limit') || '20')
  const status = searchParams.get('status') || undefined
  const riskLevel = searchParams.get('riskLevel') || undefined
  const search = searchParams.get('search') || undefined

  const where: Record<string, unknown> = {}
  if (status) where.status = status
  if (riskLevel) where.riskLevel = riskLevel
  if (search) {
    where.OR = [
      { vendorName: { contains: search, mode: 'insensitive' } },
      { domain: { contains: search, mode: 'insensitive' } },
    ]
  }

  const [verifications, total] = await Promise.all([
    prisma.vendorVerification.findMany({
      where,
      include: {
        findings: true,
        verifiedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.vendorVerification.count({ where }),
  ])

  return NextResponse.json({
    verifications,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  })
}

// POST /api/osint/vendor — create a new vendor verification
export async function POST(request: Request) {
  const session = await getSession()
  if (!session || session.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden: ADMIN only' }, { status: 403 })
  }

  try {
    const body = await request.json()
    const { vendorName, domain, whoisApiKey } = body

    if (!vendorName) {
      return NextResponse.json({ error: 'vendorName is required' }, { status: 400 })
    }

    // Run passive verification
    const result = await verifyVendor({ vendorName, domain, whoisApiKey })

    // Persist to database
    const verification = await prisma.vendorVerification.create({
      data: {
        vendorName,
        domain: domain || null,
        status: result.status,
        riskScore: result.riskScore,
        riskLevel: result.riskLevel,
        verifiedAt: new Date(),
        verifiedById: session.userId,
        findings: {
          create: result.findings.map((f) => ({
            title: f.title,
            description: f.description || null,
            severity: f.severity,
            category: f.category,
            evidence: (f.evidence || undefined) as any,
          })),
        },
      },
      include: {
        findings: true,
        verifiedBy: { select: { id: true, name: true } },
      },
    })

    return NextResponse.json({ verification }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    )
  }
}