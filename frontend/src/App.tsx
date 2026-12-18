import { useEffect, useRef, useState } from 'react'
import Editor from './Editor'
import type { Edit, Coordinates } from './Editor'
import { Proof, Closure, BedAnalysis } from './Analysis'
import type { Snapshot, Marginal, Recovery } from './api'
import {
  ArrowRight, BedSingle, Check, CircleAlert, CircleHelp, House, MoveRight,
  MapPin, RotateCcw, Route, UsersRound, Workflow, ChevronRight, ClipboardList,
  PanelsTopLeft, Plus, Map as MapIcon, X, ChevronDown, FlaskConical, PanelLeftClose,
  ChartNoAxesColumnIncreasing, ArrowUpRight, Accessibility, LockKeyhole,
} from 'lucide-react'
import { available, destination, fmt, remaining, request, signed, snapshot } from './api'
import type { Scenario, Result, Comparison } from './api'
import AllocationMap from './AllocationMap'
import { NewReport, ReportQueue, ReviewPanel } from './Reports'
import { reviewedState } from './reportState'
import type { Report, ReviewResponse, Analysis } from './reportState'

const DEMO_NAME = 'Duplicate reports'

function Brand() {
  return <div className="brand">
    <svg viewBox="0 0 36 36" width="35" height="35" aria-hidden="true" fill="none">
      <path d="M2 17 18 4l16 13M6 17v14l12-10 12 10V17" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round"/>
      <circle cx="18" cy="14" r="3.1" fill="var(--mint)"/>
    </svg>
    <h1>SANJEEVANI</h1>
  </div>
}

type View = {
  data: Scenario
  result?: Result
  selected: string
  select: (id: string) => void
}

