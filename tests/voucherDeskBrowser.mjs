import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

const venueA = '00000000-0000-0000-0000-000000000001'
const venueB = '00000000-0000-0000-0000-000000000002'
const code = '00000000-0000-0000-0000-000000000099'
const refundedCode = '00000000-0000-0000-0000-000000000098'
const expiredCode = '00000000-0000-0000-0000-000000000097'
const api = 'http://127.0.0.1:44072'
const tempRoot = await realpath(tmpdir())
const outDir = await mkdtemp(join(tempRoot, 'haysa-voucher-browser-'))
let browser
let server
try {
  const configuration = {
    configFile: false, envDir: false, envPrefix: 'HAYSA_UNUSED_BROWSER_',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(api),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic-public-key'),
    },
    logLevel: 'error',
    build: { outDir, emptyOutDir: true, rollupOptions: { input: resolve('tests/fixtures/voucherDesk.html') } },
  }
  await build(configuration)
  server = await preview({ ...configuration, preview: { host: '127.0.0.1', port: 0, proxy: {} } })
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({ headless: true, channel: process.platform === 'win32' ? 'msedge' : undefined })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.routeWebSocket(/.*/, socket => socket.close())
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const attempts = []
  let committedUses = 0
  let reports = 0
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin) return route.continue()
    if (url.origin !== api) return route.abort()
    const reply = (json, status = 200) => route.fulfill({
      status, json, headers: { 'access-control-allow-origin': origin,
        'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS' },
    })
    if (request.method() === 'OPTIONS') return reply({})
    const body = request.postDataJSON()
    if (url.pathname.endsWith('/serverai_loyalty_reconciliation')) {
      reports++
      assert.ok([venueA, venueB].includes(body.p_venue))
      const isFirst = body.p_venue === venueA
      return reply({ canApprove: false, offers: [], summary: {
        issued: isFirst ? 1 : 0, used: isFirst ? committedUses : 0, refunded: 0,
        expiredUnused: 0, outstanding: isFirst ? 1 - committedUses : 0,
        grossPoints: isFirst ? 20 : 0, refundedPoints: 0, netPoints: isFirst ? 20 : 0,
      } })
    }
    if (url.pathname.endsWith('/serverai_honor_voucher')) {
      attempts.push(body)
      if (body.p_restaurant !== venueA) return reply({ code: '22023' }, 400)
      if (body.p_code === refundedCode) return reply('refunded')
      if (body.p_code === expiredCode) return reply('expired')
      assert.equal(body.p_code, code)
      if (!committedUses) {
        committedUses++
        return route.abort('connectionreset')
      }
      return reply('already_used')
    }
    return reply({ code: 'PGRST202' }, 404)
  })
  await page.goto(origin + '/tests/fixtures/voucherDesk.html')
  const codeInput = page.getByLabel('Customer voucher code')
  const review = page.getByRole('button', { name: 'Review voucher use', exact: true })
  const confirm = page.getByRole('button', { name: 'Confirm voucher use', exact: true })
  await page.getByText(/1 issued, 0 used/).waitFor()
  await codeInput.fill(code)
  await review.click()
  assert.equal(attempts.length, 0)
  await page.getByRole('button', { name: 'Cancel voucher use', exact: true }).click()
  assert.equal(await confirm.count(), 0)
  assert.equal(attempts.length, 0)

  await review.click()
  await confirm.click()
  await page.getByText(/Voucher use could not be confirmed/).waitFor()
  await page.getByText(/1 issued, 1 used/).waitFor()
  await confirm.click()
  await page.getByText('This voucher was already used.', { exact: true }).waitFor()
  await confirm.waitFor({ state: 'hidden' })
  assert.equal(committedUses, 1)
  assert.equal(attempts.length, 2)
  assert.equal(attempts[0].p_code, attempts[1].p_code)

  for (const [nextCode, message] of [[refundedCode, 'This voucher was refunded.'], [expiredCode, 'This voucher has expired.']]) {
    await codeInput.fill(nextCode)
    await review.click()
    await confirm.click()
    await page.getByText(message, { exact: true }).waitFor()
  }
  assert.equal(committedUses, 1)
  await codeInput.fill(code)
  await review.click()
  await page.getByRole('button', { name: 'Switch synthetic venue', exact: true }).click()
  await page.getByText(/0 issued, 0 used/).waitFor()
  assert.equal(await codeInput.inputValue(), '')
  assert.equal(await confirm.count(), 0)
  await codeInput.fill(code)
  await review.click()
  await confirm.click()
  await page.getByText(/Voucher use could not be confirmed/).waitFor()
  assert.equal(attempts.at(-1).p_restaurant, venueB)
  assert.equal(committedUses, 1)
  assert.ok(reports >= 5)
  assert.deepEqual(errors, [])
  console.log('Headless voucher desk passed confirmation, lost response recovery, replay, refunded/expired status and venue switch.')
} finally {
  await browser?.close()
  await server?.close()
  assert.equal(dirname(await realpath(outDir)), tempRoot)
  await rm(outDir, { recursive: true, force: true })
}
