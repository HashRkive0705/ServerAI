import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const staging = 'https://cpcvfaunevrsmxsdlfqa.supabase.co'
const localApp = process.env.HAYSA_BROWSER_URL ?? 'http://127.0.0.1:4173'
const publishableKey = process.env.HAYSA_STAGING_PUBLISHABLE_KEY
const adminKey = process.env.HAYSA_STAGING_AUTH_ADMIN_KEY
const debug = Object.keys(process.env).some(name => /^(DEBUG|PWDEBUG|DEBUG_FILE|NODE_DEBUG)$/i.test(name) && process.env[name])
const preflight = process.argv[2] === '--preflight'
const portalSynthetic = process.argv[2] === '--portal-synthetic'
const localOnly = preflight || portalSynthetic
const portalOrigin = 'http://127.0.0.1:3001'
const syntheticApi = 'http://127.0.0.1:4400'

if (!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(localApp) || debug ||
    (!localOnly && (!publishableKey?.startsWith('sb_publishable_') || !adminKey?.startsWith('sb_secret_')))) {
  process.stderr.write('Browser acceptance needs a loopback app, staging keys from a private store, and disabled debug logging. No fixtures created.\n')
  process.exit(2)
}

const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: {
    fetch(input, init = {}) {
      const deadline = AbortSignal.timeout(10_000)
      const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline
      return fetch(input, { ...init, signal, redirect: 'error' })
    }
  }
}
const admin = localOnly ? null : createClient(staging, adminKey, options)
const publicAuth = localOnly ? null : createClient(staging, publishableKey, options)
const runId = randomUUID()
const email = `haysa-browser-${runId}@example.invalid`
const password = randomBytes(32).toString('hex') + 'A!7'
let browser
let fixtureId
let provisionAttempted = false
let stage = 'Browser setup'
let scenarioPassed = false
let cleanupPassed = false

