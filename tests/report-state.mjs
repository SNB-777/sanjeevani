import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewedState } from '../frontend/src/reportState.ts'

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
