const customerReviews = {
  recent_single: 'Review first-visit feedback and reservation friction before changing the return-visit experience.',
  recent_repeat: 'Review availability at the times repeat guests book before changing reservation capacity.',
  inactive_30_days: 'Review service and availability changes during this period before drawing conclusions about why guests have not returned.'
}

export function customerGroupReview(group: keyof typeof customerReviews, count: number | null) {
  return count !== null && Number.isSafeInteger(count) && count >= 5 ? customerReviews[group] : null
}

export function stockCountReview({ previous_stock, counted_stock, difference }: {
  previous_stock: number
  counted_stock: number
  difference: number
}) {
  if (![previous_stock, counted_stock, difference].every(Number.isFinite) ||
      counted_stock < 0 || difference === 0 || Math.sign(counted_stock - previous_stock) !== Math.sign(difference)) return null
  return difference < 0
    ? 'Check recipe usage, spoilage and transfers out against the count. Recount before changing purchasing quantities.'
    : 'Check receipts, transfers in and counting units. Recount before changing purchasing quantities.'
}
