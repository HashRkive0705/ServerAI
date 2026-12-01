import assert from 'node:assert/strict'
import test from 'node:test'
import { createForecastApi } from '../server/forecastApi.mjs'

const venue = '00000000-0000-0000-0000-000000000001'
const foreign = '00000000-0000-0000-0000-000000000002'
const clock = () => new Date('2026-11-26T19:00:00Z')
const rows = Array.from({ length: 84 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 10, 27 - 84 + index)).toISOString().slice(0, 10),
  value: index + 1
}))
const prediction = {
  date: '2026-11-27', trained_through: '2026-11-26', value: 18, model: 'random_forest', mae: 2.25,
  evaluation: { from: '2026-10-30', days: 28, rmse: 2.5, weekly_baseline_mae: 4 }
}
const request = (path = '/api/forecast', restaurant = venue, jwt = 'valid') => new Request(
  'http://localhost' + path + '?restaurantId=' + restaurant,
  { headers: jwt ? { Authorization: 'Bearer ' + jwt } : undefined }
)

test('forecast and CSV use the caller token and always recheck tenant access on cache hits', async () => {
  let modelCalls = 0
  const api = createForecastApi({
    clock,
    readCovers: async ({ tenant, authorization, through, from }) => {
      assert.equal(through, '2026-11-26')
      if (tenant !== venue || authorization !== 'Bearer valid') return { status: 403 }
      assert.ok(from <= rows[0].date)
      return { status: 200, rows }
    },
    runModel: async csv => {
      modelCalls++
      assert.ok(csv.startsWith('date,value\n' + rows[0].date + ',1\n'))
      return prediction
    }
  })
  assert.equal((await api(request('/api/forecast', venue, ''))).status, 401)
  const result = await api(request())
  assert.deepEqual(await result.json(), prediction)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.equal((await api(request())).status, 200)
  assert.equal((await api(request('/api/forecast', venue, 'revoked'))).status, 403)
  assert.equal((await api(request('/api/daily-covers', foreign))).status, 403)
  const exported = await api(request('/api/daily-covers'))
  assert.match(exported.headers.get('content-type') ?? '', /^text\/csv/)
  assert.match(await exported.text(), /2026-11-26,84\n$/)
  assert.equal(modelCalls, 1)
})

test('forecast rejects inconsistent holdout evidence before caching the response', async () => {
  let calls = 0
  const api = createForecastApi({
    clock,
    readCovers: async () => ({ status: 200, rows }),
    runModel: async () => {
      calls++
      return calls === 1 ? {
        ...prediction, evaluation: { ...prediction.evaluation, weekly_baseline_mae: 1 }
      } : prediction
    }
  })
  const invalid = await api(request())
  assert.equal(invalid.status, 503)
  assert.deepEqual(await invalid.json(), { code: 'model_unavailable' })
  assert.deepEqual(await (await api(request())).json(), prediction)
  assert.deepEqual(await (await api(request())).json(), prediction)
  assert.equal(calls, 2)
})

test('missing dates and failed or stale models produce safe errors', async () => {
  let observed = rows.filter((_, index) => index !== 15)
  let shouldThrow = true
  const api = createForecastApi({
    clock,
    readCovers: async () => ({ status: 200, rows: observed }),
    runModel: async () => {
      if (shouldThrow) throw new Error('Private worker details')
      return { ...prediction, date: '2026-11-26' }
    }
  })
  const missing = await api(request())
  assert.equal(missing.status, 422)
  assert.deepEqual(await missing.json(), { code: 'insufficient_history' })
  observed = rows
  const failed = await api(request())
  assert.equal(failed.status, 503)
  assert.deepEqual(await failed.json(), { code: 'model_unavailable' })
  shouldThrow = false
  assert.equal((await api(request())).status, 503)
  assert.equal((await api(new Request(
    'http://localhost/api/daily-covers?restaurantId=' + venue + '&through=2026-11-27',
    { headers: { Authorization: 'Bearer valid' } }
  ))).status, 400)
})
