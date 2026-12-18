import { useLayoutEffect, useRef, useState } from 'react'
import { available } from './api'
import type { Scenario } from './api'
import { extractDraft, pendingReport, type Draft, type Report, type Analysis } from './reportState'
import type { Coordinates } from './Editor'

const access = (v: boolean | null) => v === null ? 'Access unknown' : v ? 'Step-free required' : 'No step-free need'
const pct = (value: number) => Math.round(value * 100) + '%'

function Observation({ report }: { report: Report }) {
  return <>
    <b>{report.id} · {report.size} reported · {report.timestamp.slice(-5)}</b>
    <p>{report.description || 'No description'}</p>
    <small>{report.landmark || 'No landmark'} · {access(report.needs_access)}</small>
    {Object.entries(report.details ?? {}).map(([key, value]) =>
      <small key={key}>{key.replace('_', ' ')} · {typeof value === 'boolean' ? value ? 'Yes' : 'No' : value}</small>)}
    <small>{report.lat.toFixed(5)}, {report.lon.toFixed(5)} · {report.status} {report.incident}</small>
  </>
}

export function ReportQueue({ data, reports, selected, inspect, create, busy }: {
  data: Scenario; reports: Report[]; selected: string; inspect: (r: Report) => void
  create: () => void; busy: boolean
}) {
  const sum = reports.reduce((n, r) => n + r.size, 0)
  const people = data.groups.reduce((n, g) => n + g.size, 0)
  const beds = data.shelters.reduce((n, s) => n + available(s), 0)
  return <aside className="panel queue">
    <h2>Reports <span className="count">{reports.length}</span></h2>
    <p className="sub">{reports.filter(r => !r.incident).length} awaiting review · {reports.filter(r => r.incident).length} resolved
      <br/>{sum} people reported before review.</p>
    <p><b>{data.groups.length} verified incidents · {people} people</b></p>
    <p className="sub">{beds} usable beds before allocation</p>
    <button className="tool filled" disabled={busy || reports.length >= 15} onClick={create}>+ Fictional report</button>
    {[...reports].sort((a,b) => Number(!!a.incident) - Number(!!b.incident)).map(r => <button className="item" key={r.id} disabled={busy}
      aria-pressed={selected === r.id} onClick={() => inspect(r)}>
      <span className="grow"><b>{r.id} · {r.size} reported · {r.timestamp.slice(-5)}</b>
        <small className={r.incident ? 'green' : 'waiting'}>{r.status} {r.incident && ' · ' + r.incident}</small>
      </span>
    </button>)}
    <p className="hint">Select a pending or deferred report to compare it. Only verified incidents enter allocation.</p>
  </aside>
}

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
    {target && <div key={target}>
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
    <button className="tool" type="button" onClick={() => decide({action:'defer'})}>Defer review</button>
  </form>
}

export function ReviewPanel({ data, reports, selected, analysis, decide, busy }: {
  data: Scenario; reports: Report[]; selected: string; analysis?: Analysis
  decide: (decision: object) => void; busy: boolean
}) {
  const current = reports.find(r => r.id === selected)
  return <aside className="panel drawer review" key={selected}>
    <h2>Report review</h2>
    {!current ? <p className="hint">Choose a report or create a fictional observation. No personal information.</p> :
      <>
        <Observation report={current}/>
        {analysis && !current.incident && <>
          <h3>Reports to compare</h3>
          {analysis.threshold === null && <p className="sub">Model unavailable · distance, time and count rule only</p>}
          {!analysis.matches.length && <p>No other reports in this scenario.</p>}
          {analysis.matches.map(({id, score, flag, evidence: e}) => {
            const other = reports.find(r => r.id === id)!
            return <div key={id} className="trial">
              <strong className={flag ? 'waiting' : ''}>{flag ? 'Possible duplicate' : 'Lower similarity'}</strong>
              <Observation report={other}/>
              <p>{e.metres} m apart · {e.minutes} min apart · {e.count_gap ? 'Count differs by ' + e.count_gap : 'Same count'}</p>
              <p className={e.access_conflict ? 'alert' : ''}>{e.access_unknown ? 'Access unknown' : e.access_conflict ? 'Access conflict' : 'Same access requirement'}</p>
              <details><summary>Matching details</summary>
              {score !== null && <small>Logistic score {score.toFixed(3)} · threshold {analysis.threshold?.toFixed(3)}. Not a verified probability.</small>}
              <small>Text {e.text_missing || e.text === null ? 'unavailable' : pct(e.text)} · Landmark {e.landmark_missing ? 'unknown' : pct(e.landmark)}</small></details>
            </div>
          })}
          <fieldset className="decision-wrap" disabled={busy}><Decision data={data} current={current} decide={decide}/></fieldset>
        </>}
      </>}
  </aside>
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

export function NewReport({ coords, picking, pick, add, busy, cancel }: {
  coords?: Coordinates; picking: boolean; pick: () => void; add: (r: object) => void
  busy: boolean; cancel: () => void
}) {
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
        <label>Original report · English, Hindi or Hinglish
          <textarea name="description" rows={3} maxLength={160} value={text} readOnly={!!draft}
            onChange={e => { setText(e.target.value.replace(/[\r\n]+/g, ' ')); setFictional(false); setWarning('') }}/>
        </label>
        {draft ? <>
          <Guidance draft={draft}/>
          <button className="tool" type="button" onClick={() => {
            setDraft(undefined); setFictional(false); setConfirmed(false)
          }}>Discard suggestions and edit text</button>
        </> : <>
          <label><input type="checkbox" checked={fictional} onChange={e => setFictional(e.target.checked)}/>
            {' '}This is fictional. Send only this text to Google Gemini.</label>
          <button type="button" className="tool" disabled={!fictional || !text.trim()} onClick={analyze}>
            {loading ? 'Analyzing…' : 'Analyze report'}</button>
          {warning && <p role="alert" className="waiting">{warning} Enter details manually below.</p>}
          <p className="hint">Or enter details manually. Analysis replaces the fields below except ID, time and coordinates.</p>
        </>}
        <h3>Report details</h3>
        <div className="pair">
          <label>Report ID<input name="id" maxLength={20} required pattern="[A-Za-z0-9_\-]+"/></label>
          <label>18 Dec · Time<input type="time" name="time" defaultValue="20:15" required/></label>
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
            defaultValue={draft?.other_needs ?? ''}/></label>
        </div>
        <label><input type="checkbox" required name="confirmed" checked={confirmed} disabled={picking}
          onChange={e => setConfirmed(e.target.checked)}/> I confirm the coordinates and reviewed fictional details.</label>
        <button className="tool filled" disabled={!confirmed || picking}>Confirm and check duplicates</button>
        <button type="button" className="tool" onClick={cancel}>Cancel</button>
      </fieldset>
    </form>
  </aside>
}
