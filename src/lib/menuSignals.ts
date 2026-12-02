export function menuVolumeSignal(previous: number, latest: number, excludedLines: number) {
  if (excludedLines !== 0 || !Number.isSafeInteger(previous) || !Number.isSafeInteger(latest) ||
      previous < 20 || latest < 0) return null
  const change = latest - previous
  if (Math.abs(change) * 100 < previous * 40) return null
  return change > 0 ? 'review_supply' : 'review_availability'
}
