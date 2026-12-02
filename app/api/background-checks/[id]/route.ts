import { NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import {
  submitToProvider,
  pollProviderStatus,
} from '@/lib/background-checks'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// POST /api/background-checks/:id/submit — submit to provider
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session || session.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden: ADMIN only' }, { status: 403 })
  }

  const { id } = await params
  const { searchParams } = new URL(request.url)
  const action = searchParams.get('action')

  try {
    if (action === 'submit') {
      const result = await submitToProvider(id)
      return NextResponse.json({ result })
    }

    if (action === 'poll') {
      const result = await pollProviderStatus(id)
      return NextResponse.json({ request: result })
    }

    return NextResponse.json(
      { error: 'Invalid action. Use ?action=submit or ?action=poll' },
      { status: 400 }
    )
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    )
  }
}

// GET /api/background-checks/:id — get single request with result
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  const requestData = await prisma.backgroundCheckRequest.findUnique({
    where: { id },
    include: {
      provider: true,
      results: true,
      requestedBy: { select: { id: true, name: true, email: true } },
    },
  })

  if (!requestData) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 })
  }

  return NextResponse.json({ request: requestData })
}