import { useLayoutEffect, useRef, useState } from 'react'
import { ClipboardList, ArrowLeft, Plus } from 'lucide-react'
import { motion } from 'motion/react'
import { useCoordinator } from './simulation'
import { LocationPicker } from './LocationPicker'
import { cloud, type Scenario } from './api'
import { extractDraft, pendingReport, reportReference, simulationTime, type Draft, type Report, type Analysis } from './reportState'
import type { Coordinates } from './Editor'

const access = (v: boolean | null) => v === null ? 'Access unknown' : v ? 'Step-free required' : 'No step-free need'
const pct = (value: number) => Math.round(value * 100) + '%'

function Decision({ data, current, decide }: {
  data: Scenario; current: Report; decide: (decision: object) => void
}) {
  const [target, setTarget] = useState('')
  const form = useRef<HTMLFormElement>(null)
  useLayoutEffect(() => {
    if (target) form.current?.scrollIntoView({block: 'start'})
  }, [target])
  const group = data.groups.find(g => g.id === target)
  const conflict = group && (group.size !== current.size ||
    (current.needs_access !== null && current.needs_access !== group.needs_access))
  return <form ref={form} className="trial decision" onSubmit={e => {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    decide({action: group ? 'link' : 'separate', incident: group?.id ?? String(values.get('incident')),
      size: Number(values.get('size')), needs_access: values.get('access') === 'yes'})
  }}>
    <h3>Coordinator decision</h3>
    <label>Choose a resolution
      <select required value={target} onChange={e => setTarget(e.target.value)}>
        <option value="">Choose…</option>
        <option value=":new">Keep separate · new incident</option>
        {data.groups.map(g => <option key={g.id} value={g.id}>Link to {g.id} · {g.size} people</option>)}
      </select>
    </label>
    {target && <div className="resolution" key={target}>
      {group ? <p className={conflict ? 'alert' : 'hint'}>
        {conflict && 'Conflict. '}{group.id} currently has {group.size} people. {access(group.needs_access)}.
        Resolve both fields explicitly. The incident location stays fixed.
      </p> : <label>New incident ID<input name="incident" required maxLength={24} defaultValue={'I-' + current.id}/></label>}
      <label>Verified group size<input type="number" name="size" required min={1} max={10000}
        defaultValue={group ? undefined : current.size}/></label>
      <label>Step-free access required?
        <select required name="access" defaultValue="">
          <option value="">Resolve…</option><option value="yes">Yes</option><option value="no">No</option>
        </select>
      </label>
      <button className="tool filled">{group ? 'Link report' : 'Verify separate incident'}</button>
    </div>}
    <button className="tool" disabled={current.status === 'deferred'} type="button" onClick={() => decide({action:'defer'})}>{current.status === 'deferred' ? 'Deferred' : 'Defer review'}</button>
  </form>
}

function Observation({row, label}: {row:Report; label:string}) {
  return <section className="observation">
    <div className="eyebrow">{label} · {row.id}</div>
    <p dir="auto">{row.description || 'No message provided'}</p>
    <dl>
      <div><dt>Reported</dt><dd>{row.size} people · {row.timestamp.slice(-5)}</dd></div>
      <div><dt>Access</dt><dd>{access(row.needs_access)}</dd></div>
      <div><dt>Landmark</dt><dd>{row.landmark || 'Unknown'}</dd></div>
      <div><dt>Lat, lon</dt><dd>{row.lat.toFixed(5)}, {row.lon.toFixed(5)}</dd></div>
      {Object.entries(row.details ?? {}).map(([key,value]) => <div key={key}>
        <dt className="capitalize">{key.replace('_',' ')}</dt>
        <dd>{typeof value === 'boolean' ? value ? 'Yes' : 'No' : value}</dd>
      </div>)}
      <div><dt>Status</dt><dd className="capitalize">{row.status} {row.incident}</dd></div>
    </dl>
  </section>
}

