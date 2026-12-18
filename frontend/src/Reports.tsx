import { useState } from 'react'
import { available } from './api'
import type { Scenario } from './api'
import type { Report, Analysis } from './reportState'
import type { Coordinates } from './Editor'

const access = (v: boolean | null) => v === null ? 'Access unknown' : v ? 'Step-free required' : 'No step-free need'
const pct = (value: number) => Math.round(value * 100) + '%'

function Observation({ report }: { report: Report }) {
  return <>
    <b>{report.id} · {report.size} reported · {report.timestamp.slice(-5)}</b>
    <p>{report.description || 'No description'}</p>
    <small>{report.landmark || 'No landmark'} · {access(report.needs_access)}</small>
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
    <p className="sub">Reported sizes sum to {sum} before review.</p>
    <p><b>{data.groups.length} verified incidents · {people} people</b></p>
    <p className="sub">{beds} beds · {reports.filter(r => !r.incident).length} awaiting review</p>
    <button className="tool filled" disabled={busy || reports.length >= 15} onClick={create}>+ Fictional report</button>
    {reports.map(r => <button className="item" key={r.id} disabled={busy}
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
  const group = data.groups.find(g => g.id === target)
  const conflict = group && (group.size !== current.size ||
    (current.needs_access !== null && current.needs_access !== group.needs_access))
  return <form className="trial" onSubmit={e => {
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
          <h3>Ranked observations</h3>
          <p className="sub">{analysis.threshold === null ? 'Model unavailable · distance, time and count rule only'
            : 'Logistic regression · review score ≥ ' + analysis.threshold.toFixed(3) + ' flagged. Scores are not verified probabilities.'}</p>
          {!analysis.matches.length && <p>No other reports in this scenario.</p>}
          {analysis.matches.map(({id, score, flag, evidence: e}) => {
            const other = reports.find(r => r.id === id)!
            return <div key={id} className="trial">
              <strong className={flag ? 'waiting' : ''}>{score === null ? 'Rule' : score.toFixed(3)}
                {flag ? ' · Possible duplicate' : ' · Below threshold'}</strong>
              <Observation report={other}/>
              <p>{e.metres} m · {e.minutes} min · {e.count_gap ? 'Count differs by ' + e.count_gap : 'Same count'}</p>
              <p>{e.access_unknown ? 'Access unknown' : e.access_conflict ? 'Access conflict' : 'Same access requirement'}</p>
              <small>Text {e.text_missing || e.text === null ? 'unavailable' : pct(e.text)} · Landmark {e.landmark_missing ? 'unknown' : pct(e.landmark)}</small>
            </div>
          })}
          <fieldset disabled={busy}><Decision data={data} current={current} decide={decide}/></fieldset>
        </>}
      </>}
  </aside>
}

export function NewReport({ coords, picking, pick, add, busy, cancel }: {
  coords?: Coordinates; picking: boolean; pick: () => void; add: (r: object) => void
  busy: boolean; cancel: () => void
}) {
  return <aside className="panel drawer review">
    <h2>Fictional report</h2>
    <p className="sub">Synthetic observations only. No names, contact details or medical information.</p>
    <form onSubmit={e => {
      e.preventDefault()
      const fields = new FormData(e.currentTarget)
      const get = (k: string) => String(fields.get(k))
      add({ id: get('id'), synthetic: true, timestamp: '2026-12-18T' + get('time'),
        size: +get('size'), lat: +get('lat'), lon: +get('lon'), description: get('description'),
        landmark: get('landmark'), needs_access: get('access') ? get('access') === 'yes' : null })
    }}>
      <fieldset disabled={busy}>
        <div className="pair">
          <label>Report ID<input name="id" maxLength={20} required pattern="[A-Za-z0-9_\-]+"/></label>
          <label>18 Dec · Time<input type="time" name="time" defaultValue="20:15" required/></label>
        </div>
        <div className="pair" key={JSON.stringify(coords)}>
          <label>Latitude<input type="number" name="lat" step="any" min="-90" max="90" required defaultValue={coords?.lat}/></label>
          <label>Longitude<input type="number" name="lon" step="any" min="-180" max="180" required defaultValue={coords?.lon}/></label>
        </div>
        <button type="button" className="tool" aria-pressed={picking} onClick={pick}>
          {picking ? 'Click map or cancel pick' : 'Pick coordinates on map'}</button>
        <div className="pair">
          <label>People<input type="number" name="size" required min={1} max={10000}/></label>
          <label>Step-free access<select name="access"><option value="">Unknown</option><option value="yes">Needed</option><option value="no">Not needed</option></select></label>
        </div>
        <label>Landmark (optional)<input name="landmark" maxLength={48}/></label>
        <label>Description<textarea name="description" rows={2} maxLength={160}/></label>
        <button className="tool filled">Save and analyze</button>
        <button type="button" className="tool" onClick={cancel}>Cancel</button>
      </fieldset>
    </form>
  </aside>
}
