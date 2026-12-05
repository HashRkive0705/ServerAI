import { createHash } from 'node:crypto'

const dayLength = 86_400_000
const timeZone = 'Asia/Kolkata'
const formatDay = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const isoDay = /^\d{4}-\d{2}-\d{2}$/
const calendarDay = value => {
  if (typeof value !== 'string' || !isoDay.test(value)) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
}
const nonnegative = value => Number.isFinite(value) && value >= 0
const json = (status, value) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
})

const observableFailures = new Set(['access_denied', 'sign_in_required', 'invalid_restaurant',
  'invalid_date_range', 'covers_unavailable', 'insufficient_history', 'model_busy', 'model_unavailable',
  'method_not_allowed'])
const successModes = new WeakMap()

function forecastSuccess(report, mode) {
  const result = json(200, report)
  successModes.set(result, mode)
  return result
}

export function forecastSuccessMode(result) {
  return successModes.get(result)
}

export async function forecastFailureCode(result) {
  if (result.ok) return undefined
  try {
    const { code } = await result.clone().json()
    return observableFailures.has(code) ? code : 'unknown_error'
  } catch {
    return 'unknown_error'
  }
}

export function createForecastApi({ readCovers, runModel, clock = () => new Date() }) {
  const cache = new Map()
  let training = false
  return async request => {
    const url = new URL(request.url)
    if (url.pathname !== '/api/forecast' && url.pathname !== '/api/daily-covers') return json(404, { code: 'not_found' })
    if (request.method !== 'GET') return json(405, { code: 'method_not_allowed' })
    const authorization = request.headers.get('authorization')
    if (!authorization || !/^Bearer [\w.-]{1,4096}$/i.test(authorization)) return json(401, { code: 'sign_in_required' })
    const tenant = url.searchParams.get('restaurantId')
    if (!uuid.test(tenant ?? '')) return json(400, { code: 'invalid_restaurant' })

    const today = formatDay.format(clock())
    const todayUtc = Date.parse(today + 'T00:00:00Z')
    const day = offset => new Date(todayUtc + offset * dayLength).toISOString().slice(0, 10)
    const through = day(-1)
    const isExport = url.pathname === '/api/daily-covers'
    const from = isExport ? url.searchParams.get('from') ?? day(-180) : day(-84)
    const end = isExport ? url.searchParams.get('through') ?? through : through
    if (!calendarDay(from) || !calendarDay(end) || from < day(-366) || end > through || from > end) {
      return json(400, { code: 'invalid_date_range' })
    }

    try {
      // Authorization runs on every request, even if the result is cached.
      const result = await readCovers({ tenant, authorization, from, through: end })
      if (result.status === 401 || result.status === 403) return json(result.status, { code: 'access_denied' })
      if (result.status === 400) return json(400, { code: 'invalid_date_range' })
      if (result.status !== 200 || !Array.isArray(result.rows)) return json(503, { code: 'covers_unavailable' })
      const rows = result.rows
      if (rows.some(({ date, value }, index) => !calendarDay(date) || date < from || date > end
        || (index > 0 && rows[index - 1].date >= date) || !Number.isSafeInteger(value) || value < 1)) {
        return json(503, { code: 'covers_unavailable' })
      }
      const csv = 'date,value\n' + rows.map(({ date, value }) => date + ',' + value + '\n').join('')
      if (isExport) return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="daily-reservation-covers.csv"',
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
        }
      })
      // Reservation records alone cannot distinguish a closed day from missing capture.
      if (rows.length !== 84) {
        return json(422, {
          code: 'insufficient_history',
          history: { from, through: end, recorded_days: rows.length, required_days: 84 }
        })
      }
      const inputHash = createHash('sha256').update(csv).digest('hex')
      const previous = cache.get(tenant)
      if (previous?.inputHash === inputHash) return forecastSuccess(previous.forecast, 'cache_hit')
      if (training) return json(503, { code: 'model_busy' })
      training = true
      try {
        const forecast = await runModel(csv)
        const evaluation = forecast?.evaluation
        if (forecast?.date !== today || forecast.trained_through !== through || forecast.input_sha256 !== inputHash
          || !nonnegative(forecast.value)
          || !['seasonal_naive', 'random_forest'].includes(forecast.model)
          || !nonnegative(forecast.mae) || evaluation?.days !== 28 || evaluation.from !== day(-28)
          || !nonnegative(evaluation.rmse) || !nonnegative(evaluation.weekly_baseline_mae)
          || evaluation.rmse < forecast.mae
          || evaluation.weekly_baseline_mae < forecast.mae
          || (forecast.model === 'seasonal_naive' && evaluation.weekly_baseline_mae !== forecast.mae)) {
          return json(503, { code: 'model_unavailable' })
        }
        const report = {
          date: forecast.date, value: forecast.value, model: forecast.model, mae: forecast.mae,
          trained_through: forecast.trained_through,
          evaluation: {
            from: evaluation.from, days: evaluation.days, rmse: evaluation.rmse,
            weekly_baseline_mae: evaluation.weekly_baseline_mae
          }
        }
        cache.delete(tenant)
        cache.set(tenant, { inputHash, forecast: report })
        if (cache.size > 32) cache.delete(cache.keys().next().value)
        return forecastSuccess(report, 'fresh_model')
      } catch {
        return json(503, { code: 'model_unavailable' })
      } finally {
        training = false
      }
    } catch {
      return json(503, { code: 'covers_unavailable' })
    }
  }
}
