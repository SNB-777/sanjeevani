import test from 'node:test'
import assert from 'node:assert/strict'
import {exchange,hydrate} from '../frontend/src/shared.ts'

test('session capability stays in a header on a local no-store request', async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({revision:3,unchanged:true}))
  assert.equal((await exchange('/read',{revision:3},'demo-only')).unchanged,true)
  const [url, options]=mock.mock.calls[0].arguments
  assert.equal(url,'/api/sessions/read')
  assert.equal(options.headers.Authorization,'Bearer demo-only')
  assert.equal(options.body,'{"revision":3}')
  assert.equal(options.cache,'no-store')
  assert.equal(options.redirect,'error')
  assert.equal(options.credentials,'omit')
})

test('conflict exposes status only',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({error:'private'},{status:409}))
  await assert.rejects(exchange('/command',{}),{message:'409'})
})

test('citizen hydration has no preset demand or inventory',()=>{
  const state=hydrate({role:'Citizen',revision:2,expiresAt:42})
  assert.deepEqual(state.data.groups,[])
  assert.deepEqual(state.data.shelters,[])
  assert.deepEqual(state.reports,[])
  assert.equal(state.operations.size,0)
})
