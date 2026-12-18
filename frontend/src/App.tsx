import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import {
  ArrowRight, BedSingle, Check, CircleAlert, CircleHelp, House, LoaderCircle,
  MapPin, MoveRight, RotateCcw, Route, Snowflake, UsersRound, Workflow,
} from 'lucide-react'
import { available, destination, fmt, remaining, request, signed } from './api'
import type { Scenario, Plan, Result, Comparison } from './api'
import AllocationMap from './AllocationMap'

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
      const sid = destination(plan, g.id)
      const changed = result?.baseline && destination(result.baseline, g.id) !== sid
      return <button key={g.id} aria-pressed={selected === g.id} onClick={() => select(g.id)}
        className={'item ' + (sid === null ? 'critical' : '')}>
        <span className="token">{g.id}</span>
        <span className="grow"><b>{g.size} people</b>
          {sid === null ? <small className="red"><CircleAlert/>Unassigned · Review</small>
            : sid ? <small className="green"><Check/>Shelter {sid}</small>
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
        <span className="grow"><b className="flex items-center justify-between">Shelter {s.id}
          <span className="beds">{s.open ? free + ' / ' + available(s) : 'Closed'}</span></b>
          <span className="track"><span style={{ width: free / (available(s) || 1) * 100 + '%' }}/></span>
        </span>
      </button>
    })}
  </aside>
}

function Proof({ result }: { result: Result }) {
  return <span className="proof">Coverage {result.coverage_status} · Distance {result.distance_status}</span>
}

function Inspector({ data, result, selected, select, comparison, why, busy }: View & {
  comparison?: Comparison; why: (id: string) => void; busy: boolean
}) {
  const group = data.groups.find(g => g.id === selected)
  const shelter = data.shelters.find(s => s.id === selected)
  const point = group ?? shelter
  const plan = result?.plan
  const sid = destination(plan, selected)
  const other = group && data.shelters.find(s => s.id !== sid && available(s) >= group.size &&
    (!group.needs_access || s.accessible))
  const members = data.groups.filter(g => destination(plan, g.id) === selected)
  return <aside className="inspector panel">
    <div className="eyebrow">Selection details</div>
    {!point ? <p>Select a group or shelter.</p> : <>
      <h2>{group ? <UsersRound/> : <House/>}{group ? 'Group' : 'Shelter'} {selected}</h2>
      <p className="coords"><MapPin size={14}/>{point.lat.toFixed(4)}° N, {point.lon.toFixed(4)}° E</p>
    </>}
    {group && <>
      <dl>
        <div><dt>Group size</dt><dd>{group.size} people</dd></div>
        <div><dt>Access needs</dt><dd>{group.needs_access ? 'Step-free' : 'None specified'}</dd></div>
        <div><dt>Assignment</dt><dd className={sid === null ? 'red' : sid ? 'green' : ''}>
          {sid === null ? 'Review needed' : sid ? 'Shelter ' + sid : 'Pending'}</dd></div>
      </dl>
      <h3>{comparison ? 'Assigned to Shelter ' + sid : 'Straight-line distances'}</h3>
      {data.shelters.map(s => <button className={'distance ' + (s.id === sid ? 'green' : '')} key={s.id} onClick={() => select(s.id)}>
        <House size={16}/>Shelter {s.id}{s.id === sid && <Check size={16} className="green"/>}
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

function Results({ data, result, busy, run }: {
  data: Scenario; result?: Result; busy: string; run: (action: string) => void
}) {
  const total = data.groups.reduce((n, g) => n + g.size, 0)
  const plan = result?.plan
  const base = result?.baseline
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
          !result ? <b>Ready to allocate</b> : !base ? <b>Nearest First · Greedy</b> :
          <><b>{result.distance_status === 'OPTIMAL' ? 'CP-SAT · Proven optimal' : 'Best found · ' + plan?.source}</b><Proof result={result}/></>}
      </div>
    </div>
    <div className="actions">
      <button aria-pressed={!!plan && !base} disabled={!!busy || !total} onClick={() => run('greedy')}><Route/>Nearest First</button>
      <button aria-pressed={!!base} className="primary" disabled={!!busy || !total} onClick={() => run('optimize')}><Workflow/>Optimize</button>
    </div>
  </footer>
}

export default function App() {
  const [data, setData] = useState<Scenario>()
  const [result, setResult] = useState<Result>()
  const [selected, setSelected] = useState('')
  const [comparison, setComparison] = useState<Comparison>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    request<Scenario>('scenario', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      .then(s => {
        if (controller.signal.aborted) return
        setSelected(s.groups[0]?.id ?? s.shelters[0]?.id ?? '')
        setData(s)
      }).catch(() => {
        if (!controller.signal.aborted) setError('Cannot load the scenario. Check the Python server and reset.')
      })
    return () => controller.abort()
  }, [revision])

  function reset() {
    setError('')
    setComparison(undefined)
    setResult(undefined)
    setData(undefined)
    setRevision(n => n + 1)
  }
  async function run(action: string, shelter?: string) {
    setBusy(action)
    setError('')
    setComparison(undefined)
    try {
      if (shelter) {
        setComparison(await request<Comparison>(action, { group: selected, shelter, assignments: result?.plan.assignments }))
      } else {
        setResult(await request<Result>(action, {}))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed. Retry the calculation.')
    } finally {
      setBusy('')
    }
  }

  function select(id: string) {
    if (busy || id === selected) return
    setSelected(id)
    setComparison(undefined)
  }
  const base: Plan | undefined = result?.baseline
  const view = data && { data, result, selected, select }
  return <div className="workspace">
    <Header reset={reset} busy={!!busy}/>
    {error && <div className="banner error" role="alert"><CircleAlert size={17}/>{error}</div>}
    {!view ? !error && <p className="m-auto" role="status">Loading Delhi simulation…</p> :
      <>
        <main>
          <Queue {...view}/>
          <AllocationMap {...view} plan={result?.plan}/>
          <Inspector {...view} busy={!!busy} comparison={comparison} why={id => run('counterfactual', id)}/>
        </main>
        {base && result ? <motion.div className="banner success" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <BedSingle size={18}/>Compared with Nearest First ({base.accommodated} accommodated · {fmt(base.person_metres)} person-m)
          <b>{signed(result.plan.accommodated - base.accommodated)} people</b>
          <b>{signed(result.plan.person_metres - base.person_metres)} person-m</b>
        </motion.div> : result?.plan.unassigned ? <div className="banner warning" role="status">
          <CircleAlert size={17}/>{result.plan.unassigned} people need review. Try Optimize to compare placements.</div> : null}
        <Results data={view.data} result={result} busy={busy} run={run}/>
      </>}
  </div>
}
