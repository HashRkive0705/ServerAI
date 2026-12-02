const referenceFormat = /^[A-Za-z0-9._:/-]{1,120}$/

export function createSupplierDispatchStore(client) {
  return {
    async claim(restaurant, supplier) {
      const { rows } = await client.query(
        'SELECT haysa_private.claim_supplier_dispatch($1,$2) AS job', [restaurant, supplier])
      return rows[0].job
    },
    async finish(job, outcome, reference = null) {
      const { rows } = await client.query('SELECT haysa_private.finish_supplier_dispatch($1,$2,$3,$4) AS persisted',
        [job.id, job.lease, outcome, reference])
      return rows[0].persisted
    }
  }
}

function normalize(response) {
  if (response?.state === 'acknowledged' && typeof response.reference === 'string' && referenceFormat.test(response.reference)) {
    return ['acknowledged', response.reference]
  }
  if (response?.state === 'rejected') return ['rejected', null]
  return ['uncertain', null]
}

async function withTimeout(call, timeoutMs) {
  const controller = new AbortController()
  let timer
  try {
    return await Promise.race([
      call(controller.signal),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Error('Supplier response timed out'))
        }, timeoutMs)
      })
    ])
  } finally { clearTimeout(timer) }
}

// A server-side route must be explicitly approved and matched by the
// worker's database login. Adapters must support both idempotent submit
// and authoritative lookup for the same key.
export async function dispatchSupplierPurchase({ store, route, timeoutMs = 15000 }) {
  if (route?.approved !== true || typeof route.restaurantId !== 'string' || typeof route.supplier !== 'string' ||
      route.adapter?.supportsIdempotency !== true || typeof route.adapter.submit !== 'function' ||
      typeof route.adapter.lookup !== 'function') return 'disabled'
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error('Invalid supplier timeout')
  const job = await store.claim(route.restaurantId, route.supplier)
  if (!job) return 'idle'
  const { id, purchase } = job
  let outcome = 'uncertain'
  let reference = null
  try {
    if (purchase.supplier !== route.supplier) {
      outcome = 'attention'
    } else if (job.reconcile) {
      const found = await withTimeout(signal => route.adapter.lookup({ key: id, signal }), timeoutMs)
      if (found?.state !== 'not_found') [outcome, reference] = normalize(found)
      else if (!job.canSend) outcome = 'attention'
      else [outcome, reference] = normalize(await withTimeout(
        signal => route.adapter.submit({ key: id, purchase, signal }), timeoutMs))
    } else if (!job.canSend) {
      outcome = 'attention'
    } else {
      [outcome, reference] = normalize(await withTimeout(
        signal => route.adapter.submit({ key: id, purchase, signal }), timeoutMs))
    }
  } catch {
    // Failure details may contain credentials or provider payloads.
    outcome = 'uncertain'
    reference = null
  }
  return await store.finish(job, outcome, reference) ? outcome : 'lease_lost'
}