try {
  const { chromium } = await import('playwright')
  const browserEnvironment = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(SYSTEMROOT|WINDIR|COMSPEC|PATH|TMP|TEMP|USERPROFILE|LOCALAPPDATA|APPDATA|HOME|DISPLAY|XAUTHORITY|XDG_RUNTIME_DIR)$/i.test(name)))
  browser = await chromium.launch({
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    env: browserEnvironment
  })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.route('**/*', route => {
    const origin = new URL(route.request().url()).origin
    const allowed = portalSynthetic ? origin === portalOrigin || origin === syntheticApi
      : origin === localApp || (!localOnly && origin === staging)
    return allowed ? route.continue() : route.abort()
  })
  // This smoke test uses no WebSocket channel. Block sockets as well as HTTP
  // requests so a misconfigured loopback app cannot connect to another project.
  await context.routeWebSocket(/.*/, socket => socket.close())
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  if (portalSynthetic) {
    stage = 'Synthetic Portal sign-in'
    await page.goto(portalOrigin + '/#/portal/profile')
    await page.getByRole('note').filter({ hasText: 'SYNTHETIC LOCAL TEST · NO REAL SMS' }).waitFor()
    await page.getByRole('button', { name: 'Sign in', exact: true }).first().click()
    await page.getByLabel('Full name').fill('Synthetic Browser')
    await page.getByLabel('Phone number').fill('+15550000011')
    await page.getByRole('button', { name: /Request Verification/ }).click()
    await page.getByLabel('SMS verification code').fill('999999')
    const rejected = page.waitForResponse(response => response.url() === syntheticApi + '/auth/v1/verify' && response.status() === 403)
    await Promise.all([rejected, page.getByRole('button', { name: /Verify & Continue/ }).click()])
    await page.getByRole('alert').filter({ hasText: /expired|invalid/i }).waitFor()
    if (await page.getByText('Where are you dining?').count() !== 0) throw new Error('Invalid code unlocked onboarding')
    stage = 'Synthetic Portal verification throttling'
    await page.route(syntheticApi + '/auth/v1/verify', route => route.fulfill({
      status: 429, headers: { 'access-control-allow-origin': portalOrigin },
      json: { code: 'over_request_rate_limit', msg: 'Synthetic rate limit' }
    }), { times: 1 })
    await page.getByRole('button', { name: /Verify & Continue/ }).click()
    await page.getByRole('alert').filter({ hasText: /too many verification attempts/i }).waitFor()
    if (await page.getByText('Where are you dining?').count() !== 0) throw new Error('Throttled verification unlocked onboarding')
    await page.getByLabel('SMS verification code').fill('000000')
    const verified = page.waitForResponse(response => response.url() === syntheticApi + '/auth/v1/verify' && response.ok())
    await Promise.all([verified, page.getByRole('button', { name: /Verify & Continue/ }).click()])
    const ownerAuthorization = 'Bearer ' + (await (await verified).json()).access_token
    await page.getByText('Where are you dining?').waitFor()
    const saved = page.waitForResponse(response =>
      response.url() === syntheticApi + '/rest/v1/rpc/customer_portal_save_profile' && response.ok())
    await Promise.all([saved, page.getByRole('button', { name: /Explore Chennai Rooms/ }).click()])
    stage = 'Synthetic Portal profile recovery'
    await page.setViewportSize({ width: 390, height: 844 })
    const profileEndpoint = syntheticApi + '/rest/v1/rpc/customer_portal_profile'
    const profileOutage = route => route.fulfill({
      status: 503, headers: { 'access-control-allow-origin': portalOrigin },
      json: { message: 'Synthetic profile outage' }
    })
    await page.route(profileEndpoint, profileOutage)
    await page.goto(portalOrigin + '/portal/profile')
    const retry = page.getByRole('button', { name: 'Retry', exact: true })
    await retry.waitFor()
    const exportButton = page.getByRole('button', { name: 'Download my account data' })
    await page.getByText('The JSON download includes your profile, bookings and notifications loaded in this session.').waitFor()
    if (!await exportButton.isDisabled()) throw new Error('Incomplete Portal account data could be exported')
    await page.unroute(profileEndpoint, profileOutage)
    const [profileResponse] = await Promise.all([
      page.waitForResponse(response => response.url() === profileEndpoint && response.ok()),
      retry.click()
    ])
    const savedProfile = await profileResponse.json()
    const name = page.getByLabel('Full name')
    await page.waitForFunction(() => document.querySelector('input[autocomplete="name"]')?.value === 'Synthetic Browser')
    if (await name.inputValue() !== 'Synthetic Browser') throw new Error('Synthetic profile did not persist')
    for (const [rpc, section] of [
      ['customer_portal_reservations', 'bookings'],
      ['customer_portal_notifications', 'notifications']
    ]) {
      stage = `Synthetic Portal ${section} recovery`
      const endpoint = syntheticApi + '/rest/v1/rpc/' + rpc
      await page.route(endpoint, route => route.fulfill({
        status: 503, headers: { 'access-control-allow-origin': portalOrigin },
        json: { message: 'Synthetic account data outage' }
      }), { times: 1 })
      await page.reload()
      await page.getByText(`Could not load the following for your download: ${section}.`, { exact: false }).waitFor()
      if (!await exportButton.isDisabled()) throw new Error('Incomplete Portal account data could be exported')
      await Promise.all([
        page.waitForResponse(response => response.url() === endpoint && response.ok()),
        retry.click()
      ])
      await page.locator('button:enabled').and(exportButton).waitFor()
    }
    stage = 'Synthetic Portal account export'
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      exportButton.click()
    ])
    const exportPath = await download.path()
    if (!exportPath || download.suggestedFilename() !== 'haysa-account-data.json') {
      throw new Error('Synthetic account export was unavailable')
    }
    const exported = JSON.parse(await readFile(exportPath, 'utf8'))
    if (typeof savedProfile?.id !== 'string' || exported.profile?.name !== 'Synthetic Browser' ||
        exported.profile?.id !== savedProfile.id || exported.profile?.phone !== savedProfile.phone ||
        !Array.isArray(exported.reservations) || !Array.isArray(exported.notifications) ||
        JSON.stringify(exported).includes('00000000-0000-0000-0000-000000000012')) throw new Error('Unexpected synthetic account export')
    stage = 'Synthetic Portal guest identity consent'
    let consentCode = '00000000-0000-0000-0000-000000000099'
    let revoked = false
    let approved = false
    let expiresAt = new Date(Date.now() + 60_000).toISOString()
    for (const [rpc, reply] of [
      ['customer_portal_guest_identity_requests', () => revoked ? [] : [{
        id: consentCode, venue: 'Synthetic Consent Venue', visit_date: '2026-10-14',
        approved, expires_at: approved ? null : expiresAt
      }]],
      ['customer_portal_guest_identity_preview', body => body.p_link === consentCode && !revoked
        ? { venue: 'Synthetic Consent Venue', visit_date: '2026-10-14', approved } : null],
      ['customer_portal_approve_guest_identity', () => (approved = true)],
      ['serverai_end_guest_identity', () => (revoked = true)]
    ]) {
      await page.route(syntheticApi + '/rest/v1/rpc/' + rpc, route => {
        const owner = route.request().headers().authorization === ownerAuthorization
        const headers = { 'access-control-allow-origin': portalOrigin }
        if (owner) return route.fulfill({ headers, json: reply(route.request().postDataJSON()) })
        if (rpc === 'customer_portal_guest_identity_requests') return route.fulfill({ headers, json: [] })
        if (rpc === 'customer_portal_guest_identity_preview') return route.fulfill({ headers, json: null })
        return route.fulfill({ status: 403, headers, json: { code: '42501' } })
      })
    }
    await page.reload()
    const consentInput = page.getByLabel('Restaurant request code')
    const reviewRequest = page.getByRole('button', { name: 'Review request' })
    await consentInput.fill('00000000-0000-0000-0000-000000000098')
    await reviewRequest.click()
    await page.getByText('This request is unavailable for your account.').waitFor()
    await page.getByRole('button', { name: 'Synthetic Consent Venue — Review sharing request' }).click()
    await page.getByText('Synthetic Consent Venue · reservation on 2026-10-14').waitFor()
    await page.getByText(/Request expires/).waitFor()
    await page.getByRole('button', { name: 'Approve visit sharing' }).click()
    await page.getByText('Venue access approved.', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Refresh sharing requests' }).click()
    if (await page.getByRole('button', { name: 'Remove venue access' }).count() !== 0) {
      throw new Error('Consent refresh retained a stale review')
    }
    await page.getByRole('button', { name: 'Synthetic Consent Venue — Access approved' }).click()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.getByRole('button', { name: 'Synthetic Consent Venue — Access approved' }).waitFor()
    if (await page.getByRole('button', { name: 'Remove venue access' }).count() !== 0) {
      throw new Error('Returning to the Portal restored a stale consent review')
    }
    await page.getByRole('button', { name: 'Synthetic Consent Venue — Access approved' }).click()
    await page.getByRole('button', { name: 'Remove venue access' }).click()
    await page.getByText('Venue access removed.', { exact: true }).waitFor()
    await page.getByText('No current sharing requests.').waitFor()
    if (!approved || !revoked) throw new Error('Consent actions did not complete')
    consentCode = '00000000-0000-0000-0000-000000000097'
    approved = false
    revoked = false
    await page.getByRole('button', { name: 'Refresh sharing requests' }).click()
    await page.getByRole('button', { name: 'Synthetic Consent Venue — Review sharing request' }).click()
    await page.getByRole('button', { name: 'Decline sharing request' }).click()
    await page.getByText('Sharing request declined.').waitFor()
    await page.getByText('No current sharing requests.').waitFor()
    if (approved || !revoked) throw new Error('Pending sharing request was not declined')
    consentCode = '00000000-0000-0000-0000-000000000096'
    expiresAt = new Date(Date.now() - 60_000).toISOString()
    revoked = false
    await page.getByRole('button', { name: 'Refresh sharing requests' }).click()
    await page.getByRole('button', { name: 'Synthetic Consent Venue — Review sharing request' }).click()
    await page.getByText('This sharing request has expired.').waitFor()
    if (await page.getByRole('button', { name: 'Approve visit sharing' }).count() !== 0) {
      throw new Error('Expired sharing review still offered approval')
    }
    stage = 'Synthetic Portal restaurant discovery and reservation'
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(portalOrigin + '/#/portal/explore')
    await page.getByPlaceholder('Search restaurant, cuisine, or neighborhood').fill('Synthetic Venue A')
    await page.getByRole('button', { name: 'Check Booking' }).click()
    await page.getByRole('button', { name: 'Choose a table' }).click()
    await page.getByRole('button', { name: /^Choose .+, \d{4}$/ }).nth(1).click()
    await page.getByRole('button', { name: /^8:15 PM/ }).click()
    const created = page.waitForResponse(response =>
      response.url() === syntheticApi + '/rest/v1/rpc/customer_portal_create_reservation' && response.ok())
    const [creation] = await Promise.all([created, page.getByRole('button', { name: /Confirm reservation/i }).click()])
    const booking = await creation.json()
    if (!booking?.id || booking.status !== 'Expected' || !booking.table_no) {
      throw new Error('Reservation did not return committed status and table')
    }
    stage = 'Synthetic staff scope and booking updates'
    const staffClients = ['+15550000021', '+15550000022'].map(phone => ({
      phone, client: createClient(syntheticApi, 'synthetic-public-key', options)
    }))
    async function staffStatus(client, status) {
      const { data: { session } } = await client.auth.getSession()
      const response = await fetch(syntheticApi + '/__test/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ id: booking.id, status })
      })
      if (!response.ok) throw new Error('Synthetic staff status submission failed')
      return response.json()
    }
    try {
      for (const { client, phone } of staffClients) {
        const { error } = await client.auth.verifyOtp({ phone, token: '000000', type: 'sms' })
        if (error) throw new Error('Synthetic staff sign-in failed')
      }
      const [own, foreign] = staffClients.map(({ client }) => client)
      if ((await staffStatus(foreign, 'Seated')).length !== 0) throw new Error('Foreign staff modified the booking')
      if ((await staffStatus(own, 'Seated'))[0]?.id !== booking.id) throw new Error('Assigned staff could not seat the booking')
      if ((await staffStatus(own, 'Completed'))[0]?.id !== booking.id) throw new Error('Assigned staff could not complete the booking')
    } finally {
      for (const { client } of staffClients) await client.auth.signOut()
    }
    stage = 'Synthetic Portal completed reservation'
    await page.goto(portalOrigin + '/portal/bookings')
    await page.getByRole('button', { name: /^Past 1$/ }).click()
    await page.getByText('Synthetic Venue A', { exact: true }).waitFor()
    stage = 'Synthetic Portal completion notification'
    await page.getByRole('button', { name: /Notifications/ }).click()
    const notificationDialog = page.getByRole('dialog', { name: 'Your notifications' })
    await notificationDialog.getByText(`Reservation ${booking.id} · Completed`, { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    stage = 'Synthetic Portal sign-out after booking'
    await page.goto(portalOrigin + '/portal/profile')
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await page.goto(portalOrigin + '/portal/profile')
    await page.getByRole('button', { name: 'Sign in', exact: true }).first().waitFor()
    if (await page.getByLabel('Full name').count() !== 0) throw new Error('Private profile remained after sign-out')
    if (await exportButton.count() !== 0) throw new Error('Private account export remained after sign-out')
    if (await consentInput.count() !== 0 ||
        await page.getByText('Synthetic Consent Venue', { exact: false }).count() !== 0) {
      throw new Error('Private consent controls or venue remained after sign-out')
    }
    let signedOutConsentCalls = 0
    page.on('request', request => {
      if (request.url().startsWith(syntheticApi + '/rest/v1/rpc/customer_portal_guest_identity_')) {
        signedOutConsentCalls++
      }
    })
    await page.reload()
    await page.getByRole('button', { name: 'Sign in', exact: true }).first().waitFor()
    if (signedOutConsentCalls || await consentInput.count() !== 0) {
      throw new Error('Signed-out reload attempted access to guest consent')
    }
    stage = 'Synthetic Portal second account sign-in button'
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.getByRole('button', { name: 'Sign in', exact: true }).last().click()
    stage = 'Synthetic Portal second account form'
    await page.getByLabel('Full name').fill('Synthetic Second Customer')
    await page.getByLabel('Phone number').fill('+15550000012')
    await page.getByRole('button', { name: /Request Verification/ }).click()
    stage = 'Synthetic Portal second account verification'
    await page.getByLabel('SMS verification code').fill('000000')
    await page.getByRole('button', { name: /Verify & Continue/ }).click()
    await page.getByText('Where are you dining?').waitFor()
    stage = 'Synthetic Portal second account profile save'
    const secondSaved = page.waitForResponse(response =>
      response.url() === syntheticApi + '/rest/v1/rpc/customer_portal_save_profile' && response.ok())
    await Promise.all([secondSaved, page.getByRole('button', { name: /Explore Chennai Rooms/ }).click()])
    stage = 'Synthetic Portal second account consent isolation'
    await page.goto(portalOrigin + '/portal/profile')
    await page.waitForFunction(() => document.querySelector('input[autocomplete="name"]')?.value === 'Synthetic Second Customer')
    await page.getByText('No current sharing requests.').waitFor()
    await consentInput.fill(consentCode)
    await reviewRequest.click()
    await page.getByText('This request is unavailable for your account.').waitFor()
    if (await page.getByText('Synthetic Consent Venue', { exact: false }).count() !== 0) {
      throw new Error('Previous customer consent appeared after account switching')
    }
    await page.goto(portalOrigin + '/portal/bookings')
    await page.getByText('No Upcoming Reservations', { exact: true }).waitFor()
    await page.getByRole('button', { name: /^Past 0$/ }).waitFor()
    scenarioPassed = true
  } else {
    await page.goto(localApp)
    await page.getByRole('button', { name: 'Staff Portal' }).click()
    await page.getByLabel('Email', { exact: false }).waitFor()
    await page.getByLabel('Password', { exact: true }).waitFor()
    if (await page.getByRole('heading', { name: 'Verified reservation visits' }).count() !== 0) {
      throw new Error('Verified visit workspace is visible before staff authentication')
    }
  }

  if (localOnly) {
    scenarioPassed = true
  } else {
    stage = 'Staging Auth fixture creation'
    provisionAttempted = true
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, app_metadata: { haysa_browser_run: runId }
    })
    if (error || data.user?.email !== email || data.user.app_metadata.haysa_browser_run !== runId) {
      throw new Error('Fixture creation failed')
    }
    fixtureId = data.user.id

    stage = 'Temporary browser sign-in'
    await page.getByLabel('Email', { exact: false }).fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    const signedIn = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.origin === staging && url.pathname === '/auth/v1/token'
        && url.searchParams.get('grant_type') === 'password' && response.ok()
    })
    await Promise.all([signedIn, page.locator('button[type="submit"]').click()])

    stage = 'Workspace denial and reload'
    const denied = page.getByRole('heading', { name: 'Restaurant access unavailable' })
    await denied.waitFor()
    await page.reload()
    await denied.waitFor()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await page.getByRole('button', { name: 'Staff Portal' }).waitFor()
    scenarioPassed = true
  }
} catch {
  process.stderr.write(`${stage} failed for staging browser run ${runId}.\n`)
} finally {
  await browser?.close().catch(() => {})
  try {
    if (provisionAttempted && !fixtureId) {
      // Recover a creation whose response was lost, using only this run's
      // random credentials and server-issued marker.
      const { data } = await publicAuth.auth.signInWithPassword({ email, password })
      if (data.user?.email === email && data.user.app_metadata.haysa_browser_run === runId) {
        fixtureId = data.user.id
        await publicAuth.auth.signOut()
      }
      if (!fixtureId) throw new Error('Fixture creation outcome remains unknown')
    }
    if (fixtureId) {
      let deleted = false
      for (let attempt = 0; attempt < 3 && !deleted; attempt++) {
        await admin.auth.admin.deleteUser(fixtureId).catch(() => {})
        const result = await admin.auth.admin.getUserById(fixtureId).catch(() => null)
        deleted = result?.error?.status === 404 || result?.error?.code === 'user_not_found'
        if (!deleted && attempt < 2) await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)))
      }
      if (!deleted) throw new Error('Deletion could not be confirmed')
    }
    cleanupPassed = true
  } catch {
    process.stderr.write(`Confirm fixture cleanup for staging browser run ${runId} in the Auth dashboard.\n`)
  }
}

if (scenarioPassed && cleanupPassed) {
  process.stdout.write(portalSynthetic ? 'Local Portal sign-in, account export, consent isolation, reservation, staff completion, customer notification and account switching passed. No real SMS or hosted requests used.\n' : preflight
    ? 'Local browser preflight passed. No Auth requests or fixtures used.\n'
    : 'Staging browser password sign-in, workspace denial, reload, sign-out and fixture deletion passed.\n')
} else {
  process.exitCode = 1
}
