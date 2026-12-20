import { createContext, useContext, useEffect, useState } from 'react'
import { request, snapshot, fmt } from './api'
import type { Scenario, Snapshot, Result, Recovery, Marginal, Comparison } from './api'
import { reviewedState, canSubmit } from './reportState'
import type { Report, ReviewResponse, Analysis } from './reportState'
import { complete, requestGate, startSession, totals, unchanged, inventory, roleOf, updateOperations } from './session'
import type { Action, Destination, Change } from './session'

import {hydrate} from './shared'
import type {Sharing} from './shared'

export type Preset = {data: Scenario; reports: Report[]}

export function useSimulation(preset: Preset, page: Destination, shared?:Sharing, initial?:Result) {
  const [local, setSession] = useState(() => {
    const session = startSession(preset.data, preset.reports)
    return initial ? complete(session,{result:initial},{
      page:'Allocation', title:'Nearest First calculated',
      detail:initial.plan.accommodated+' placed · '+initial.plan.unassigned+' awaiting',
    }) : session
  })
  const [gate] = useState(requestGate)
  const session = shared?.view ? hydrate(shared.view) : local
  const [localBusy, setBusy] = useState('')
  const busy = shared?.busy || localBusy
  const [error, setError] = useState('')
  const [comparison, setComparison] = useState<Comparison & {revision?:number}>()
  const [analysis, setAnalysis] = useState<Marginal & {revision?:number}>()
  const [dismissed, dismissRecovery] = useState<number>()
  const [recovery, setRecovery] = useState<Recovery['report']>()
  const [selected, setSelected] = useState('')
  const [rid, setRid] = useState('')
  const [matches, setMatches] = useState<Analysis>()
  const {data, result, reports} = session
  const role = roleOf(page)
  const [managed,setManaged] = useState(data.shelters[0]?.id ?? '')
  const assignments = result?.plan.assignments

  useEffect(() => () => gate.invalidate(), [gate])
  async function execute<T>(action: string, payload: object, publish: (value: T) => void) {
    const accept = gate.begin()
    setBusy(action)
    setError('')
    let value: T
    try {
      value = await request<T>(action, {scenario: snapshot(data), ...payload})
    } catch (e) {
      if (accept()) {
        setError(e instanceof Error ? e.message : 'Request failed. Retry.')
        setBusy('')
      }
      return
    }
    if (accept()) {
      setBusy('')
      publish(value)
    }
  }

  function clearInspection() {
    setComparison(undefined)
    setAnalysis(undefined)
    dismissRecovery(shared?.view?.revision)
    setRecovery(undefined)
  }

  function install(next: Scenario, event: Action, outcome?: Result) {
    clearInspection()
    setSession(complete(session, {data: next, result: outcome,
      dirty: !outcome && (!!result || session.dirty)}, event))
    if (!next.groups.some(g => g.id === selected) && !next.shelters.some(s => s.id === selected)) setSelected('')
  }

  function save(next: Snapshot, id: string, done: () => void, action?: Action) {
    if (unchanged(data, next)) {
      setError('')
      done()
      return
    }
    if (reports.some(r => r.incident && !data.departed.includes(r.incident) && !next.groups.some(g => g.id === r.incident))) {
      setError('This incident has source reports. Keep it to preserve its review history.')
      return
    }
    const prior = data.shelters.find(s => s.id === id)
    const shelter = next.shelters.find(s => s.id === id)
    if (data.arrived.some(([gid]) => {
      const before = data.groups.find(g=>g.id===gid)
      return before !== next.groups.find(g=>g.id===gid)
    })) {
      setError('An on-site group cannot be edited or removed. Review with the manager.')
      return
    }
    if (shelter && (next.shelters.filter(s=>s.id===id).length>1 || next.groups.some(g=>g.id===id))) {
      setError('This ID is already in use. Choose a unique ID.')
      return
    }
    const editingShelter = shelter && prior && prior.open === shelter.open
    let reviewed = false
    if (shelter && prior) {
      const beds = inventory(session,prior)
      if (beds.arrived) {
        reviewed = window.confirm(beds.arrived+' people are on site at '+prior.name+'. Have you reviewed this change with the manager and accounted for everyone?')
        if (!reviewed) return
      }
      const confirmed = beds.confirmed + beds.arrived
      if (!shelter.accessible && data.groups.some(g => g.needs_access &&
        [...data.confirmed,...data.arrived].some(([gid,sid]) => gid === g.id && sid === id))) {
        setError('Keep step-free access for on-site and incoming groups. Only incoming reservations can be released.')
        return
      }
      if (confirmed && shelter.capacity - shelter.occupied - shelter.reserved - shelter.buffer < confirmed) {
        setError('Keep at least ' + confirmed + ' usable beds for on-site and incoming groups. Only incoming reservations can be released.')
        return
      }
    }
    const removed = data.groups.find(g => !next.groups.some(item => item.id === g.id))
    const event: Action = shelter ? {
      page:'Shelters', title: !prior ? 'Shelter created' : !prior.open && shelter.open ? 'Shelter reopened' :
        prior.capacity !== shelter.capacity ? 'Capacity changed' : 'Shelter updated',
      detail: shelter.name + ' · ' + (prior && prior.capacity !== shelter.capacity ? prior.capacity + ' → ' : '') + shelter.capacity + ' beds',
    } : {
      page:'Allocation', title: removed ? 'Group removed' : data.groups.some(g => g.id === id) ? 'Group updated' : 'Group created',
      detail: removed?.id ?? id,
    }
    if (shared) {
      const row = shelter ?? next.groups.find(g=>g.id===id)
      if (removed) return shared.command('remove',{group:removed.id},done)
      if (shelter && prior && !prior.open && shelter.open) return shared.command('reopen',{shelter:id},done)
      if (!shelter) return shared.command('group',{row,order:next.groups.findIndex(g=>g.id===id)+1},done)
      return shared.command('edit',{row,reviewed},done)
    }
    const payload = editingShelter ? {shelter,reviewed} : {scenario:next}
    execute<Scenario>(editingShelter ? 'shelter' : 'scenario', payload, value => {
      install(value, action ?? {...event,role})
      done()
    })
  }

  function reportAction(action: 'add'|'analyze'|'review', fields: object, done?: (reference?:string) => void) {
    if (busy) return
    if (action === 'add' && !canSubmit(reports,(fields as {report:Report}).report.id)) {
      setError('Already submitted or the inbox is full.')
      return
    }
    if (shared) return shared.command<{analysis?:Analysis;reference?:string}>(action,fields,response=>{
      if (action === 'analyze') setMatches(response.analysis)
      else setMatches(undefined)
      done?.(response.reference)
    })
    execute<ReviewResponse>('reports/' + action, {reports, ...fields}, response => {
      const next = reviewedState(data, result, response)
      const id = response.id ?? rid
      const row = next.reports.find(r => r.id === id)
      const prior = reports.find(r => r.id === id)
      const changed = row && prior?.status !== row.status
      const event: Action | undefined = changed ? {role,page:'Reports', title: {
        pending:role === 'Citizen' ? 'Citizen report submitted' : 'Report submitted', linked:'Report linked', verified:'Incident verified', deferred:'Review deferred',
      }[row.status], detail: row.id + (row.incident ? ' → ' + row.incident : '') + ' · ' + row.size + ' reported'} : undefined
      if (response.changed) clearInspection()
      if (action !== 'analyze') setSession(complete(session, {...next,
        dirty: session.dirty || (response.changed && !!result)}, event))
      setRid(id)
      setMatches(response.analysis)
      done?.()
    })
  }

  function inspect(row: Report) {
    setError('')
    setRid(row.id)
    setMatches(undefined)
    if (!row.incident) reportAction('analyze', {id: row.id})
  }

  function run(action: string) {
    if (shared) return shared.command(action,{},clearInspection)
    execute<Result>(action, {}, value => {
      clearInspection()
      setSession(complete(session, {result:value, dirty:false}, {
        page:'Allocation', title: action === 'greedy' ? 'Nearest First calculated' : 'Optimization calculated',
        detail: value.plan.accommodated + ' placed · ' + value.plan.unassigned + ' awaiting · ' + fmt(value.plan.person_metres) + ' person-m',
      }))
    })
  }
  function toggle(id: string) {
    const s = data.shelters.find(item => item.id === id)
    if (!s) return
    if (!s.open) {
      save({...snapshot(data), shelters:data.shelters.map(item => item === s ? {...s, open:true} : item)}, id, () => {})
      return
    }
    if (data.arrived.some(([,sid])=>sid===id)) {
      setError('Closure blocked. People are on site. Review with the shelter manager. Record departures only when groups actually leave in the simulation.')
      return
    }
    if (shared) return shared.command('close',{shelter:id},()=>setSelected(id))
    execute<Recovery>('close', {shelter:id, assignments}, value => {
      install(value.scenario, {role,page:'Shelters', title:'Shelter closed', detail:s.name + ' · ' +
        value.report.people + ' affected · ' + value.report.preserved.length + ' groups preserved'}, value.result)
      setRecovery(value.report)
      setSelected(id)
    })
  }
  function confirm() {
    if (shared) return shared.command('confirm',{})
    execute<Scenario>('confirm', {assignments}, value =>
      install(value, {page:'Allocation', title:'Reservations confirmed', detail:counts.proposed + ' people newly expected'}, {plan:value.locked}))
  }
  function release() {
    if (shared) return shared.command('release',{})
    save({...snapshot(data), confirmed:[]}, '', () => {}, {
      page:'Allocation', title:'Placements released', detail:data.confirmed.length + ' groups released',
    })
  }
  function apply(id: string) {
    const shelters = data.shelters.map(s => s.id === id ? {...s, capacity:s.capacity+1} : s)
    save({...snapshot(data), shelters}, id, () => setSelected(id), {
      page:'Shelters', title:'One bed added', detail:'Capacity increased at ' + id,
    })
  }
  function analyze() {
    if (shared) return shared.command<Marginal>('marginal',{},setAnalysis)
    execute<Marginal>('marginal', {}, value => {
      clearInspection()
      setSelected('')
      setAnalysis(value)
      setSession(complete(session, {}, {page:'Allocation', title:'Extra bed analysis calculated',
        detail:value.baseline.plan.accommodated + ' placed in the independent baseline'}))
    })
  }
  function why(shelter: string) {
    if (shared) return shared.command<Comparison>('counterfactual',{group:selected,shelter},setComparison)
    execute<Comparison>('counterfactual', {group:selected, shelter, assignments}, value => {
      setComparison(value)
      setSession(complete(session, {}, {page:'Allocation', title:'Alternative tested',
        detail:selected + ' at ' + shelter + ' · ' + value.alternative.plan.accommodated + ' placed'}))
    })
  }
  function changeOperations(id:string, change:Change, done?:()=>void) {
    if (busy || (role === 'Shelter manager' && id !== managed)) return
    if (shared) {
      const {type,...fields} = change
      return shared.command(type,{shelter:id,...fields},done)
    }
    try {
      setError('')
      setSession(updateOperations(session,id,change,role))
      done?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check this update.')
    }
  }
  function stay(group:string, action:'arrive'|'depart') {
    const g = data.groups.find(row=>row.id===group)
    const s = data.shelters.find(row=>row.id===managed)
    if (busy || !g || !s || role !== 'Shelter manager') return
    const arrival = action === 'arrive'
    if (!arrival && !window.confirm('Record departure for '+group+'? This ends its stay and removes it from active demand.')) return
    if (shared) return shared.command('stay',{group,shelter:managed,action})
    execute<Scenario>('stay', {group,shelter:managed,action}, value=>{
      const before = inventory(session,s).available
      const event = {role,page:'Shelters' as const,title:arrival ? 'Arrival confirmed' : 'Departure recorded',
        detail:s.name+' · '+group+' · '+g.size+' people · Free beds '+before+' → '+(arrival?before:before+g.size)}
      if (arrival) setSession(complete(session,{data:value},event))
      else install(value,event,value.locked.unassigned===0 ? {plan:value.locked} : undefined)
    })
  }
  const counts = totals(session)
  return {session, guided:!!initial && !shared && data===preset.data, revision:shared?.view?.revision, shared:!!shared, page, role, managed, setManaged, changeOperations, stay, ...session, counts, busy, error, setError,
    save, toggle, confirm, release, apply, analyze, run, why,
    comparison:shared && comparison?.revision !== shared.view?.revision ? undefined : comparison,
    analysis:shared && analysis?.revision !== shared.view?.revision ? undefined : analysis,
    recovery:shared ? dismissed===shared.view?.revision ? undefined : shared.view?.recovery : recovery, clearInspection,
    selected, setSelected, rid, setRid, matches, inspect, reportAction, invalidate: gate.invalidate}
}

export const Simulation = createContext<ReturnType<typeof useSimulation> | null>(null)
export function useCoordinator() {
  const simulation = useContext(Simulation)
  if (!simulation) throw Error('Missing simulation')
  return simulation
}
