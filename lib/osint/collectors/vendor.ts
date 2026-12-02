// Vendor / Organizational Verification Collector
// Passive, public-only checks for business due diligence:
// - WHOIS domain registration data
// - SSL certificate inspection
// - Domain age estimation
// - Public infrastructure exposure
// No scraping behind login, no personal data collection.

import type { VendorRiskLevel, VendorVerificationStatus } from '@prisma/client'

interface WhoisInfo {
  domain: string
  registrar?: string
  createdDate?: string
  updatedDate?: string
  expiryDate?: string
  status?: string[]
  nameServers?: string[]
}

interface SslInfo {
  domain: string
  validFrom?: string
  validTo?: string
  issuer?: string
  subject?: string
  fingerprint?: string
  isValid: boolean
}

interface DnsInfo {
  domain: string
  aRecords: string[]
  mxRecords: string[]
  txtRecords: string[]
}

async function fetchWhois(domain: string, apiKey?: string): Promise<WhoisInfo | null> {
  try {
    const url = `https://www.whoisxmlapi.com/whoisserver/WhoisService?apiKey=${apiKey || 'demo'}&domainName=${encodeURIComponent(domain)}&outputFormat=JSON`
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) return null
    const data = await res.json()
    const record = data.WhoisRecord || {}

    return {
      domain: record.domainName || domain,
      registrar: record.registrar?.name,
      createdDate: record.createdDate,
      updatedDate: record.updatedDate,
      expiryDate: record.expiresDate,
      status: record.status,
      nameServers: record.nameServers?.hostNames,
    }
  } catch {
    return null
  }
}

async function fetchSslInfo(domain: string): Promise<SslInfo> {
  const result: SslInfo = {
    domain,
    isValid: false,
  }

  try {
    const res = await fetch(`https://${domain}`, {
      signal: AbortSignal.timeout(10000),
    })
    result.isValid = res.ok || res.status === 0
  } catch {
    result.isValid = false
  }

  try {
    const ctUrl = `https://crt.sh/?q=${encodeURIComponent(domain)}&output=json`
    const ctRes = await fetch(ctUrl, { signal: AbortSignal.timeout(10000) })
    if (ctRes.ok) {
      const ctData = await ctRes.json()
      if (Array.isArray(ctData) && ctData.length > 0) {
        const latest = ctData[0]
        result.issuer = latest.issuer_name
        result.validFrom = latest.not_before
        result.validTo = latest.not_after
      }
    }
  } catch {
    // CT lookup failed — not critical
  }

  return result
}

async function fetchDnsInfo(domain: string): Promise<DnsInfo> {
  const result: DnsInfo = {
    domain,
    aRecords: [],
    mxRecords: [],
    txtRecords: [],
  }

  async function queryRecord(type: 'A' | 'MX' | 'TXT'): Promise<string[]> {
    try {
      const url = `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=${type === 'A' ? 1 : type === 'MX' ? 15 : 16}`
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) return []
      const json = await res.json()
      if (json.Status !== 0 || !json.Answer) return []
      const typeMap: Record<string, number> = { A: 1, MX: 15, TXT: 16 }
      return json.Answer.filter((a: any) => a.Type === typeMap[type]).map((a: any) => a.data)
    } catch {
      return []
    }
  }

  result.aRecords = await queryRecord('A')
  result.mxRecords = await queryRecord('MX')
  result.txtRecords = await queryRecord('TXT')

  return result
}

function calculateDomainAge(createdDate?: string): { days: number; years: number } {
  if (!createdDate) return { days: 0, years: 0 }
  try {
    const created = new Date(createdDate)
    const now = new Date()
    const days = Math.floor((now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24))
    return { days, years: Math.floor(days / 365) }
  } catch {
    return { days: 0, years: 0 }
  }
}

function riskLevelFromScore(score: number): VendorRiskLevel {
  if (score >= 75) return 'CRITICAL'
  if (score >= 50) return 'HIGH'
  if (score >= 25) return 'MEDIUM'
  return 'LOW'
}

