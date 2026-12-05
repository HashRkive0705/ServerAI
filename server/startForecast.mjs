import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createForecastApi, forecastFailureCode, forecastSuccessMode } from './forecastApi.mjs'

const ref = process.env.HAYSA_STAGING_PROJECT_REF
const key = process.env.HAYSA_STAGING_PUBLISHABLE_KEY
if (ref !== 'cpcvfaunevrsmxsdlfqa'
  || !key?.startsWith('sb_publishable_')) {
  throw new Error('Set the isolated staging project ref and its publishable key')
}

const rpc = 'https://' + ref + '.supabase.co/rest/v1/rpc/serverai_daily_covers'
const script = fileURLToPath(new URL('./forecast/predict_covers.py', import.meta.url))
const python = process.env.HAYSA_FORECAST_PYTHON ?? 'python'
const workerEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR'].includes(name.toUpperCase())))

const handler = createForecastApi({
  async readCovers({ tenant, authorization, from, through }) {
    const result = await fetch(rpc, {
      method: 'POST',
      redirect: 'error',
      headers: { apikey: key, Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_restaurant_id: tenant, p_from: from, p_through: through }),
      signal: AbortSignal.timeout(5000)
    })
    return { status: result.status, rows: result.ok ? await result.json() : undefined }
  },
  runModel(csv) {
    return new Promise((resolve, reject) => {
      const child = execFile(python, [script], { timeout: 15000, maxBuffer: 16384, env: workerEnv, windowsHide: true },
        (error, output) => {
          if (error) return reject(error)
          try {
            resolve(JSON.parse(output))
          } catch (parseError) {
            reject(parseError)
          }
        })
      child.stdin.on('error', reject)
      child.stdin.end(csv)
    })
  }
})

createServer(async (request, response) => {
  const startedAt = performance.now()
  let endpoint
  let outcome
  let forecastMode
  try {
    const url = new URL('http://127.0.0.1:4315' + request.url)
    if (url.pathname === '/api/forecast' || url.pathname === '/api/daily-covers') endpoint = url.pathname
    const authorization = request.headers.authorization
    const result = await handler(new Request(url, {
      method: request.method, headers: authorization ? { authorization } : undefined
    }))
    if (endpoint) outcome = await forecastFailureCode(result)
    forecastMode = forecastSuccessMode(result)
    response.writeHead(result.status, Object.fromEntries(result.headers))
    response.end(Buffer.from(await result.arrayBuffer()))
  } catch {
    outcome = 'server_error'
    if (!response.headersSent) response.writeHead(500, { 'Cache-Control': 'no-store' })
    response.end()
  } finally {
    if (endpoint) process.stdout.write(JSON.stringify({
      event: 'forecast_api_request', endpoint,
      status: response.statusCode, outcome, forecast_mode: forecastMode,
      duration_ms: Math.round(performance.now() - startedAt)
    }) + '\n')
  }
}).listen(4315, '127.0.0.1')