function Queue({ data, result, selected, select, add, disabled }: View & {
  add: (edit: Edit) => void; disabled: boolean
}) {
  const plan = result?.plan
  const review = (id: string) => destination(plan, id) === null
  const groups = [...data.groups].sort((a,b) => Number(review(b.id)) - Number(review(a.id)))
  return <aside className="queue panel">
    <div className="section-heading">
      <h2>Groups <span>{groups.length}</span></h2>
      <button disabled={disabled} onClick={() => add({kind:'group'})} aria-label="Add group"><Plus/>Add</button>
    </div>
    {!groups.length && <p>No incoming groups.</p>}
    {groups.map(g => {
      const fixed = destination(data.locked, g.id)
      const sid = fixed ?? destination(plan, g.id)
      const changed = result?.baseline && destination(result.baseline, g.id) !== sid
      return <button key={g.id} aria-pressed={selected === g.id} onClick={() => select(g.id)}
        disabled={disabled} className={'item ' + (sid === null ? 'critical' : '')}>
        <span className="token">{g.id.length <= 4 ? g.id : <UsersRound/>}</span>
        <span className="grow">
          <b>{g.label || (g.id.length > 4 ? g.id : g.size + (g.size === 1 ? ' person' : ' people'))}
            {g.needs_access && <Accessibility aria-label="Step-free"/>}</b>
          <small>{g.label && g.id.length > 4 && g.id + ' · '}
            {(g.label || g.id.length > 4) && g.size + (g.size === 1 ? ' person · ' : ' people · ')}
            {sid === null ? 'Unassigned' : sid ? (fixed ? 'Confirmed' : 'Proposed') : 'Awaiting placement'}
            {changed && ' · Changed'}</small>
        </span>
        {sid === null ? <span className="flag"><CircleAlert/>Review</span>
          : sid ? <span className="dest">{fixed ? <LockKeyhole/> : <ArrowRight/>}{sid}</span>
          : <ChevronRight className="chevron"/>}
      </button>
    })}
    <div className="section-heading shelters">
      <h2>Shelters <span>{data.shelters.length}</span></h2>
      <button disabled={disabled} onClick={() => add({kind:'shelter'})} aria-label="Add shelter"><Plus/>Add</button>
    </div>
    {!data.shelters.length && <p>No shelters available.</p>}
    {data.shelters.map(s => {
      const free = remaining(data, plan, s)
      return <button key={s.id} disabled={disabled} aria-pressed={selected === s.id} onClick={() => select(s.id)} className="item">
        <span className="token house"><House/></span>
        <span className="grow"><b>{s.name}</b>
          <small>{s.open ? free + ' of ' + available(s) + ' beds free' : 'Closed'}</small>
        </span>
        {s.open && <span className="track"><span style={{ width: free / (available(s) || 1) * 100 + '%' }}/></span>}
        <ChevronRight className="chevron"/>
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
    <div className="eyebrow">{group ? 'Group ' + selected : 'Shelter capacity'}</div>
    {!point ? <p>Select a group or shelter.</p> : <>
      <h2>{group ? <UsersRound/> : <House/>}{shelter ? shelter.name : group?.label ||
        (group?.size === 1 ? '1 person' : group?.size + ' people')}</h2>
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
        {group.label && <div><dt>Group size</dt><dd>{group.size}</dd></div>}
        <div><dt>Access needs</dt><dd>{group.needs_access ? 'Step-free' : 'None specified'}</dd></div>
        <div><dt>Assignment</dt><dd className={sid === null ? 'red' : sid ? 'green' : ''}>
          {sid === null ? 'Review needed' : sid ? (fixed ? 'Confirmed · ' : 'Proposed · ') + sid : 'Pending'}</dd></div>
      </dl>
      <h3>Straight-line distances</h3>
      {data.shelters.map(s => <button className={'distance ' + (s.id === sid ? 'green' : '')} key={s.id} onClick={() => select(s.id)}>
        <House size={16}/>{s.name}{s.id === sid && <Check size={16} className="green"/>}
        <b className="ml-auto">{fmt(data.distances[selected][s.id])} m</b>
      </button>)}
      {sid === null && <p className="alert">Unassigned. Review this group before proceeding.</p>}
      {!comparison && sid && other && <button className="why" disabled={busy} onClick={() => why(other.id)}>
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

function Results({ data, result, busy, run, editing, confirm, release, reviewing }: {
  data: Scenario; result?: Result; busy: string; run: (action: string) => void; editing: boolean
  confirm?: () => void; release: () => void; reviewing: boolean
}) {
  const total = data.groups.reduce((n, g) => n + g.size, 0)
  const plan = result?.plan ?? data.locked
  const beds = data.shelters.reduce((n,s) => n + remaining(data, plan, s), 0)
  const optimized = !!result?.coverage_status
  const avg = plan.accommodated ? fmt(Math.round(plan.person_metres / plan.accommodated)) + ' m' : '—'
  const base = result?.baseline
  const status = !result ? data.confirmed.length ? 'Confirmations held' : 'No plan yet'
    : plan.source === 'Confirmed' ? 'Confirmed' : !optimized ? 'Nearest first'
    : result.distance_status === 'OPTIMAL' && result.coverage_status === 'OPTIMAL' ? 'Proven optimal' : 'Best found'
  return <footer>
    <div className="outcome" aria-live="polite">
      <div><span>Accommodated</span><strong key={plan.accommodated} className="green">{plan.accommodated}<em> / {total}</em></strong></div>
      <div><span>Awaiting</span><strong className={result && plan.unassigned ? 'red' : ''}>{total - plan.accommodated}</strong></div>
      <div><span>Beds free</span><strong>{beds}</strong></div>
      <div className="average"><span>Avg. straight line</span><strong>{avg}</strong></div>
      <details className="status" key={status}>
        <summary>
          <span><ChartNoAxesColumnIncreasing/>{busy ? 'Working…' : status}<ChevronDown/></span>
          {base && <small>{signed(plan.accommodated - base.accommodated)} vs Nearest First</small>}
        </summary>
        <div>
          <h3>Current allocation</h3>
          <p>{total} {total === 1 ? 'person' : 'people'} · {plan.accommodated} accommodated</p>
          <p>Mean straight-line distance per accommodated person · {avg}</p>
          <p>Total · {fmt(plan.person_metres)} person-metres</p>
          {base && <p>Nearest First · {base.accommodated} placed · {fmt(base.person_metres)} person-metres.
            Change of {signed(plan.accommodated - base.accommodated)} people and {signed(plan.person_metres - base.person_metres)} person-metres.</p>}
          {optimized && result && <><p>CP-SAT · {plan.source}</p><Proof result={result}/></>}
          {!result && <p>Only confirmed placements count until you run a plan.</p>}
        </div>
      </details>
    </div>
    {!editing && total > 0 && <div className="actions">
      {data.confirmed.length > 0 && !reviewing && <button className="tool" disabled={!!busy} onClick={release}>Release all ({data.confirmed.length})</button>}
      {!reviewing && <button className="tool" aria-pressed={!!result && !optimized && plan.source !== 'Confirmed'} disabled={!!busy} onClick={() => run('greedy')}><Route/>Nearest First</button>}
      {confirm && !reviewing ? <button className="tool filled" disabled={!!busy} onClick={confirm}><Check/>Confirm placements</button> :
        <button className={reviewing ? 'tool' : 'tool filled'} disabled={!!busy} onClick={() => run('optimize')}><Workflow/>{reviewing ? 'Optimize verified groups' : 'Optimize'}</button>}
    </div>}
  </footer>
}

export default function App() {
  const [collapsed, setCollapsed] = useState(false)
  const [list, setList] = useState(false)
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
    setSelected(id)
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
    setList(key === DEMO_NAME)
    setCollapsed(false)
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
    <header><Brand/>Delhi simulation <button className="reset" onClick={() => restore(name)}>Reset</button></header>
    <p className="m-auto" role="status">{error || 'Loading Delhi simulation…'}</p>
  </div>

  const current = data
  const assignments = result?.plan.assignments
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
      setSelected(next.reports.find(r => r.id === (response.id ?? rid))?.incident ?? '')
    })
  }

  function inspect(r: Report) {
    setError('')
    setCreating(false)
    setPicking(false)
    setCoords(undefined)
    setMatches(undefined)
    setRid(r.id)
    setSelected(r.incident ?? '')
    if (!r.incident) reportAction('analyze', {id: r.id})
  }

  function run(action: string) {
    dismiss()
    setList(false)
    if (reviewing) setSelected('')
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
  const disabled = !!busy || !!edit || creating
  const open = !!(creating || (reviewing ? rid : edit || analysis || report || selected))
  function closePanel() {
    if (busy) return
    dismiss()
    setReviewing(reviewing)
    setSelected('')
    if (reviewing) setList(true)
  }
  function navigate(toReports: boolean) {
    dismiss()
    setReviewing(toReports)
    setList(toReports)
    setCollapsed(false)
    setSelected('')
  }
  function startEdit(item: Edit) {
    dismiss()
    setEdit(item)
  }
  const pending = reports.filter(r => !r.incident).length
  return <div className={['workspace', collapsed ? 'collapsed' : '', list ? 'listing' : '',
    open && !picking ? 'inspecting' : '', picking ? 'choosing' : ''].join(' ')}
    onKeyDown={event => { if (event.key === 'Escape' && !busy) {
      if (picking) setPicking(false)
      else if (open) closePanel()
      else setList(false)
    }}}>
    <header>
      <Brand/>
      <nav aria-label="Workspace">
        <button aria-pressed={!reviewing} disabled={disabled} onClick={() => navigate(false)}><PanelsTopLeft/>Allocation</button>
        <button aria-pressed={reviewing} disabled={disabled} onClick={() => navigate(true)}><ClipboardList/>Reports{pending > 0 && <b>{pending}</b>}</button>
      </nav>
      <div className="notice"><FlaskConical/>Simulation · Fictional data</div>
      <button className="reset" onClick={() => restore(name)} aria-label="Reset scenario"><RotateCcw/><span>Reset</span></button>
    </header>
    {error && <div className="banner error" role="alert"><CircleAlert/>{error}<button onClick={() => setError('')} aria-label="Dismiss error"><X/></button></div>}
    <main>
      <div className="rail">
        <div className="scenario">
          <label>Scenario
            <select aria-label="Scenario" value={name} onChange={e => restore(e.target.value)}>
              {Object.keys(presets).map(key => <option key={key}>{key}</option>)}
            </select><ChevronDown/>
          </label>
          <button className="collapse-rail" aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}><PanelLeftClose/></button>
          <button className="mobile" onClick={() => setList(false)}><MapIcon/>Map</button>
        </div>
        {reviewing ? <ReportQueue data={data} reports={reports} selected={rid} inspect={inspect}
          busy={disabled} create={() => { setCreating(true); setError(''); setRid(''); setMatches(undefined) }}/>
          : <Queue {...view} add={startEdit} disabled={disabled}/>}
        {!reviewing && <button className="capacity" disabled={disabled} onClick={() => {
          dismiss()
          setSelected('')
          execute<Marginal>('marginal', {}, setAnalysis)
        }}><BedSingle/><span>Where would one more bed help?</span><ArrowUpRight/></button>}
      </div>
      <AllocationMap {...view} plan={result?.plan} alternative={comparison?.alternative.plan} scenario={name}
        expand={() => { setCollapsed(false); setList(true) }} cancel={() => setPicking(false)}
        picking={picking} pick={value => { setCoords(value); setPicking(false) }}/>
      {open && <section className="sheet" aria-label="Inspector" key={creating ? 'create' : reviewing ? rid : edit ? 'edit' : selected || 'analysis'}>
        <button className="dismiss" aria-label="Close details" disabled={!!busy} onClick={closePanel}><X/></button>
        {creating ? <NewReport coords={coords} picking={picking} pick={() => setPicking(!picking)}
          add={item => reportAction('add', {report: item})} busy={!!busy} cancel={closePanel}/> :
          reviewing ? <ReviewPanel data={data} reports={reports} selected={rid} analysis={matches}
            busy={!!busy} decide={decision => reportAction('review', {id: rid, decision})}/> :
          edit ? <Editor data={data} edit={edit} save={save} cancel={() => dismiss()} busy={!!busy}
            picking={picking} pick={() => setPicking(!picking)} coords={coords}/> :
          analysis ? <BedAnalysis analysis={analysis} apply={apply} dismiss={closePanel} busy={!!busy}/> :
          report && result ? <Closure report={report} result={result} dismiss={dismiss}/> :
          <Inspector {...view} busy={!!busy} comparison={comparison} edit={setEdit} toggle={toggle}
            why={shelter => execute<Comparison>('counterfactual', {group: selected, shelter, assignments}, setComparison)}/>}
      </section>}
    </main>
    <Results data={data} result={result} busy={busy} run={run} editing={!!edit || creating || !!analysis || !!comparison}
      reviewing={reviewing} release={() => save({...snapshot(data), confirmed: []}, selected)}
      confirm={canConfirm ? () => execute<Scenario>('confirm', {assignments}, value =>
        install(value, selected, {plan: value.locked})) : undefined}/>
  </div>
}
