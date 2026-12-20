import { useState } from 'react'
import Editor from './Editor'
import type { Edit, Coordinates } from './Editor'
import { Proof, Closure, BedAnalysis } from './Analysis'
import { ArrowRight, BedSingle, Check, CircleAlert, CircleHelp, House, MoveRight, MapPin,
  Route, UsersRound, Workflow, ChevronRight, Plus, Map as MapIcon, X, ChevronDown, PanelLeftClose,
  ChartNoAxesColumnIncreasing, ArrowUpRight, Accessibility, LockKeyhole } from 'lucide-react'
import { available, destination, fmt, remaining, signed } from './api'
import type { Scenario, Result, Comparison } from './api'
import AllocationMap from './AllocationMap'
import { useCoordinator } from './simulation'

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
        <span className="grow" title={g.id}>
          <b>{g.label || g.size + (g.size === 1 ? ' person' : ' people')}
            {g.needs_access && <Accessibility aria-label="Step-free"/>}</b>
          <small>{g.id.length > 4 && <span className="incident-id" aria-label={g.id}>{g.id.length>10 ? g.id.slice(0,2)+'…'+g.id.slice(-6) : g.id} · </span>}
            {g.label && g.size + (g.size === 1 ? ' person · ' : ' people · ')}
            {sid === null ? 'Unassigned' : sid ? (fixed ? data.arrived.some(([id])=>id===g.id) ? 'Arrived' : 'Incoming' : 'Proposed') : 'Awaiting placement'}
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
        <button className="tool" disabled={busy || data.arrived.some(([id])=>id===selected)} onClick={() => edit({kind: group ? 'group' : 'shelter', id: selected})}>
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
          {sid === null ? 'Review needed' : sid ? (fixed ? data.arrived.some(([id])=>id===selected) ? 'Arrived · ' : 'Incoming · ' : 'Proposed · ') + sid : 'Pending'}</dd></div>
      </dl>
      <h3>Straight-line distances</h3>
      {data.shelters.map(s => <button className={'distance ' + (s.id === sid ? 'green' : '')} key={s.id} onClick={() => select(s.id)}>
        <House size={16}/>{s.name}{!s.open ? ' · Closed' : group?.needs_access && !s.accessible ? ' · No step-free access' : ''}{s.id === sid && <Check size={16} className="green"/>}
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

function Results({ data, result, busy, run, editing, confirm, release }: {
  data: Scenario; result?: Result; busy: string; run: (action: string) => void; editing: boolean
  confirm?: () => void; release: () => void
}) {
  const {counts} = useCoordinator()
  const total = counts.people
  const plan = result?.plan ?? data.locked
  const beds = data.shelters.reduce((n,s) => n + remaining(data, plan, s), 0)
  const optimized = !!result?.coverage_status
  const avg = plan.accommodated ? fmt(Math.round(plan.person_metres / plan.accommodated)) + ' m' : '—'
  const base = result?.baseline
  const status = !result ? counts.phase
    : plan.source === 'Confirmed' ? 'Confirmed' : !optimized ? 'Nearest first'
    : result.distance_status === 'OPTIMAL' && result.coverage_status === 'OPTIMAL' ? 'Proven optimal' : 'Best found'
  return <footer>
    <div className="outcome" aria-live="polite">
      <div><span>{counts.proposed ? counts.confirmed || data.arrived.length ? 'Placed incl. proposed' : 'Proposed' : data.arrived.length ? 'On site + incoming' : 'Confirmed'}</span><strong key={plan.accommodated} className="green">{plan.accommodated}<em> / {total}</em></strong></div>
      <div><span>Awaiting</span><strong className={result && plan.unassigned ? 'red' : ''}>{total - plan.accommodated}</strong></div>
      <div><span>Beds free</span><strong>{beds}</strong></div>
      <div className="average"><span>Avg. straight line</span><strong>{avg}</strong></div>
      <details className="status" key={status}>
        <summary>
          <span><ChartNoAxesColumnIncreasing/>{busy ? 'Working…' : status}<ChevronDown/></span>
          {base && <small>{signed(plan.accommodated - base.accommodated)} vs Nearest First</small>}
        </summary>
        <div>
          <h3>{counts.phase}</h3>
          <p>{counts.confirmed} incoming · {data.arrived.length} groups on site · {counts.proposed} proposed</p>
          <p>{total} {total === 1 ? 'person' : 'people'} · {plan.accommodated} accommodated</p>
          <p>Mean straight-line distance per accommodated person · {avg}</p>
          <p>Total · {fmt(plan.person_metres)} person-metres</p>
          {base && <p>Nearest First · {base.accommodated} placed · {fmt(base.person_metres)} person-metres.
            Change of {signed(plan.accommodated - base.accommodated)} people and {signed(plan.person_metres - base.person_metres)} person-metres.</p>}
          {optimized && result && <><p>CP-SAT · {plan.source}</p><Proof result={result}/></>}
          {!result && <p>Only incoming and on-site groups count until you run a plan.</p>}
        </div>
      </details>
    </div>
    {!editing && total > 0 && <div className="actions">
      {data.confirmed.length > 0 && <button className="tool" disabled={!!busy} onClick={release}>Release incoming ({data.confirmed.length})</button>}
      <button className="tool" aria-pressed={!!result && !optimized && plan.source !== 'Confirmed'} disabled={!!busy} onClick={() => run('greedy')}><Route/>Nearest First</button>
      {confirm ? <button className="tool filled" disabled={!!busy} onClick={confirm}><Check/>Confirm placements</button> :
        <button className="tool filled" disabled={!!busy} onClick={() => run('optimize')}><Workflow/>Optimize</button>}
    </div>}
  </footer>
}


function PlanGuide(){
  const {guided, result, data, counts, busy, run} = useCoordinator()
  const [closed,hide] = useState(false)
  const base = result?.baseline
  const gain = base && result ? result.plan.accommodated-base.accommodated : 0
  const first = result?.plan.source==='Nearest First' && !result.coverage_status
  const original = guided && counts.people===9 && counts.usable===9 && data.groups.length===3
  if (closed || (!base && !first && data.groups.length<20)) return null
  return <div className="plan-guide" aria-live="polite">
    {base && result ? <>
      <strong>Nearest First {base.accommodated} → Optimized {result.plan.accommodated}</strong>
      <span>{gain>0 ? gain+' more '+(gain===1?'person':'people')+' placed. ' : 'Same number placed. '}
      {original && gain===2 ? 'Groups of 3 and 2 share A. The group of 4 fits B.' :
        result.coverage_status==='OPTIMAL' ? 'Maximum coverage proven.' : 'More people may fit. Maximum not proven.'}</span>
    </> : first ? <>
      <strong>Nearest First · {result.plan.accommodated} of {counts.people} placed</strong>
      <span>{original && result.plan.accommodated===7 ? 'One bed free at each shelter. The last pair needs two together.' : 'Try optimizing all groups together.'}</span>
      <button disabled={!!busy} onClick={()=>run('optimize')}>Try Optimize <ArrowRight/></button>
    </> : <span>{counts.people} people · {counts.usable} usable beds. Select a group to focus the map.</span>}
    <button aria-label="Dismiss guidance" onClick={()=>hide(true)}><X/></button>
  </div>
}

export default function Allocation() {
  const {data, result, counts, page, selected, setSelected, save, analysis, recovery, comparison,
    apply, confirm, release, run, toggle, analyze, why, busy, clearInspection, setError} = useCoordinator()
  const [collapsed, setCollapsed] = useState(false)
  const [list, setList] = useState(false)
  const [edit,setEdit] = useState<Edit>()
  const [coords,setCoords] = useState<Coordinates>()
  const [picking,setPicking] = useState(false)
  const disabled = !!busy || !!edit
  function dismiss() {
    clearInspection()
    setEdit(undefined)
    setCoords(undefined)
    setPicking(false)
    setError('')
  }
  function close() {
    if (busy) return
    dismiss()
    setSelected('')
  }
  function select(id:string) {
    if (disabled) return
    dismiss()
    setSelected(id)
  }
  function startEdit(item:Edit) {
    dismiss()
    setEdit(item)
  }
  const view = {data, result, selected, select}
  const open = !!(edit || analysis || recovery || selected)
  const canConfirm = !!result?.coverage_status && counts.proposed > 0
  return <div className={['workspace', collapsed ? 'collapsed' : '', list ? 'listing' : '',
    open && !picking ? 'inspecting' : '', picking ? 'choosing' : ''].join(' ')}
    onKeyDown={e => {if (e.key === 'Escape') {
      if (picking) setPicking(false)
      else if (open) close()
      else setList(false)
    }}}>
    {!open && !list && <PlanGuide/>}
    <main>
      <div className="rail">
        <div className="scenario">
          <b>{counts.phase}</b>
          <button className="collapse-rail" aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}><PanelLeftClose/></button>
          <button className="mobile" onClick={() => setList(false)}><MapIcon/>Map</button>
        </div>
        <Queue {...view} add={startEdit} disabled={disabled}/>
        <button className="capacity" disabled={disabled} onClick={analyze}><BedSingle/>Where would one more bed help?<ArrowUpRight/></button>
      </div>
      {page === 'Allocation' && <AllocationMap {...view} plan={result?.plan} alternative={comparison?.alternative.plan} scenario="allocation"
        expand={() => {setCollapsed(false);setList(true)}} cancel={() => setPicking(false)}
        picking={picking} pick={value => {setCoords(value);setPicking(false)}}/>}
      {open && <section className="sheet" aria-label="Inspector" key={edit ? 'edit' : selected || 'analysis'}>
        <button className="dismiss" aria-label="Close details" disabled={!!busy} onClick={close}><X/></button>
        {edit ? <Editor data={data} edit={edit} save={(next,id)=>save(next,id,()=>{dismiss();setSelected(id)})}
          cancel={dismiss} busy={!!busy} picking={picking} pick={()=>setPicking(!picking)} coords={coords}/> :
          analysis ? <BedAnalysis analysis={analysis} apply={apply} dismiss={close} busy={!!busy}/> :
          recovery && result ? <Closure report={recovery} result={result} dismiss={dismiss}/> :
          <Inspector {...view} busy={!!busy} comparison={comparison} edit={startEdit} toggle={()=>toggle(selected)} why={why}/>}
      </section>}
    </main>
    <Results data={data} result={result} busy={busy} run={action=>{setList(false);run(action)}}
      editing={!!edit || !!analysis || !!comparison} release={release} confirm={canConfirm ? confirm : undefined}/>
  </div>
}