function Comparison({row,analysis}: {row:Report; analysis:Analysis}) {
  const {reports,busy,data,reportAction,revision} = useCoordinator()
  const [reviewedAt] = useState(revision)
  const [candidate,choose] = useState('')
  const match = analysis.matches.find(m=>m.id === candidate) ?? analysis.matches[0]
  const other = match && reports.find(r=>r.id === match.id)
  const e = match?.evidence
  return <>
    <div className="spread">
      <h2>Review {row.id}</h2>
      {other && <label>Compare with <select value={match.id} onChange={event=>choose(event.target.value)}>
        {analysis.matches.map(m=><option key={m.id} value={m.id}>{m.id} · {m.flag ? 'Possible duplicate' : 'Lower similarity'}</option>)}
      </select></label>}
    </div>
    <div className="comparison">
      <Observation row={row} label="Original report"/>
      {other ? <Observation row={other} label="Candidate"/> : <p>No other reports to compare.</p>}
    </div>
    {analysis.threshold === null && <p className="waiting">Model unavailable · Using distance, time and count only</p>}
    {other && <div className="evidence">
      <b>{match.flag ? 'Possible duplicate' : 'Lower similarity'}</b>
      <span>{e.metres} m apart · {e.minutes} min apart</span>
      <strong className={e.count_gap ? 'red' : ''}>{e.count_gap ? 'Count differs by ' + e.count_gap : 'Same count'}</strong>
      <strong className={e.access_conflict ? 'red' : ''}>{e.access_unknown ? 'Access unknown' : e.access_conflict ? 'Access conflict' : 'Same access requirement'}</strong>
      <details><summary>Matching evidence</summary>
        {match.score !== null && <small>Logistic score {match.score.toFixed(3)} · threshold {analysis.threshold?.toFixed(3)}. Not a verified probability.</small>}
        <small>Text similarity {e.text_missing || e.text === null ? 'unavailable' : pct(e.text)} · Landmark similarity {e.landmark_missing ? 'unknown' : pct(e.landmark)}</small>
      </details>
    </div>}
    <fieldset className="decision-wrap drawer" disabled={!!busy}>
      <Decision data={data} current={row} decide={decision=>{
        if (reviewedAt !== revision && !window.confirm('Session changed since comparison. Apply this decision after reviewing the latest group details?')) return
        reportAction('review',{id:row.id,decision})
      }}/>
    </fieldset>
  </>
}

export function Reports() {
  const {reports,counts,rid,inspect,matches,setRid,busy,reportAction,page} = useCoordinator()
  const [creating,create] = useState(false)
  const [coords,setCoords] = useState<Coordinates>()
  const [picking,pick] = useState(false)
  const row = reports.find(r=>r.id === rid)
  const pane = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{ if (pane.current) pane.current.scrollTop = 0 },[rid])
  const pending = reports.filter(r=>r.status === 'pending').length
  const ordered = [...reports].sort((a,b)=> Number(!!a.incident) - Number(!!b.incident))
  const start = <button className="tool filled" disabled={!!busy || reports.length >= 15}
    onClick={()=>{setCoords(undefined);create(true)}}><Plus/>New report</button>
  return <div className={'inbox ' + (row ? 'reading' : '')}>
    <div className="inbox-list panel" hidden={creating}>
      <h2>Inbox <span>{reports.length}</span></h2>
      <p className="sub">{pending} pending · {counts.unresolved-pending} deferred · {reports.length-counts.unresolved} resolved</p>
      {start}
      {!reports.length && <div className="mobile"><div className="empty"><ClipboardList/><h2>No reports yet</h2>
        <p>Choose Duplicate reports to practice review.</p></div></div>}
      {ordered.map(r=><button key={r.id} aria-pressed={r.id===rid} disabled={!!busy} onClick={()=>inspect(r)}>
        <strong>{r.id} · {r.size} reported</strong><span>{r.timestamp.slice(-5)}</span>
        <small>{r.landmark || r.description || 'No landmark'}</small>
        <b className={r.incident ? 'green' : 'waiting'}>{r.status} {r.incident}</b>
      </button>)}
      <p className="hint">{reports.reduce((n,r)=>n+r.size,0)} people reported before review. Only verified incidents enter allocation.</p>
    </div>
    <div ref={pane} className="review-area panel" hidden={creating}>
      {row ? <motion.div className="reading-pane" key={rid} initial={{opacity:0}} animate={{opacity:1}}>
        <button className="mobile tool" disabled={!!busy} onClick={()=>setRid('')}><ArrowLeft/>Inbox</button>
        {row.incident ? <><h2>Resolved · {row.incident}</h2><Observation row={row} label="Original report"/></> :
          matches ? <Comparison row={row} analysis={matches}/> : <>
            <Observation row={row} label="Original report"/>
            <button className="tool" onClick={()=>inspect(row)} disabled={!!busy}>{busy ? 'Checking matches…' : row.status === 'deferred' ? 'Resume review' : 'Retry comparison'}</button>
          </>}
      </motion.div> : <div className="empty">
        <ClipboardList/><h2>{reports.length ? 'Select a report' : 'No reports yet'}</h2>
        <p>{reports.length ? 'Compare messages and decide which reports describe the same group.' :
          'Add a fictional observation or choose the Duplicate reports scenario to practice review.'}</p>
        <b>{counts.people} people in verified groups</b>
      </div>}
    </div>
    {creating && <NewReport coords={coords} picking={picking} pick={()=>pick(true)} busy={!!busy}
      add={report=>reportAction('add',{report},()=>create(false))} cancel={()=>create(false)}/>}
    {picking && page === 'Reports' && <LocationPicker pick={v=>{setCoords(v);pick(false)}} cancel={()=>pick(false)}/>}
  </div>
}

