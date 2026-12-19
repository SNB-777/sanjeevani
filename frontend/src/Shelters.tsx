import { useState } from 'react'
import { ArrowRight, Plus } from 'lucide-react'
import Editor from './Editor'
import type { Coordinates, Edit } from './Editor'
import { Closure } from './Analysis'
import { useCoordinator } from './simulation'
import { href, inventory } from './session'
import { LocationPicker } from './LocationPicker'

const fields = ['Capacity','Occupied','Reserved','Buffer','Usable','Proposed','Confirmed','Free']

export default function Shelters() {
  const {session,counts,data,save,toggle,result,recovery,clearInspection,busy,page,setError} = useCoordinator()
  const [edit,setEdit] = useState<Edit>()
  const [coords,setCoords] = useState<Coordinates>()
  const [picking,pick] = useState(false)
  function cancel() {
    setEdit(undefined)
    setCoords(undefined)
    setError('')
  }
  if (edit) return <div className="page">
    <div className="editor surface">
      <Editor data={data} edit={edit} save={(value,id)=>save(value,id,cancel)}
        busy={!!busy} cancel={cancel} coords={coords} picking={picking} pick={()=>pick(true)}/>
      {edit.id && <p className="hint">Keep enough usable beds and step-free access for confirmed groups. Release placements in Allocation before making conflicting edits.</p>}
    </div>
    {picking && page === 'Shelters' && <LocationPicker pick={v=>{setCoords(v);pick(false)}} cancel={()=>pick(false)}/>}
  </div>
  return <div className="page">
    <div className="content">
      <div className="spread">
        <h2>Bed inventory</h2>
        <button className="tool filled" disabled={!!busy} onClick={()=>setEdit({kind:'shelter'})}><Plus/>Add shelter</button>
      </div>
      <p className="sub">{data.shelters.filter(s=>s.open).length} open · {counts.usable} usable beds · {counts.free} free after placements</p>
      {recovery && result && <div className="surface recovery">
        <Closure report={recovery} result={result} dismiss={()=>{location.hash=href('Allocation');clearInspection()}}/>
      </div>}
      {data.shelters.length ? <table className="inventory">
        <thead><tr><th>Shelter</th>{fields.map(f=><th key={f}>{f}</th>)}<th>Manage</th></tr></thead>
        <tbody>{data.shelters.map(s=>{
          const {usable,proposed,confirmed,free} = inventory(session,s)
          return <tr key={s.id}>
            <th scope="row">{s.name}<small>{s.id} · <b className={s.open ? 'green' : 'red'}>{s.open ? 'Open' : 'Closed'}</b></small>
              <small>{s.accessible ? 'Step-free' : 'No step-free access'}</small></th>
            {[s.capacity,s.occupied,s.reserved,s.buffer,usable,proposed,confirmed,free].map((v,i)=>
              <td key={fields[i]}><span>{fields[i]}</span>{v}</td>)}
            <td><div className="inline-tools">
              <button className="tool" disabled={!!busy} onClick={()=>setEdit({kind:'shelter',id:s.id})}>Edit</button>
              <button className="tool" disabled={!!busy} onClick={()=>toggle(s.id)}>{s.open ? 'Close' : 'Reopen'}</button>
            </div></td>
          </tr>
        })}</tbody>
      </table> : <p className="hint">Add a fictional shelter to start allocating beds.</p>}
      <p className="hint">Usable beds exclude occupancy, reservations and the safety buffer. Closed shelters contribute zero.
        Free beds exclude both proposed and confirmed placements. Closing a shelter recalculates placements for review.</p>
      <a className="jump" href={href('Allocation')}>Inspect placements <ArrowRight/></a>
    </div>
  </div>
}
