import { useState } from 'react'
import type { Scenario, Snapshot, Point, Group, Shelter } from './api'
import { snapshot } from './api'

export type Edit = { kind: 'group' | 'shelter'; id?: string }
export type Coordinates = Pick<Point, 'lat' | 'lon'>

export default function Editor({ data, edit, save, cancel, pick, picking, coords, busy }: {
  data: Scenario; edit: Edit; save: (value: Snapshot, id: string) => void
  cancel: () => void; pick: () => void; picking: boolean; coords?: Coordinates; busy: boolean
}) {
  const group = edit.kind === 'group'
  const g = data.groups.find(r => r.id === edit.id)
  const s = data.shelters.find(r => r.id === edit.id)
  // Another page can change this record while this draft stays mounted.
  const [initial] = useState(g ?? s)
  const stale = initial && JSON.stringify(initial) !== JSON.stringify(g ?? s)
  const point = coords ?? initial
  const locked = g && [...data.confirmed,...data.arrived].some(([id]) => id === g.id)
  const count = data.groups.length + (g ? 0 : 1)
  const order = g ? data.groups.indexOf(g) + 1 : count

  function submit(form: FormData) {
    if (stale) return
    const id = String(form.get('id'))
    const num = (key: string) => Number(form.get(key))
    const base = { id, synthetic: true as const, lat: num('lat'), lon: num('lon') }
    const next = snapshot(data)
    if (group) {
      const record: Group = { ...base, label: String(form.get('label')).trim(),
        size: num('size'), needs_access: form.has('needs_access') }
      next.groups = data.groups.filter(r => r !== g)
      next.groups.splice(num('order') - 1, 0, record)
    } else {
      const record: Shelter = { ...base, name: String(form.get('name')).trim(),
        capacity: num('capacity'), occupied: num('occupied'), reserved: num('reserved'),
        buffer: num('buffer'), accessible: form.has('accessible'), open: s?.open ?? form.has('open') }
      next.shelters = s ? data.shelters.map(r => r === s ? record : r) : [...data.shelters, record]
    }
    save(next, id)
  }

  return <aside className="panel drawer">
    <h2>{edit.id ? 'Edit' : 'Add'} {edit.kind}</h2>
    <p className="sub">Fictional records only. No personal details.</p>
    <form onSubmit={e => { e.preventDefault(); submit(new FormData(e.currentTarget)) }}>
      {stale && <p className="alert" role="alert">This record changed on another page. Cancel and reopen it to edit the latest values.</p>}
      <fieldset disabled={busy}>
        <label>Unique ID<input name="id" required readOnly={!!edit.id} defaultValue={edit.id}
          maxLength={24} pattern="[A-Za-z0-9_\-]+" title="Letters, digits, hyphens or underscores"/></label>
        <label>{group ? 'Label (optional)' : 'Shelter name'}
          <input name={group ? 'label' : 'name'} defaultValue={g?.label ?? s?.name} required={!group} maxLength={60}/></label>
        <div className="pair" key={String(point?.lat) + '/' + point?.lon}>
          <label>Latitude<input name="lat" type="number" step="any" min="-90" max="90" defaultValue={point?.lat} required/></label>
          <label>Longitude<input name="lon" type="number" step="any" min="-180" max="180" defaultValue={point?.lon} required/></label>
        </div>
        <button type="button" className="tool" aria-pressed={picking} onClick={pick}>
          {picking ? 'Click map or cancel pick' : 'Pick coordinates on map'}</button>
        {group ? <>
          <div className="pair">
            <label>People<input name="size" type="number" required min={1} max={10000} defaultValue={g?.size ?? 1}/></label>
            <label>Arrival order<input name="order" type="number" required min={1} max={count} defaultValue={order}/></label>
          </div>
          <label><input type="checkbox" name="needs_access" defaultChecked={g?.needs_access}/> Requires step-free access</label>
        </> : <>
          <div className="pair">
            {(['capacity', 'occupied', 'reserved', 'buffer'] as const).map(key =>
              <label key={key} className="capitalize">{key==='occupied'?'External occupancy':key==='reserved'?'External holds':key}<input type="number" required name={key} min={0}
                max={10000} defaultValue={s?.[key] ?? 0}/></label>)}
          </div>
          <label><input type="checkbox" name="accessible" defaultChecked={s?.accessible ?? true}/> Accessible</label>
          {!s && <label><input type="checkbox" name="open" defaultChecked/> Open</label>}
        </>}
        <div className="pair">
          <button className="tool filled" type="submit" disabled={!!stale}>Save {edit.kind}</button>
          <button className="tool" type="button" onClick={cancel}>Cancel</button>
        </div>
        {locked && <p className="hint">Release confirmations before removing this group.</p>}
        {g && !locked && !stale && <button type="button" className="tool red" onClick={() =>
          save({...snapshot(data), groups: data.groups.filter(r => r !== g)}, '')}>Remove group</button>}
      </fieldset>
    </form>
  </aside>
}