function Needs({name, label, value}: {name: string; label: string; value?: boolean | null}) {
  return <label>{label}{value != null && ' · AI'}
    <select name={name} defaultValue={value == null ? '' : value ? 'yes' : 'no'}>
      <option value="">Unknown</option><option value="yes">Needed</option><option value="no">Not needed</option>
    </select>
  </label>
}

function Guidance({draft: d}: {draft: Draft}) {
  return <section className="trial guidance" role="status">
    <h3>AI suggestions · verify before saving</h3>
    {(d.minimum != null || d.maximum != null) && <p>Reported range · {d.minimum ?? '?'} to {d.maximum ?? '?'}</p>}
    {d.size == null && <p className="alert">Confirm the exact count before entering it.</p>}
    {d.count_quote && <p>Count · “{d.count_quote}”</p>}
    {d.access_quote && <p>Access · “{d.access_quote}”</p>}
    {d.contradictions.map((v,i) => <p className="alert" key={i}>Conflict · {v}</p>)}
    {d.missing.length > 0 && <p className="waiting">Missing · {d.missing.join(', ')}</p>}
    {d.uncertainties.map((v,i) => <p key={i}>Uncertain · {v}</p>)}
    {d.questions.map((v,i) => <p key={i}>{v}</p>)}
  </section>
}

