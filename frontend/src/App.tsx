import { useEffect, useRef, useState } from 'react'
import Editor from './Editor'
import type { Edit, Coordinates } from './Editor'
import { Proof, Closure, BedAnalysis } from './Analysis'
import type { Snapshot, Marginal, Recovery } from './api'
import {
  ArrowRight, BedSingle, Check, CircleAlert, CircleHelp, House, LoaderCircle,
  MapPin, MoveRight, RotateCcw, Route, Snowflake, UsersRound, Workflow,
} from 'lucide-react'
import { available, destination, fmt, remaining, request, signed, snapshot } from './api'
import type { Scenario, Result, Comparison } from './api'
import AllocationMap from './AllocationMap'
import { NewReport, ReportQueue, ReviewPanel } from './Reports'
import { reviewedState } from './reportState'
import type { Report, ReviewResponse, Analysis } from './reportState'

const DEMO_NAME = 'Duplicate reports'

function Header({ reset, busy }: { reset: () => void; busy: boolean }) {
  return <header>
    <svg viewBox="0 0 44 44" width="43" height="43" aria-hidden="true" fill="none">
      <path d="M4 32V17L22 5l18 12v15" stroke="#60dfbf" strokeWidth="4" strokeLinejoin="round" />
      <path d="M10 25h7l4-8 4 15 3-7h6M12 38h20" stroke="white" strokeWidth="3.2" strokeLinejoin="round" />
    </svg>
    <div className="brand"><h1>SANJEEVANI</h1><p>Cold-wave relief coordination</p></div>
    <div className="location"><Snowflake size={16}/> Delhi simulation</div>
    <span className="notice">Fictional data only</span>
    <button className="reset" disabled={busy} onClick={reset}><RotateCcw size={16}/>Reset</button>
  </header>
}

type View = {
  data: Scenario
  result?: Result
  selected: string
  select: (id: string) => void
}

function Queue({ data, result, selected, select }: View) {
  const plan = result?.plan
  return <aside className="queue panel">
    <h2>Incoming groups <span className="count">{data.groups.length}</span></h2>
    <p className="sub">In arrival order</p>
    {!data.groups.length && <p>No incoming groups.</p>}
    {data.groups.map(g => {
      const fixed = destination(data.locked, g.id)
      const sid = fixed ?? destination(plan, g.id)
      const changed = result?.baseline && destination(result.baseline, g.id) !== sid
      return <button key={g.id} aria-pressed={selected === g.id} onClick={() => select(g.id)}
        className={'item ' + (sid === null ? 'critical' : '')}>
        <span className="token">{g.id}</span>
        <span className="grow"><b>{g.label && g.label + ' · '}{g.size} {g.size === 1 ? 'person' : 'people'}</b>
          {sid === null ? <small className="red"><CircleAlert/>Unassigned · Review</small>
            : sid ? <small className="green"><Check/>{fixed ? 'Confirmed' : 'Proposed'} · {sid}</small>
            : <small><i/>Pending</small>}
        </span>
        {changed && <span className="change">Changed</span>}
      </button>
    })}
    <h2 className="shelters">Shelters <span className="count">{data.shelters.length}</span></h2>
    <p className="sub">Beds remaining in this plan</p>
    {!data.shelters.length && <p>No shelters available.</p>}
    {data.shelters.map(s => {
      const free = remaining(data, plan, s)
      return <button key={s.id} aria-pressed={selected === s.id} onClick={() => select(s.id)} className="item">
        <span className="token house"><House size={19}/></span>
        <span className="grow"><b className="flex items-center justify-between">{s.name}
          <span className="beds">{s.open ? free + ' / ' + available(s) : 'Closed'}</span></b>
          <span className="track"><span style={{ width: free / (available(s) || 1) * 100 + '%' }}/></span>
        </span>
      </button>
    })}
  </aside>
}

