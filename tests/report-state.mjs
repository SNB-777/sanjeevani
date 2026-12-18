import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewedState, pendingReport, extractDraft } from '../frontend/src/reportState.ts'

test('a changed incident clears the proposal and greedy comparison', () => {
  const scenario = { groups: [{ id: 'I1', size: 5 }] }
  const next = reviewedState({}, { plan: {}, baseline: {} }, { changed: true, reports: [], scenario })
  assert.equal(next.result, undefined)
  assert.equal(next.data, scenario)
})

test('deferring or linking without changing demand preserves the plan', () => {
  const current = { groups: [] }
  const plan = { plan: { accommodated: 0 } }
  const reports = [{ status: 'deferred' }]
  assert.deepEqual(reviewedState(current, plan, { changed: false, reports }), { data: current, result: plan, reports })
})

test('confirmation is required and a manual report stays pending', () => {
  const fields = new FormData()
  fields.set('size','2')
  fields.set('wheelchair','no')
  fields.set('description','Two people')
  assert.equal(pendingReport(fields), null)
  fields.set('confirmed','on')
  const report = pendingReport(fields)
  assert.equal(report.needs_access,null)
  assert.deepEqual(report.details,{wheelchair:false})
  assert.equal(report.description,'Two people')
  assert.equal(report.incident,undefined)
})

test('only explicitly fictional text goes to extraction and quota allows manual entry', async t => {
  const mock = t.mock.method(globalThis,'fetch',async () => Response.json({available:false,error:'quota'},{status:429}))
  await assert.rejects(extractDraft('test',false))
  assert.equal(mock.mock.callCount(),0)
  await assert.rejects(extractDraft('test',true), /quota/)
  assert.deepEqual(JSON.parse(mock.mock.calls[0].arguments[1].body),{text:'test',synthetic:true})
})