export async function verifyVendor({
  vendorName,
  domain,
  whoisApiKey,
}: {
  vendorName: string
  domain?: string
  whoisApiKey?: string
}): Promise<{
  status: VendorVerificationStatus
  riskScore: number
  riskLevel: VendorRiskLevel
  findings: Array<{
    title: string
    description?: string
    severity: VendorRiskLevel
    category: string
    evidence?: Record<string, unknown>
  }>
  rawData: Record<string, unknown>
}> {
  const findings: Array<{
    title: string
    description?: string
    severity: VendorRiskLevel
    category: string
    evidence?: Record<string, unknown>
  }> = []

  let riskScore = 0
  const rawData: Record<string, unknown> = {
    vendorName,
    domain,
    verifiedAt: new Date().toISOString(),
  }

  if (domain) {
    const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0]

    const [whois, ssl, dns] = await Promise.all([
      whoisApiKey ? fetchWhois(cleanDomain, whoisApiKey) : Promise.resolve(null as WhoisInfo | null),
      fetchSslInfo(cleanDomain),
      fetchDnsInfo(cleanDomain),
    ])

    rawData.whois = whois
    rawData.ssl = ssl
    rawData.dns = dns

    const age = whois ? calculateDomainAge(whois.createdDate) : { days: 0, years: 0 }
    if (age.years < 1) {
      findings.push({
        title: 'Newly registered domain',
        description: `Domain ${cleanDomain} was registered ${age.days} days ago (${age.years} years)`,
        severity: 'HIGH',
        category: 'domain_age',
        evidence: { domain: cleanDomain, createdDate: whois?.createdDate, days: age.days },
      })
      riskScore += 30
    } else if (age.years < 3) {
      findings.push({
        title: 'Relatively new domain',
        description: `Domain ${cleanDomain} registered ${age.years} years ago`,
        severity: 'MEDIUM',
        category: 'domain_age',
        evidence: { domain: cleanDomain, years: age.years },
      })
      riskScore += 15
    } else {
      findings.push({
        title: 'Established domain',
        description: `Domain ${cleanDomain} registered ${age.years} years ago`,
        severity: 'LOW',
        category: 'domain_age',
        evidence: { domain: cleanDomain, years: age.years },
      })
    }

    if (!ssl.isValid) {
      findings.push({
        title: 'No valid SSL certificate',
        description: `Domain ${cleanDomain} does not appear to have a valid HTTPS certificate`,
        severity: 'HIGH',
        category: 'ssl_cert',
        evidence: { domain: cleanDomain },
      })
      riskScore += 25
    } else {
      findings.push({
        title: 'SSL certificate present',
        description: `Domain ${cleanDomain} has HTTPS enabled`,
        severity: 'LOW',
        category: 'ssl_cert',
        evidence: { domain: cleanDomain, issuer: ssl.issuer },
      })
    }

    if (dns.mxRecords.length === 0) {
      findings.push({
        title: 'No MX records found',
        description: `Domain ${cleanDomain} has no mail exchange records — may not accept email`,
        severity: 'MEDIUM',
        category: 'dns_mx',
        evidence: { domain: cleanDomain },
      })
      riskScore += 10
    }

    if (dns.aRecords.length === 0) {
      findings.push({
        title: 'No A records found',
        description: `Domain ${cleanDomain} resolves to no IP addresses`,
        severity: 'HIGH',
        category: 'dns_a',
        evidence: { domain: cleanDomain },
      })
      riskScore += 20
    }

    rawData.domainAge = age
  }

  let status: VendorVerificationStatus = 'VERIFIED'
  if (riskScore >= 75) status = 'FLAGGED'
  else if (riskScore === 0 && !domain) status = 'PENDING'

  const riskLevel = riskLevelFromScore(riskScore)

  return {
    status,
    riskScore: Math.min(riskScore, 100),
    riskLevel,
    findings,
    rawData,
  }
}