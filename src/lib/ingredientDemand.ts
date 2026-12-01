interface Observation {
  target_day: string
  observed_day: string
  quantity: number | null
}

const dayMs = 86_400_000
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

export function ingredientDemand(rows: readonly Observation[]) {
  if (rows.length !== 8) return null
  const date = rows[0].target_day
  const target = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(target)) return null
  const quantities: number[] = []
  for (const [index, row] of rows.entries()) {
    const expected = new Date(target - (8 - index) * 7 * dayMs).toISOString().slice(0, 10)
    if (row.target_day !== date || row.observed_day !== expected ||
        row.quantity === null || !Number.isFinite(row.quantity) || row.quantity <= 0) return null
    quantities.push(row.quantity)
  }
  // Evaluate each week using only the preceding four observations.
  const errors = quantities.slice(4).map((actual, index) =>
    Math.abs(actual - mean(quantities.slice(index, index + 4))))
  const estimate = mean(quantities.slice(-4))
  const mae = mean(errors)
  if (!Number.isFinite(estimate) || !Number.isFinite(mae)) return null
  return { date, estimate, mae, evaluationWeeks: errors.length }
}

export function ingredientStockGap(estimatedUsage: number, currentStock: number, minimumStock: number) {
  if (![estimatedUsage, currentStock, minimumStock].every(Number.isFinite) ||
      estimatedUsage < 0 || minimumStock < 0) return null
  const gap = estimatedUsage + minimumStock - currentStock
  return Number.isFinite(gap) ? Math.max(0, gap) : null
}
