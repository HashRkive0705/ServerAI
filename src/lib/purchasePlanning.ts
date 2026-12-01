export function canConfirmPurchaseQuote(quote: {
  status: string
  quote_token?: string
  quantity?: number
} | null, reviewed: boolean): boolean {
  return reviewed && quote?.status === 'ready' &&
    typeof quote.quantity === 'number' && Number.isFinite(quote.quantity) && quote.quantity > 0 &&
    /^[a-f0-9]{64}$/.test(quote.quote_token ?? '')
}