function NewReport({ coords, picking, pick, add, busy, cancel }: {
  coords?: Coordinates; picking: boolean; pick: () => void; add: (r: object) => void
  busy: boolean; cancel: () => void
}) {
  const {reports,shared} = useCoordinator()
  const [reference] = useState(()=>reportReference(reports))
  const [text, setText] = useState('')
  const [fictional, setFictional] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [loading, setLoading] = useState(false)
  const [warning, setWarning] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  async function analyze() {
    setLoading(true)
    setWarning('')
    setConfirmed(false)
    try {
      setDraft(await extractDraft(text, fictional))
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      setWarning(reason === 'quota' ? 'Gemini quota reached.' :
        reason === 'invalid_report' ? 'Check the text for contact details or line breaks.' :
        'AI analysis unavailable.')
    } finally {
      setLoading(false)
    }
  }
  return <aside className="panel drawer review">
    <h2>Fictional report</h2>
    <p className="sub">Synthetic observations only. No names, contact details or medical information.</p>
    <form onChange={e => {
      if (e.target.name !== 'confirmed') setConfirmed(false)
    }} onSubmit={e => {
      e.preventDefault()
      const report = pendingReport(new FormData(e.currentTarget))
      if (report && !loading && !picking) add(report)
    }}>
      <fieldset disabled={busy || loading}>
        <div>
        <label>Original report · English, Hindi or Hinglish
          <textarea name="description" rows={3} maxLength={160} value={text} readOnly={!!draft}
            onChange={e => { setText(e.target.value.replace(/[\r\n]+/g, ' ')); setFictional(false); setWarning('') }}/>
        </label>
        {cloud || shared ? <p className="hint">AI suggestions are disabled in this simulation. Enter the report details manually.</p> : draft ? <>
          <Guidance draft={draft}/>
          <button className="tool" type="button" onClick={() => {
            setDraft(undefined); setFictional(false); setConfirmed(false)
          }}>Discard suggestions and edit text</button>
        </> : <>
          <label><input type="checkbox" checked={fictional} onChange={e => setFictional(e.target.checked)}/>
            {' '}This is fictional. Send only this text to Google Gemini.</label>
          <button type="button" className="tool" disabled={!fictional || !text.trim()} onClick={analyze}>
            {loading ? 'Analyzing…' : 'Analyze report'}</button>
          {warning && <p role="alert" className="waiting">{warning} Enter details manually.</p>}
          <p className="hint">Or enter details manually. Analysis replaces the report details except ID, time and coordinates.</p>
        </>}
        </div><div>
        <h3>Report details</h3>
        <div className="pair">
          <label>Reference<input name="id" readOnly value={reference}/></label>
          <label>18 Dec · Time<input type="time" name="time" defaultValue={simulationTime(reports.length)} required/></label>
        </div>
        <div className="pair" key={JSON.stringify(coords)}>
          <label>Latitude<input type="number" name="lat" step="any" min="-90" max="90" required defaultValue={coords?.lat}/></label>
          <label>Longitude<input type="number" name="lon" step="any" min="-180" max="180" required defaultValue={coords?.lon}/></label>
        </div>
        <button type="button" className="tool" aria-pressed={picking} onClick={() => { setConfirmed(false); pick() }}>
          {picking ? 'Click map or cancel pick' : 'Pick coordinates on map'}</button>
        <div key={draft ? 'ai' : 'manual'}>
          <div className="pair">
            <label>People{draft?.size != null && !draft.contradictions.length && ' · AI'}
              <input type="number" name="size" required min={1} max={10000}
                defaultValue={draft?.contradictions.length ? undefined : draft?.size ?? undefined}/></label>
            <Needs name="access" label="Step-free access" value={draft?.step_free}/>
          </div>
          <label>Landmark (optional){draft?.landmark && ' · AI'}<input name="landmark" maxLength={48}
            defaultValue={draft?.landmark ?? ''}/></label>
          <details open={!!draft}><summary>Additional needs and counts</summary>
          <div className="pair">
            {(['children','elderly'] as const).map(k => <label key={k}>{k === 'children' ? 'Children' : 'Elderly'}
              {draft?.[k] != null && ' · AI'}<input type="number" name={k} min={0} max={10000}
                defaultValue={draft?.[k] ?? undefined} placeholder="Unknown"/></label>)}
          </div>
          <div className="pair">
            <Needs name="wheelchair" label="Wheelchair" value={draft?.wheelchair}/>
            <Needs name="blankets" label="Blankets" value={draft?.blankets}/>
          </div>
          <label>Other needs{draft?.other_needs && ' · AI'}<input name="other_needs" maxLength={160}
            defaultValue={draft?.other_needs ?? ''}/></label></details>
        </div>
        <label><input type="checkbox" required name="confirmed" checked={confirmed} disabled={picking}
          onChange={e => setConfirmed(e.target.checked)}/> I confirm the coordinates and reviewed fictional details.</label>
        <button className="tool filled" disabled={!confirmed || picking}>Confirm and check duplicates</button>
        <button type="button" className="tool" onClick={cancel}>Cancel</button>
      </div>
      </fieldset>
    </form>
  </aside>
}
