import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export function createMockPaymentAdapter({ merchantId, secret, clock = Date.now }) {
  return {
    mode: 'sandbox', provider: 'mock', merchantId,
    verify({ body, headers, timestamp, signature }) {
      return verifyMockPaymentWebhook({
        body, timestamp: timestamp ?? headers?.get('x-mock-payment-timestamp'),
        signature: signature ?? headers?.get('x-mock-payment-signature'), secret, now: clock()
      })
    }
  }
}

// Local mock protocol. A real provider adapter must use its documented
// signature scheme and supply authenticated evidence to the payment ledger.
export function verifyMockPaymentWebhook({ body, timestamp, signature, secret, now = Date.now() }) {
  if (!Buffer.isBuffer(body) || body.length > 16_384 || typeof timestamp !== 'string' ||
      !/^\d{10}$/.test(timestamp) || typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature) ||
      !Buffer.isBuffer(secret) || secret.length < 32 || !Number.isFinite(now) ||
      Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) return null

  const expected = createHmac('sha256', secret).update(timestamp + '.').update(body).digest()
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return null

  try {
    const evidence = JSON.parse(body.toString('utf8'))
    if (evidence?.mode !== 'sandbox' || typeof evidence.eventId !== 'string' ||
        !evidence.eventId || evidence.eventId.length > 160) return null
    return { evidence, bodySha256: createHash('sha256').update(body).digest('hex') }
  } catch {
    return null
  }
}
