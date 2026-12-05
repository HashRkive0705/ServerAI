import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { createForecastApi, forecastFailureCode, forecastSuccessMode } from '../server/forecastApi.mjs'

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
const modelResult = (csv: string) => ({ ...prediction, input_sha256: createHash('sha256').update(csv).digest('hex') })
const request = (path = '/api/forecast', restaurant = venue, jwt = 'valid') => new Request(
  'http://localhost' + path + '?restaurantId=' + restaurant,
  { headers: jwt ? { Authorization: 'Bearer ' + jwt } : undefined }
)

test('forecast monitoring distinguishes expected failures without logging unexpected payloads', async () => {
  const response = Response.json({ code: 'insufficient_history', internal: 'private' }, { status: 422 })
  assert.equal(await forecastFailureCode(response), 'insufficient_history')
  assert.equal((await response.json()).internal, 'private')
  assert.equal(await forecastFailureCode(Response.json({ code: 'private upstream error' }, { status: 502 })), 'unknown_error')
  assert.equal(await forecastFailureCode(new Response('private upstream error', { status: 502 })), 'unknown_error')
  assert.equal(await forecastFailureCode(Response.json({ value: 8 })), undefined)
})

test('covers reporting rejects impossible calendar dates before querying the database', async () => {
  const api = createForecastApi({
    clock,
    readCovers: async () => assert.fail('Unexpected database call'),
    runModel: async () => assert.fail('Unexpected model call')
  })
  const invalid = await api(new Request(
    'http://localhost/api/daily-covers?restaurantId=' + venue + '&from=2026-09-31',
    { headers: { Authorization: 'Bearer valid' } }
  ))
  assert.equal(invalid.status, 400)
  assert.deepEqual(await invalid.json(), { code: 'invalid_date_range' })
})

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
      return modelResult(csv)
    }
  })
  assert.equal((await api(request('/api/forecast', venue, ''))).status, 401)
  const result = await api(request())
  assert.deepEqual(await result.json(), prediction)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.equal(forecastSuccessMode(result), 'fresh_model')
  const cached = await api(request())
  assert.equal(cached.status, 200)
  assert.equal(forecastSuccessMode(cached), 'cache_hit')
  const revoked = await api(request('/api/forecast', venue, 'revoked'))
  assert.equal(revoked.status, 403)
  assert.equal(forecastSuccessMode(revoked), undefined)
  assert.equal((await api(request('/api/daily-covers', foreign))).status, 403)
  const exported = await api(request('/api/daily-covers'))
  assert.equal(forecastSuccessMode(exported), undefined)
  assert.match(exported.headers.get('content-type') ?? '', /^text\/csv/)
  assert.match(await exported.text(), /2026-11-26,84\n$/)
  assert.equal(modelCalls, 1)
})

test('forecast rejects inconsistent holdout evidence before caching the response', async () => {
  let calls = 0
  const api = createForecastApi({
    clock,
    readCovers: async () => ({ status: 200, rows }),
    runModel: async csv => {
      calls++
      return calls === 1 ? {
        ...modelResult(csv), evaluation: { ...prediction.evaluation, weekly_baseline_mae: 1 }
      } : modelResult(csv)
    }
  })
  const invalid = await api(request())
  assert.equal(invalid.status, 503)
  assert.deepEqual(await invalid.json(), { code: 'model_unavailable' })
  assert.deepEqual(await (await api(request())).json(), prediction)
  assert.deepEqual(await (await api(request())).json(), prediction)
  assert.equal(calls, 2)
})

test('model output from a different series cannot enter the venue cache', async () => {
  let correctSeries = false
  const api = createForecastApi({
    clock,
    readCovers: async () => ({ status: 200, rows }),
    runModel: async csv => modelResult(correctSeries ? csv : csv.replace(/,84\n$/, ',85\n'))
  })
  const mismatch = await api(request())
  assert.equal(mismatch.status, 503)
  assert.deepEqual(await mismatch.json(), { code: 'model_unavailable' })
  correctSeries = true
  assert.deepEqual(await (await api(request())).json(), prediction)
})

test('forecast rejects inconsistent error metrics and a mislabeled weekly baseline', async () => {
  for (const output of [
    { ...prediction, evaluation: { ...prediction.evaluation, rmse: 1 } },
    { ...prediction, model: 'seasonal_naive' }
  ]) {
    const api = createForecastApi({
      clock,
      readCovers: async () => ({ status: 200, rows }),
      runModel: async csv => ({ ...modelResult(csv), ...output })
    })
    const result = await api(request())
    assert.equal(result.status, 503)
    assert.equal(await forecastFailureCode(result), 'model_unavailable')
  }
})

test('missing dates and failed or stale models produce safe errors', async () => {
  let observed = rows.filter((_, index) => index !== 15)
  let shouldThrow = true
  const api = createForecastApi({
    clock,
    readCovers: async ({ tenant }) => tenant === venue
      ? { status: 200, rows: observed }
      : { status: 403 },
    runModel: async csv => {
      if (shouldThrow) throw new Error('Private worker details')
      return { ...modelResult(csv), date: '2026-11-26' }
    }
  })
  const missing = await api(request())
  assert.equal(missing.status, 422)
  assert.deepEqual(await missing.json(), {
    code: 'insufficient_history',
    history: { from: rows[0].date, through: rows.at(-1)!.date, recorded_days: 83, required_days: 84 }
  })
  const denied = await api(request('/api/forecast', foreign))
  assert.equal(denied.status, 403)
  assert.deepEqual(await denied.json(), { code: 'access_denied' })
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
