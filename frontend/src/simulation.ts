import { createContext, useContext, useEffect, useState } from 'react'
import { request, snapshot, fmt } from './api'
import type { Scenario, Snapshot, Result, Recovery, Marginal, Comparison } from './api'
import { reviewedState } from './reportState'
import type { Report, ReviewResponse, Analysis } from './reportState'
import { complete, requestGate, startSession, totals, unchanged, inventory } from './session'
import type { Action, Page } from './session'

export type Preset = {data: Scenario; reports: Report[]}

export function useSimulation(preset: Preset, page: Page) {
  const [session, setSession] = useState(() => startSession(preset.data, preset.reports))
  const [gate] = useState(requestGate)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [comparison, setComparison] = useState<Comparison>()
  const [analysis, setAnalysis] = useState<Marginal>()
  const [recovery, setRecovery] = useState<Recovery['report']>()
  const [selected, setSelected] = useState('')
  const [rid, setRid] = useState('')
  const [matches, setMatches] = useState<Analysis>()
  const {data, result, reports} = session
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
    if (reports.some(r => r.incident && !next.groups.some(g => g.id === r.incident))) {
      setError('This incident has source reports. Keep it to preserve its review history.')
      return
    }
    const prior = data.shelters.find(s => s.id === id)
    const shelter = next.shelters.find(s => s.id === id)
    if (shelter && prior) {
      const confirmed = inventory(session,prior).confirmed
      if (!shelter.accessible && data.groups.some(g => g.needs_access &&
        data.confirmed.some(([gid,sid]) => gid === g.id && sid === id))) {
        setError('A confirmed group requires step-free access here. Release placements in Allocation before changing access.')
        return
      }
      if (confirmed && shelter.capacity - shelter.occupied - shelter.reserved - shelter.buffer < confirmed) {
        setError('Keep at least ' + confirmed + ' usable beds for confirmed groups, or release placements in Allocation first.')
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
    execute<Scenario>('scenario', {scenario: next}, value => {
      install(value, action ?? event)
      done()
    })
  }

  function reportAction(action: 'add'|'analyze'|'review', fields: object, done?: () => void) {
    execute<ReviewResponse>('reports/' + action, {reports, ...fields}, response => {
      const next = reviewedState(data, result, response)
      const id = response.id ?? rid
      const row = next.reports.find(r => r.id === id)
      const prior = reports.find(r => r.id === id)
      const changed = row && prior?.status !== row.status
      const event: Action | undefined = changed ? {page:'Reports', title: {
        pending:'Report submitted', linked:'Report linked', verified:'Incident verified', deferred:'Review deferred',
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
    execute<Recovery>('close', {shelter:id, assignments}, value => {
      install(value.scenario, {page:'Shelters', title:'Shelter closed', detail:s.name + ' · ' +
        value.report.people + ' affected · ' + value.report.preserved.length + ' groups preserved'}, value.result)
      setRecovery(value.report)
      setSelected(id)
    })
  }
  function confirm() {
    execute<Scenario>('confirm', {assignments}, value =>
      install(value, {page:'Allocation', title:'Placements confirmed', detail:value.locked.accommodated + ' people confirmed'}, {plan:value.locked}))
  }
  function release() {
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
    execute<Marginal>('marginal', {}, value => {
      clearInspection()
      setSelected('')
      setAnalysis(value)
      setSession(complete(session, {}, {page:'Allocation', title:'Extra bed analysis calculated',
        detail:value.baseline.plan.accommodated + ' placed in the independent baseline'}))
    })
  }
  function why(shelter: string) {
    execute<Comparison>('counterfactual', {group:selected, shelter, assignments}, value => {
      setComparison(value)
      setSession(complete(session, {}, {page:'Allocation', title:'Alternative tested',
        detail:selected + ' at ' + shelter + ' · ' + value.alternative.plan.accommodated + ' placed'}))
    })
  }
  return {session, page, ...session, counts:totals(session), busy, error, setError,
    save, toggle, confirm, release, apply, analyze, run, why, comparison, analysis, recovery, clearInspection,
    selected, setSelected, rid, setRid, matches, inspect, reportAction, invalidate: gate.invalidate}
}

export const Simulation = createContext<ReturnType<typeof useSimulation> | null>(null)
export function useCoordinator() {
  const simulation = useContext(Simulation)
  if (!simulation) throw Error('Missing simulation')
  return simulation
}
