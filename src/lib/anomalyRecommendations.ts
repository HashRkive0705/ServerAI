type CoverEvidence = { observed: number; baseline: number; threshold?: number; sampleCount?: number }

export function recommendCoverReview(evidence: CoverEvidence) {
  const { observed, baseline, threshold, sampleCount } = evidence
  if (!Number.isFinite(observed) || !Number.isFinite(baseline) || observed < 0 || baseline < 0 ||
      typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold < 5 || sampleCount !== 8) return null
  const difference = observed - baseline
  if (Math.abs(difference) <= threshold) return null
  return {
    difference,
    steps: difference > 0
      ? ['Verify completed booking and group counts for the flagged date.', 'Check for events or group bookings. Review staffing and prep if the increase is expected to recur.']
      : ['Check late status updates, cancellations, and missed booking records.', 'Verify closures or service changes before adjusting staffing or prep.']
  }
}
