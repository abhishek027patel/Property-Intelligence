import type { Finding } from '@pi/domain/property'
import { confidenceLabel, verificationLabel, type ConfidenceBand, type Severity } from '@pi/domain/trust'

export const severityText: Record<Severity, string> = { CRITICAL: 'Critical concern', HIGH: 'High concern', MEDIUM: 'Medium concern', LOW: 'Low concern' }
export const bandWord: Record<ConfidenceBand, 'High' | 'Medium' | 'Low'> = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' }
export const bandTone: Record<ConfidenceBand, 'high' | 'medium' | 'low'> = { HIGH: 'high', MEDIUM: 'medium', LOW: 'low' }
export const reviewText: Record<Finding['professionalReview'], string> = { NOT_REQUIRED: 'No professional review needed', REQUIRED: 'Professional review required', COMPLETED: 'Professionally reviewed' }
export { confidenceLabel, verificationLabel }

export function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export const recordVerificationText: Record<'OWNER_REPORTED' | 'DOCUMENT_RECORDED' | 'INSPECTOR_OBSERVED' | 'PROFESSIONALLY_VERIFIED', string> = {
  OWNER_REPORTED: 'Owner reported',
  DOCUMENT_RECORDED: 'Document recorded',
  INSPECTOR_OBSERVED: 'Inspector observed',
  PROFESSIONALLY_VERIFIED: 'Professionally verified',
}
export const answerStateText: Record<'GROUNDED' | 'PARTIAL_EVIDENCE' | 'INSUFFICIENT_DATA' | 'REVIEW_REQUIRED', string> = {
  GROUNDED: 'Grounded in the record',
  PARTIAL_EVIDENCE: 'Partial evidence',
  INSUFFICIENT_DATA: 'Not enough data',
  REVIEW_REQUIRED: 'Needs professional review',
}