function Inspector({ data, result, selected, select, comparison, why, busy, edit, toggle }: View & {
  edit: (e: Edit) => void; toggle: () => void
  comparison?: Comparison; why: (id: string) => void; busy: boolean
}) {
  const group = data.groups.find(g => g.id === selected)
  const shelter = data.shelters.find(s => s.id === selected)
  const point = group ?? shelter
  const plan = result?.plan
  const fixed = destination(data.locked, selected)
  const sid = fixed ?? destination(plan, selected)
  const other = group && !fixed && data.shelters.find(s => s.id !== sid && remaining(data, data.locked, s) >= group.size &&
    (!group.needs_access || s.accessible))
  const members = data.groups.filter(g => destination(plan ?? data.locked, g.id) === selected)
  return <aside className="inspector panel">
    <div className="eyebrow">Selection details</div>
    {!point ? <p>Select a group or shelter.</p> : <>
      <h2>{group ? <UsersRound/> : <House/>}{shelter ? shelter.name : group?.label || 'Group ' + selected}</h2>
      <p className="coords"><MapPin size={14}/>{point.lat.toFixed(4)}°, {point.lon.toFixed(4)}°</p>
      <div className="inline-tools">
        <button className="tool" disabled={busy} onClick={() => edit({kind: group ? 'group' : 'shelter', id: selected})}>
          Edit {group ? 'group' : 'shelter'}</button>
        {shelter && <button className="tool" disabled={busy} onClick={toggle}>
          {shelter.open ? 'Close shelter' : 'Reopen shelter'}</button>}
      </div>
    </>}
    {group && <>
      <dl>
        <div><dt>Group size</dt><dd>{group.size} people</dd></div>
        <div><dt>Access needs</dt><dd>{group.needs_access ? 'Step-free' : 'None specified'}</dd></div>
        <div><dt>Assignment</dt><dd className={sid === null ? 'red' : sid ? 'green' : ''}>
          {sid === null ? 'Review needed' : sid ? (fixed ? 'Confirmed · ' : 'Proposed · ') + sid : 'Pending'}</dd></div>
      </dl>
      <h3>{comparison ? 'Assigned to Shelter ' + sid : 'Straight-line distances'}</h3>
      {data.shelters.map(s => <button className={'distance ' + (s.id === sid ? 'green' : '')} key={s.id} onClick={() => select(s.id)}>
        <House size={16}/>{s.name}{s.id === sid && <Check size={16} className="green"/>}
        <b className="ml-auto">{fmt(data.distances[selected][s.id])} m</b>
      </button>)}
      {sid === null && <p className="alert">Unassigned. Review this group before proceeding.</p>}
      {sid && other && <button className="why" disabled={busy} onClick={() => why(other.id)}>
        <CircleHelp size={17}/>Why this shelter?</button>}
      {comparison ? <div className="analysis" role="status">
        <h3>Alternative placement</h3>
        <p>{comparison.explanation}</p>
        <b>{signed(comparison.distance_delta)} person-metres</b>
        <Proof result={comparison.alternative}/>
        {comparison.alternative.plan.assignments.map(([id, dest]) =>
          dest !== destination(plan, id) && <small key={id}>{id}<MoveRight/>{dest ? 'Shelter ' + dest : 'Unassigned'}</small>)}
      </div> : <p className="hint">{sid && other ? 'Test ' + selected + ' at Shelter ' + other.id + ' and compare the outcome.'
        : !plan ? 'Run Nearest First to see how arrival order affects placement.' :
        'Groups stay together. Each placement must fit in one compatible shelter.'}</p>}
    </>}
    {shelter && <>
      <dl>
        <div><dt>Status</dt><dd>{shelter.open ? 'Open' : 'Closed'}</dd></div>
        <div><dt>Accessible</dt><dd>{shelter.accessible ? 'Yes' : 'No'}</dd></div>
        <div><dt>Starting beds</dt><dd>{available(shelter)}</dd></div>
        <div><dt>Beds remaining</dt><dd>{remaining(data, plan, shelter)}</dd></div>
      </dl>
      <h3>Assigned groups</h3>
      {!members.length && <p className="hint">No groups placed here yet.</p>}
      {members.map(g => <button key={g.id} className="distance" onClick={() => select(g.id)}>
        {g.id} · {g.size} people <ArrowRight className="ml-auto" size={16}/></button>)}
    </>}
  </aside>
}

