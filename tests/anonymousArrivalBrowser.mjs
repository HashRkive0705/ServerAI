import assert from 'node:assert/strict'
import { mkdtemp,realpath,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname,join,resolve } from 'node:path'
import { chromium } from 'playwright'
import { build,preview } from 'vite'
const api='http://127.0.0.1:44073'
const tempRoot=await realpath(tmpdir())
const outDir=await mkdtemp(join(tempRoot,'haysa-anonymous-browser-'))
let browser,server
try {
  const configuration={configFile:false,envDir:false,envPrefix:'HAYSA_UNUSED_BROWSER_',define:{
    'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),
    'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('synthetic-public-key')},logLevel:'error',
    build:{outDir,emptyOutDir:true,rollupOptions:{input:resolve('tests/fixtures/anonymousArrival.html')}}}
  await build(configuration)
  server=await preview({...configuration,preview:{host:'127.0.0.1',port:0,proxy:{}}})
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({headless:true,channel:process.platform==='win32'?'msedge':undefined})
  const context=await browser.newContext({serviceWorkers:'block'})
  await context.routeWebSocket(/.*/,socket=>socket.close())
  const page=await context.newPage(); page.setDefaultTimeout(10000)
  const errors=[];page.on('pageerror',error=>errors.push(error.message))
  const attempts=[];let mode='lost',release,entered
  const visit={id:'00000000-0000-0000-0000-000000000099',table_id:'arrival-table',guest_name:'Walk-in party',revision:'00000000-0000-0000-0000-000000000098',status:'active',party_size:2}
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url())
    if(url.origin===origin)return route.continue()
    if(url.origin!==api)return route.abort()
    const reply=json=>route.fulfill({json,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*'}})
    if(request.method()==='OPTIONS')return reply({})
    assert.equal(url.pathname,'/rest/v1/rpc/serverai_start_anonymous_visit')
    const body=request.postDataJSON();attempts.push(body)
    assert.deepEqual(Object.keys(body).sort(),['p_request','p_size','p_table','p_venue'])
    if(mode==='lost')return route.abort('connectionreset')
    if(mode==='delayed'){entered();await new Promise(resolve=>{release=resolve})}
    return reply({...visit,status:mode==='closed'?'completed':'active'})
  })
  await page.goto(origin+'/tests/fixtures/anonymousArrival.html')
  await page.getByText(/No name, phone number or customer account/).waitFor()
  await page.getByLabel('Arrival table').selectOption('arrival-table')
  await page.getByRole('button',{name:'Seat party and start order'}).click()
  await page.getByRole('status').getByText(/could not be confirmed/).waitFor()
  assert.equal(await page.getByLabel('Arrival table').isDisabled(),true)
  // A full reload loses component memory but retains the original request.
  await page.reload()
  await page.getByLabel('Arrival table').selectOption('arrival-table')
  mode='success'
  await page.getByRole('button',{name:'Seat party and start order'}).click()
  await page.getByLabel('Recorded arrival').getByText(visit.id+':arrival-table').waitFor()
  assert.deepEqual(attempts[1],attempts[0])
  assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith('haysa:anonymous-arrival:')).length),0)
  // A late old-venue response cannot navigate or expose its visit in the new floor.
  await page.reload();await page.getByLabel('Arrival table').selectOption('arrival-table')
  mode='delayed';const pending=new Promise(resolve=>{entered=resolve})
  await page.getByRole('button',{name:'Seat party and start order'}).click();await pending
  await page.getByRole('button',{name:'Switch synthetic venue'}).click();release()
  await page.waitForTimeout(100)
  assert.equal(await page.getByLabel('Recorded arrival').count(),0)
  mode='closed';await page.getByLabel('Arrival table').selectOption('arrival-table')
  await page.getByRole('button',{name:'Seat party and start order'}).click()
  await page.getByRole('status').getByText(/already closed/).waitFor()
  assert.notEqual(attempts.at(-1).p_request,attempts[0].p_request)
  assert.equal(await page.getByLabel('Recorded arrival').count(),0)
  assert.deepEqual(errors,[])
  console.log('Headless anonymous arrival passed: lost response, reload recovery, scoped request storage, closed-visit recovery and late venue response rejection')
} finally {
  await browser?.close();await server?.close()
  const resolved=await realpath(outDir);assert.equal(dirname(resolved),tempRoot)
  await rm(resolved,{recursive:true,force:true})
}
