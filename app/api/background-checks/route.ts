import { NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import {
  getProviders,
  createBackgroundCheckRequest,
  getBackgroundCheckRequests,
} from '@/lib/background-checks'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET /api/background-checks — list requests with filters
export async function GET(request: Request) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const page = Number(searchParams.get('page') || '1')
  const limit = Number(searchParams.get('limit') || '20')
  const status = searchParams.get('status') || undefined
  const providerId = searchParams.get('providerId') || undefined

  const result = await getBackgroundCheckRequests({ page, limit, status, providerId })
  return NextResponse.json(result)
}

// POST /api/background-checks — create a new background check request
export async function POST(req: Request) {
  const session = await getSession()
  if (!session || session.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden: ADMIN only' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const {
      providerId,
      subjectName,
      subjectEmail,
      packageType,
      consentGiven,
      consentDate,
      consentIp,
      consentMethod,
      consentDocumentUrl,
    } = body

    if (!providerId || !subjectName) {
      return NextResponse.json(
        { error: 'providerId and subjectName are required' },
        { status: 400 }
      )
    }

    if (!consentGiven) {
      return NextResponse.json(
        { error: 'Consent must be given before requesting a background check' },
        { status: 400 }
      )
    }

    const requestData = {
      providerId,
      subjectName,
      subjectEmail,
      packageType,
      consentGiven,
      consentDate: consentDate ? new Date(consentDate) : new Date(),
      consentIp,
      consentMethod,
      consentDocumentUrl,
      requestedById: session.userId,
    }

    const bgRequest = await createBackgroundCheckRequest(requestData)
    return NextResponse.json({ request: bgRequest }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    )
  }
}