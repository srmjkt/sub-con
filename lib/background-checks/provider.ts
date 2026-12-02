// Third-Party Background Check Provider Interface
// This module defines a contract for integrating with FCRA-compliant
// background check providers (Checkr, HireRight, Sterling, etc.).
// 
// IMPORTANT: This module does NOT scrape personal data or perform
// background checks itself. It only tracks requests and results
// from a third-party provider that you configure.

export interface BackgroundCheckProviderConfig {
  name: string
  apiKey: string
  apiSecret?: string
  baseUrl?: string
}

export interface BackgroundCheckRequestInput {
  subjectName: string
  subjectEmail?: string
  packageType: 'BASIC' | 'STANDARD' | 'PREMIUM' | 'CUSTOM'
  consentGiven: boolean
  consentDate: Date
  consentIp?: string
  consentMethod: 'electronic' | 'paper' | 'verbal'
  consentDocumentUrl?: string
}

export interface BackgroundCheckResultOutput {
  providerReportId?: string
  overallStatus?: string // 'clear', 'consider', 'attention'
  summary?: string
  rawData?: Record<string, unknown>
  criminalRecord?: boolean
  civilRecord?: boolean
  sexOffenderRegistry?: boolean
  globalWatchlist?: boolean
  nationalSexOffender?: boolean
  countyCriminal?: boolean
  federalCriminal?: boolean
  employmentVerification?: boolean
  educationVerification?: boolean
}

export interface BackgroundCheckProvider {
  name: string
  isActive: boolean

  /**
   * Submit a background check request to the provider.
   * Returns the provider's reference ID and result URL.
   */
  submitRequest(input: BackgroundCheckRequestInput): Promise<{
    externalId: string
    resultUrl?: string
  }>

  /**
   * Poll the provider for the status of a background check.
   */
  checkStatus(externalId: string): Promise<{
    status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled'
    result?: BackgroundCheckResultOutput
  }>

  /**
   * Retrieve the full result of a completed background check.
   */
  getResult(externalId: string): Promise<BackgroundCheckResultOutput>
}

/**
 * Base class for background check providers.
 * Extend this to integrate with a specific provider (Checkr, HireRight, etc.).
 */
export abstract class BaseBackgroundCheckProvider implements BackgroundCheckProvider {
  abstract name: string
  abstract isActive: boolean
  protected config: BackgroundCheckProviderConfig

  constructor(config: BackgroundCheckProviderConfig) {
    this.config = config
  }

  abstract submitRequest(input: BackgroundCheckRequestInput): Promise<{
    externalId: string
    resultUrl?: string
  }>

  abstract checkStatus(externalId: string): Promise<{
    status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled'
    result?: BackgroundCheckResultOutput
  }>

  abstract getResult(externalId: string): Promise<BackgroundCheckResultOutput>
}

/**
 * Example provider integration for Checkr.
 * Uncomment and fill in with your actual Checkr API credentials.
 */
export class CheckrProvider extends BaseBackgroundCheckProvider {
  name = 'Checkr'
  isActive = false // Set to true only after configuring credentials

  constructor() {
    super({
      name: 'Checkr',
      apiKey: process.env.CHECKR_API_KEY || '',
      baseUrl: 'https://api.checkr.com',
    })
  }

  async submitRequest(input: BackgroundCheckRequestInput): Promise<{
    externalId: string
    resultUrl?: string
  }> {
    if (!this.config.apiKey) {
      throw new Error('Checkr API key not configured')
    }

    // Example Checkr API call structure:
    // const res = await fetch(`${this.config.baseUrl}/v1/candidates`, {
    //   method: 'POST',
    //   headers: {
    //     'Authorization': `Bearer ${this.config.apiKey}`,
    //     'Content-Type': 'application/json',
    //   },
    //   body: JSON.stringify({
    //     first_name: input.subjectName.split(' ')[0],
    //     last_name: input.subjectName.split(' ').slice(1).join(' '),
    //     email: input.subjectEmail,
    //   }),
    // })

    throw new Error('Checkr provider not yet implemented — configure your API integration')
  }

  async checkStatus(externalId: string): Promise<{
    status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled'
    result?: BackgroundCheckResultOutput
  }> {
    throw new Error('Checkr provider not yet implemented')
  }

  async getResult(externalId: string): Promise<BackgroundCheckResultOutput> {
    throw new Error('Checkr provider not yet implemented')
  }
}