import test from 'node:test'
import assert from 'node:assert/strict'
import { complete, href, inventory, pageFromHash, pages, requestGate, startSession,
  subscribePage, totals, unchanged } from '../frontend/src/session.ts'
import { extractDraft, reviewedState } from '../frontend/src/reportState.ts'

const shelter = {id:'A', capacity:12, occupied:2, reserved:1, buffer:2, open:true}
const data = {groups:[{id:'G1',size:4},{id:'G2',size:3}], shelters:[shelter], confirmed:[['G1','A']]}
const result = {plan:{assignments:[['G1','A'],['G2','A']]}}
const action = {page:'Reports', title:'Review deferred', detail:'R1'}
const original = () => startSession(data,[{id:'R1',status:'pending',size:4}])

test('static routes round trip and invalid paths fall back to Overview', () => {
  assert.equal(pageFromHash(''), 'Overview')
  assert.equal(pageFromHash('#/coordinator/unknown'), 'Overview')
  for (const page of pages) assert.equal(pageFromHash(href(page)), page)
})

test('hash changes including history traversal notify only active listeners without fetching', t => {
  const calls = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'))
  globalThis.window = new EventTarget()
  t.after(()=>{delete globalThis.window})
  const visited = []
  const stop = subscribePage(()=>visited.push(pageFromHash(window.hash)))
  for (const page of ['Reports','Allocation','Reports','Allocation']) {
    window.hash = href(page)
    window.dispatchEvent(new Event('hashchange'))
  }
  stop()
  window.dispatchEvent(new Event('hashchange'))
  assert.deepEqual(visited,['Reports','Allocation','Reports','Allocation'])
  assert.equal(calls.mock.callCount(),0)
})

test('deferral preserves proposals and confirmations, which reduce beds only once', () => {
  const state = complete(original(), {result})
  const reports = [{id:'R1',status:'deferred',size:4}]
  const reviewed = complete(state,reviewedState(data,result,{changed:false,reports}),action)
  assert.equal(reviewed.result,result)
  assert.equal(reviewed.reports[0].status,'deferred')
  assert.deepEqual(totals(reviewed), {people:7,awaiting:0,confirmed:4,proposed:3,
    phase:'Proposed plan',usable:7,free:0,unresolved:1})
  const expired = complete(reviewed,{result:undefined,dirty:true})
  assert.equal(totals(expired).phase,'Recalculation required')
  assert.equal(totals(expired).free,3)
  assert.equal(inventory(expired,{...shelter,id:'B',open:false}).usable,0)
})

test('activity is unique, newest first and scoped to a simulation', () => {
  const one = complete(original(),{},action)
  const two = complete(one,{}, {...action,detail:'R2'})
  const idle = complete(two,{})
  assert.equal(idle.events,two.events)
  assert.equal(idle.events[1],one.events[0])
  assert.equal(new Set(two.events.map(e=>e.id)).size,2)
  assert.deepEqual(two.events.map(e=>e.detail),['R2','R1'])
  for (const e of two.events) {
    assert.equal(e.simulationId,two.simulationId)
    assert.equal(new Date(e.at).toISOString(),e.at)
  }
  const reset = original()
  assert.notEqual(reset.simulationId,two.simulationId)
  assert.deepEqual(reset.events,[])
})

test('superseded, duplicate and post-reset responses cannot publish activity or mutate state', () => {
  let state = original()
  const gate = requestGate()
  function submit() {
    const accept = gate.begin()
    return () => { if (accept()) state = complete(state,{result},action) }
  }
  const late = submit(), latest = submit()
  late()
  assert.equal(state.result, undefined)
  latest()
  latest()
  assert.equal(state.events.length,1)
  const stale = submit()
  gate.invalidate()
  state = original()
  stale()
  assert.equal(state.events.length,0)
  assert.equal(state.result,undefined)
})

test('identical edits are ignored while order, capacity and release are meaningful', () => {
  assert.ok(unchanged(data,structuredClone(data)))
  assert.ok(!unchanged(data,{...data, groups:data.groups.toReversed()}))
  assert.ok(!unchanged(data,{...data, shelters:[{...shelter,capacity:13}]}))
  assert.ok(!unchanged(data,{...data,confirmed:[]}))
})

test('mocked extraction preserves an uncertain count and explicit negative', async t => {
  const draft = {size:null,minimum:3,maximum:5,step_free:false,blankets:null}
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,'/api/reports/extract')
    return Response.json({available:true,draft})
  })
  assert.deepEqual(await extractDraft('तीन से पाँच',true),draft)
})
