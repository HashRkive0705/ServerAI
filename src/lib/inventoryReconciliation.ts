export interface ReconciliationRow {
  id: string
  name: string
  unit: string
  current_stock: number
  net_movement: number
  recipe_usage: number
  last_counted_stock: number | null
  last_counted_at: string | null
}

const columns = [
  'Ingredient ID', 'Ingredient', 'Unit', 'Current stock', 'Net movement (30 days)',
  'Net recipe usage (30 days)', 'Last physical count', 'Last count timestamp'
]

function csvCell(value: string | number | null): string {
  if (value === null) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  // Ingredient names and units are editable. Keep them literal in spreadsheet clients.
  const escaped = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(value) ? "'" + value : value
  return '"' + escaped.replace(/"/g, '""') + '"'
}

export function inventoryReconciliationCsv(rows: readonly ReconciliationRow[]): string {
  return [columns.join(','), ...rows.map(row => [
    row.id, row.name, row.unit, row.current_stock, row.net_movement,
    row.recipe_usage, row.last_counted_stock, row.last_counted_at
  ].map(csvCell).join(','))].join('\r\n') + '\r\n'
}