function Results({ data, result, busy, run, editing }: {
  data: Scenario; result?: Result; busy: string; run: (action: string) => void; editing: boolean
}) {
  const total = data.groups.reduce((n, g) => n + g.size, 0)
  const plan = result?.plan
  const optimized = !!result?.coverage_status
  return <footer>
    <div className="outcome" aria-live="polite">
      <div><div className="eyebrow">Accommodated</div>
        <strong className="green">{plan?.accommodated ?? '–'} <em>/ {total}</em></strong></div>
      <div><div className="eyebrow">Unassigned</div>
        <strong className={plan?.unassigned ? 'red' : ''}>{plan?.unassigned ?? '–'}</strong></div>
      <div><div className="eyebrow">Person-distance</div>
        <strong>{plan ? fmt(plan.person_metres) : '–'} <em>person-m</em></strong></div>
      <div className="status">
        <div className="eyebrow">Solver status</div>
        {busy ? <b className="flex gap-2"><LoaderCircle className="motion-safe:animate-spin" size={18}/>Calculating…</b> :
          !result ? <b>{data.confirmed.length ? 'Confirmations held' : 'Ready to allocate'}</b> :
          plan?.source === 'Confirmed' ? <b>Placements confirmed</b> : !optimized ? <b>Nearest First · Greedy</b> :
          <><b>{result.distance_status === 'OPTIMAL' ? 'CP-SAT · Proven optimal' : 'Best found · ' + plan?.source}</b><Proof result={result}/></>}
      </div>
    </div>
    <div className="actions">
      <button aria-pressed={!!plan && !optimized && plan.source !== 'Confirmed'} disabled={!!busy || editing || !total} onClick={() => run('greedy')}><Route/>Nearest First</button>
      <button aria-pressed={optimized} className="primary" disabled={!!busy || editing || !total} onClick={() => run('optimize')}><Workflow/>Optimize</button>
    </div>
  </footer>
}

