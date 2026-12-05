import { createSandboxPaymentIngestion } from './sandboxPaymentIngestion.mjs'

const maxBytes = 16_384
const response = (status, code) => Response.json({ code }, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
})

async function readBody(request) {
  if (!request.body || Number(request.headers.get('content-length')) > maxBytes) return null
  const reader = request.body.getReader()
  const chunks = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks, length)
      length += value.byteLength
      if (length > maxBytes) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
}

// Returns a local sandbox handler. Mounting it and selecting an approved
// provider signature adapter are separate deployment configuration decisions.
export function createSandboxPaymentRouter({ routes, query }) {
  const handlers = new Map()
  for (const { route, adapter } of routes) {
    if (!/^[a-z0-9-]{1,64}$/.test(route) || handlers.has(route)) {
      throw new TypeError('Unique sandbox route required')
    }
    handlers.set(route, createSandboxPaymentIngestion({ adapter, query }))
  }
  return async request => {
    const match = /^\/sandbox\/payments\/webhooks\/([a-z0-9-]{1,64})$/.exec(new URL(request.url).pathname)
    const ingest = match && handlers.get(match[1])
    if (!ingest) return response(404, 'route_unavailable')
    if (request.method !== 'POST') return response(405, 'method_not_allowed')
    if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
      return response(415, 'unsupported_media_type')
    }
    let body
    try {
      body = await readBody(request)
    } catch {
      return response(400, 'unreadable_delivery')
    }
    if (!body) return response(413, 'body_unavailable')
    const result = await ingest({ body, headers: request.headers })
    if (result.acknowledged) return response(result.outcome === 'queued' ? 202 : 200, result.outcome)
    if (result.reason === 'ledger_unavailable') return response(503, 'retry_delivery')
    if (result.reason === 'unverified_delivery') return response(401, 'delivery_rejected')
    return response(422, 'delivery_rejected')
  }
}
