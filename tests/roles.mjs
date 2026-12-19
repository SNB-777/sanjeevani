import test from 'node:test'
import assert from 'node:assert/strict'
import { complete, inventory, operationsAt, pageFromHash, portal, roleOf, shortages, shelterAlerts, startSession, totals, updateOperations } from '../frontend/src/session.ts'
import { canSubmit, pendingReport, reportReference, reviewedState, simulationTime } from '../frontend/src/reportState.ts'

const s = {id:'A', name:'Shelter A',capacity:10,occupied:2,reserved:0,buffer:0,open:true}
const data = {groups:[{id:'g',size:3}],shelters:[s],confirmed:[],arrived:[],departed:[]}
const manager = 'Shelter manager'

test('generated references are unique, valid and protected against resubmission',()=>{
  const reports=[]
  for(let i=0;i<15;i++){
    const id=reportReference(reports)
    assert.match(id,/^[A-Za-z0-9_-]{1,20}$/)
    assert.ok(canSubmit(reports,id))
    reports.push({id})
    assert.ok(!canSubmit(reports,id))
  }
  assert.ok(!canSubmit(reports,reportReference(reports)))
})

test('a citizen submission remains pending and switching roles retains the original plan',()=>{
  const state=complete(startSession(data,[]),{result:{plan:{assignments:[['g','A']]}}})
  const form=new FormData()
  for(const [k,v] of Object.entries({size:'2',id:reportReference([]),confirmed:'yes',time:simulationTime(0)})) form.set(k,v)
  const row={...pendingReport(form),status:'pending',incident:null}
  assert.equal(row.timestamp,'2026-12-18T20:15')
  const response={changed:false,reports:[row]}
  const role=roleOf(pageFromHash(portal.Citizen))
  const next=complete(state,reviewedState(data,state.result,response),{role,title:'Citizen report submitted',detail:row.id,page:'Reports'})
  assert.equal(roleOf(pageFromHash('#/coordinator/reports')),'Coordinator')
  assert.equal(roleOf(pageFromHash(portal.Manager)),manager)
  assert.equal(next.reports[0].id,row.id)
  assert.equal(next.events[0].role,'Citizen')
  assert.equal(totals(next).people,3)
  assert.equal(totals(next).unresolved,1)
  assert.equal(inventory(next,s).available,8)
  assert.equal(inventory(next,s).free,5)
  assert.equal(next.result,state.result)
})

test('incoming, on-site and external occupancy count once even with a displayed plan',()=>{
  const pairs=[['g','A']]
  const step=changes=>inventory(complete(startSession({...data,...changes},[]),{result:{plan:{assignments:pairs}}}),s)
  const arriving=step({confirmed:pairs}), onsite=step({arrived:pairs})
  assert.deepEqual([step({}).available,arriving.available,onsite.available,step({groups:[],departed:['g']}).available],[8,5,5,8])
  assert.equal(onsite.proposed+onsite.confirmed,0)
  assert.equal(onsite.arrived,3)
  assert.equal(s.occupied,2)
})

test('manual stock and acknowledgements preserve placements, change only their shelter and reset cleanly',()=>{
  const state=startSession({...data,confirmed:[['g','A']]},[])
  const stock={Blankets:1,'Meal portions':0,'First-aid kits':0}
  const save={type:'stock',stock}
  for(const n of [-1,1.5,10001,NaN,'2',false]){
    assert.throws(()=>updateOperations(state,'A',{type:'stock',stock:{...stock,Blankets:n}},manager))
  }
  const next=updateOperations(state,'A',save,manager)
  assert.deepEqual(shortages(stock,3),{blankets:2,meals:3})
  assert.deepEqual(shortages(stock,0),{blankets:0,meals:0})
  assert.equal(updateOperations(next,'A',save,manager),next)
  const flag={type:'raise',kind:'Water interruption'}
  const open=updateOperations(next,'A',flag,manager)
  assert.throws(()=>updateOperations(open,'A',flag,manager))
  assert.throws(()=>updateOperations(open,'A',{type:'resolve'},'Coordinator'))
  assert.throws(()=>updateOperations(open,'B',flag,manager))
  const ack=updateOperations(open,'A',{type:'acknowledge'},'Coordinator')
  const done=updateOperations(ack,'A',{type:'resolve'},'Coordinator')
  assert.equal(done.data,state.data)
  assert.deepEqual(done.events.map(e=>e.role),['Coordinator','Coordinator',manager,manager])
  assert.deepEqual(operationsAt(done,'A').stock,stock)
  assert.equal(operationsAt(done,'A').issue.status,'Resolved')
  const reset=startSession(data,[])
  assert.equal(reset.operations.size,0)
  assert.deepEqual(operationsAt(reset,'A'),operationsAt(state,'A'))
  assert.equal(reset.events.length,0)
})

test('an operational issue stays visible above other supply notices',()=>{
  const seed = startSession({...data,shelters:[s,{...s,id:'B',name:'Shelter B'}],confirmed:[['g','A']]},[])
  const short = updateOperations(seed,'A',{type:'stock',stock:{Blankets:0,'Meal portions':2,'First-aid kits':1}},manager)
  const flagged = updateOperations(short,'B',{type:'raise',kind:'Heating unavailable'},manager)
  assert.deepEqual(shelterAlerts(flagged).map(a=>a.id),['B','A'])
  assert.match(shelterAlerts(flagged)[1].text,/1 meal short/)
})