export default function App() {
  const [presets, setPresets] = useState<Record<string, Scenario>>({})
  const [originalReports, setOriginalReports] = useState<Report[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [reviewing, setReviewing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [rid, setRid] = useState('')
  const [matches, setMatches] = useState<Analysis>()
  const [name, setName] = useState('')
  const [data, setData] = useState<Scenario>()
  const [result, setResult] = useState<Result>()
  const [selected, setSelected] = useState('')
  const [comparison, setComparison] = useState<Comparison>()
  const [analysis, setAnalysis] = useState<Marginal>()
  const [report, setReport] = useState<Recovery['report']>()
  const [edit, setEdit] = useState<Edit>()
  const [picking, setPicking] = useState(false)
  const [coords, setCoords] = useState<Coordinates>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [revision, setRevision] = useState(0)
  const sequence = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    Promise.all([
      request<Record<string, Scenario>>('presets', undefined, signal),
      request<Pick<ReviewResponse, 'scenario' | 'reports'>>('reports/demo', undefined, signal),
    ]).then(([items, demo]) => {
        if (controller.signal.aborted) return
        const [key, first] = Object.entries(items)[0]
        setPresets({...items, [DEMO_NAME]: demo.scenario})
        setOriginalReports(demo.reports)
        setName(key)
        setSelected(first.groups[0]?.id ?? '')
        setData(first)
      }).catch(() => {
        if (!controller.signal.aborted) setError('Cannot load scenarios. Check the Python server and reset.')
      })
    return () => controller.abort()
  }, [revision])

  function dismiss() {
    setReviewing(false)
    setCreating(false)
    setRid('')
    setMatches(undefined)
    setComparison(undefined)
    setAnalysis(undefined)
    setReport(undefined)
    setEdit(undefined)
    setPicking(false)
    setCoords(undefined)
    setError('')
  }

  function install(next: Scenario, id = '', outcome?: Result) {
    dismiss()
    setData(next)
    setSelected(id || next.groups[0]?.id || next.shelters[0]?.id || '')
    setResult(outcome)
  }

  function restore(key: string) {
    ++sequence.current
    setBusy('')
    if (!presets[key]) {
      setError('')
      setRevision(n => n + 1)
      return
    }
    setName(key)
    install(presets[key])
    setReports(key === DEMO_NAME ? originalReports : [])
    setReviewing(key === DEMO_NAME)
  }

  // Navigation can supersede an in-flight calculation. Only its own generation may publish.
  async function execute<T>(action: string, payload: object, publish: (value: T) => void) {
    if (!data) return
    const token = ++sequence.current
    setBusy(action)
    setError('')
    try {
      const value = await request<T>(action, {scenario: snapshot(data), ...payload})
      if (token === sequence.current) publish(value)
    } catch (e) {
      if (token === sequence.current) setError(e instanceof Error ? e.message : 'Request failed. Retry.')
    } finally {
      if (token === sequence.current) setBusy('')
    }
  }
  function select(id: string) {
    if (busy || edit || reviewing) return
    dismiss()
    setSelected(id)
  }

  if (!data) return <div className="workspace">
    <Header reset={() => restore(name)} busy={false}/>
    <p className="m-auto" role="status">{error || 'Loading Delhi simulation…'}</p>
  </div>

  const current = data
  const assignments = result?.plan.assignments
  const base = result?.baseline
  const view = { data, result, selected, select }

  function save(next: Snapshot, id: string) {
    if (reports.some(r => r.incident && !next.groups.some(g => g.id === r.incident))) {
      setError('This incident has source reports. Keep it to preserve their review history.')
      return
    }
    execute<Scenario>('scenario', {scenario: next}, value => install(value, id))
  }
  function reportAction(action: string, fields: object) {
    execute<ReviewResponse>('reports/' + action, {reports, ...fields}, response => {
      const next = reviewedState(current, result, response)
      setReports(next.reports)
      setData(next.data)
      setResult(next.result)
      setComparison(undefined)
      setAnalysis(undefined)
      setReport(undefined)
      setCreating(false)
      setCoords(undefined)
      setPicking(false)
      setRid(response.id ?? rid)
      setMatches(response.analysis)
      if (next.data.groups.length && !selected) setSelected(next.data.groups[0].id)
    })
  }

  function inspect(r: Report) {
    setError('')
    setCreating(false)
    setPicking(false)
    setCoords(undefined)
    setMatches(undefined)
    setRid(r.id)
    if (r.incident) setSelected(r.incident)
    else reportAction('analyze', {id: r.id})
  }

  function run(action: string) {
    dismiss()
    execute<Result>(action, {}, value => setResult(value))
  }
  function toggle() {
    const shelter = current.shelters.find(s => s.id === selected)
    if (!shelter) return
    if (!shelter.open) {
      save({...snapshot(current), shelters: current.shelters.map(s => s === shelter ? {...s, open: true} : s)}, selected)
      return
    }
    execute<Recovery>('close', {shelter: selected, assignments}, value => {
      install(value.scenario, selected, value.result)
      setReport(value.report)
    })
  }
  function apply(id: string) {
    const shelters = current.shelters.map(s => s.id === id ? {...s, capacity: s.capacity + 1} : s)
    execute<Scenario>('scenario', {scenario: {...snapshot(current), shelters}}, value => install(value, id))
  }
  const canConfirm = result?.coverage_status && assignments?.some(([id, sid]) =>
    sid && !destination(data.locked, id))
  const disabled = !!busy || !!edit || reviewing
  return <div className="workspace">
    <Header reset={() => restore(name)} busy={false}/>
    <nav className="tools" aria-label="Simulation tools">
      <select aria-label="Scenario" value={name} onChange={e => restore(e.target.value)}>
        {Object.keys(presets).map(key => <option key={key}>{key}</option>)}
      </select>
      <button className="tool" disabled={!!busy || !!edit} onClick={() => {dismiss(); setReviewing(!reviewing)}}>
        {reviewing ? 'Back to allocation' : 'Reports · ' + reports.filter(r => !r.incident).length + ' pending'}
      </button>
      <button className="tool" disabled={disabled} onClick={() => {dismiss(); setEdit({kind:'group'})}}>+ Group</button>
      <button className="tool" disabled={disabled} onClick={() => {dismiss(); setEdit({kind:'shelter'})}}>+ Shelter</button>
      <button className="tool" disabled={disabled} onClick={() => {
        dismiss()
        execute<Marginal>('marginal', {}, setAnalysis)
      }}>Where would one more bed help?</button>
      {data.confirmed.length > 0 && <button className="tool" disabled={disabled}
        onClick={() => save({...snapshot(data), confirmed: []}, selected)}>Release all ({data.confirmed.length})</button>}
      <button className="tool filled" disabled={disabled || !canConfirm}
        onClick={() => execute<Scenario>('confirm', {assignments}, value =>
          install(value, selected, {plan: value.locked}))}>Confirm placements</button>
    </nav>
    {error && <div className="banner error" role="alert"><CircleAlert size={17}/>{error}</div>}
    <main>
      {reviewing ? <ReportQueue data={data} reports={reports} selected={rid} inspect={inspect}
        busy={!!busy || creating} create={() => { setCreating(true); setError(''); setRid(''); setMatches(undefined) }}/>
        : <Queue {...view}/>}
      <AllocationMap {...view} key={name} plan={result?.plan}
        picking={picking} pick={value => { setCoords(value); setPicking(false) }}/>
      {creating ? <NewReport coords={coords} picking={picking} pick={() => setPicking(!picking)}
        add={item => reportAction('add', {report: item})} busy={!!busy}
        cancel={() => {dismiss(); setReviewing(true)}}/> :
        reviewing ? <ReviewPanel data={data} reports={reports} selected={rid} analysis={matches}
          busy={!!busy} decide={decision => reportAction('review', {id: rid, decision})}/> :
        edit ? <Editor data={data} edit={edit} save={save} cancel={dismiss} busy={!!busy}
        picking={picking} pick={() => setPicking(!picking)} coords={coords}/> :
        analysis ? <BedAnalysis analysis={analysis} apply={apply} dismiss={dismiss} busy={!!busy}/> :
        report && result ? <Closure report={report} result={result} dismiss={dismiss}/> :
        <Inspector {...view} busy={!!busy} comparison={comparison} edit={setEdit} toggle={toggle}
          why={shelter => execute<Comparison>('counterfactual', {group: selected, shelter, assignments}, setComparison)}/>}
    </main>
    <div className={'banner summary ' + (result?.plan.unassigned ? 'warning' : 'success')} role="status">
      {reviewing ? 'Simulation · Map and allocation totals show verified incidents only. Review scores never change demand.' :
        base && result ? <>
        <BedSingle size={18}/>vs Nearest First ({base.accommodated} placed · {fmt(base.person_metres)} person-m)
        <b>{signed(result.plan.accommodated - base.accommodated)} people</b>
        <b>{signed(result.plan.person_metres - base.person_metres)} person-m</b>
      </> : result?.plan.unassigned ? <><CircleAlert size={17}/>{result.plan.unassigned} people need review.</> :
        result?.plan.source === 'Confirmed' ? 'Confirmed in this simulation. Select a shelter to simulate closure.' :
        result ? 'Review proposed placements before confirming.' :
        'Arrival order follows the list. Edit a group to change its position.'}
    </div>
    <Results data={data} result={result} busy={busy} run={run} editing={!!edit || creating}/>
  </div>
}
