import test from 'node:test'
import assert from 'node:assert/strict'
import { city } from '../frontend/src/city.ts'

test('Delhi has repeatable, independent fictional groups and constrained beds', () => {
  const data = city()
  const {groups,shelters} = data
  assert.deepEqual(data, city())
  assert.equal(groups.length,40)
  assert.equal(shelters.length,12)
  assert.equal(groups.reduce((total,g)=>total+g.size,0),160)
  assert.equal(shelters.reduce((total,s)=>total+s.capacity-s.occupied-s.reserved-s.buffer,0),159)
  assert.equal(shelters.filter(s=>s.accessible).length,8)
  assert.equal(groups.filter(g=>g.needs_access).length,10)
  const points = [...groups,...shelters]
  assert.equal(new Set(points.map(p=>p.id)).size,points.length)
  assert.equal(new Set(points.map(p=>[p.lat,p.lon].join(','))).size,points.length)
  assert.ok(points.every(p=>p.synthetic && p.lat>28.5 && p.lat<28.8 && p.lon>77 && p.lon<77.4))
  groups[0].size=1
  assert.equal(city().groups[0].size,4)
})

test('city inputs fit the 8 KiB API limit including assignment pairs', () => {
  const scenario = city()
  const assignments = scenario.groups.map(group=>[group.id,'S12'])
  for (const body of [{scenario},{scenario, assignments},{scenario:{...scenario,confirmed:assignments}}]) {
    assert.ok(Buffer.byteLength(JSON.stringify(body))<=8192)
  }
})
