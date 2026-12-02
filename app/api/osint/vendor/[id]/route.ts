import { NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET /api/osint/vendor/:id — get single vendor verification
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  const verification = await prisma.vendorVerification.findUnique({
    where: { id },
    include: {
      findings: true,
      verifiedBy: { select: { id: true, name: true, email: true } },
      source: { select: { id: true, name: true, type: true, target: true } },
    },
  })

  if (!verification) {
    return NextResponse.json({ error: 'Vendor verification not found' }, { status: 404 })
  }

  return NextResponse.json({ verification })
}

// PATCH /api/osint/vendor/:id — update vendor verification (status, risk level)
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session || session.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden: ADMIN only' }, { status: 403 })
  }

  const { id } = await params
  try {
    const body = await request.json()
    const { status, riskLevel, riskScore } = body

    const updateData: Record<string, unknown> = {}
    if (status) updateData.status = status
    if (riskLevel) updateData.riskLevel = riskLevel
    if (riskScore !== undefined) updateData.riskScore = riskScore

    const verification = await prisma.vendorVerification.update({
      where: { id },
      data: updateData,
      include: {
        findings: true,
      },
    })

    return NextResponse.json({ verification })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    )
  }
}

// DELETE /api/osint/vendor/:id — delete a vendor verification
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session || session.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden: ADMIN only' }, { status: 403 })
  }

  const { id } = await params
  try {
    await prisma.vendorVerification.delete({
      where: { id },
    })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    )
  }
}