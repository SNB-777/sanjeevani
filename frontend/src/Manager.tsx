import { useState } from 'react'
import { BedSingle, Check, DoorOpen, Flag, LogIn, Package, Pencil, UsersRound } from 'lucide-react'
import type { Shelter } from './api'
import { snapshot } from './api'
import { inventory, issues, operationsAt, shortages, shortageLabels, supplies } from './session'
import type { Stock } from './session'
import { useCoordinator } from './simulation'
import { Capacity } from './Capacity'

function Stockroom({s,incoming}:{s:Shelter; incoming:number}) {
  const {session,busy,changeOperations} = useCoordinator()
  const {stock} = operationsAt(session,s.id)
  const [original,edit] = useState<string>()
  const editing = !!original
  const gaps = shortages(stock,incoming)
  return <section className="surface stock" id="stock">
    <div className="spread"><h2><Package/>Supplies</h2>
      {!editing && <button className="tool" onClick={()=>edit(JSON.stringify(stock))}><Pencil/>Update stock</button>}</div>
    {editing ? <form className="drawer" onSubmit={e=>{
      e.preventDefault()
      if (original !== JSON.stringify(stock) && !window.confirm('Inventory changed elsewhere. Replace the latest stock with this draft?')) return
      const form = new FormData(e.currentTarget)
      const next = Object.fromEntries(supplies.map(k=>[k,Number(form.get(k))])) as Stock
      changeOperations(s.id,{type:'stock',stock:next},()=>edit(undefined))
    }}>
      {supplies.map(k=><label key={k}>{k}<input type="number" name={k} min={0} max={10000} required defaultValue={stock[k]}/></label>)}
      <div className="pair"><button className="tool filled" disabled={!!busy}>Save inventory</button>
        <button type="button" className="tool" onClick={()=>edit(undefined)}>Cancel</button></div>
    </form> : supplies.map((k,i)=>{
      const gap = i===0 ? gaps.blankets : i===1 ? gaps.meals : 0
      return <div key={k} className="supply-row">
        <div className="spread"><b>{k}</b><span className={gap?'waiting':''}>{stock[k]} in stock {gap>0 && ' · '+gap+' short'}</span></div>
        {i!==2 && incoming>0 && <progress max={incoming} value={Math.min(stock[k],incoming)} aria-label={k+' for incoming people'}/>}
      </div>
    })}
    <p className="hint">Fictional planning cycle · One blanket and one meal per incoming person. Kits are inventory only. Only manual updates change stock.</p>
  </section>
}

function PlacementList({s,arrived=false}:{s:Shelter;arrived?:boolean}) {
  const {data,busy,stay} = useCoordinator()
  const groups = (arrived?data.arrived:data.confirmed).filter(([,sid])=>sid===s.id)
  return <div className="placement-list">
    <h3>{arrived?'On site':'Confirmed incoming'} · {groups.length} {groups.length===1?'group':'groups'}</h3>
    {!groups.length && <p className="sub">{arrived?'No recorded group arrivals.':'No incoming reservations.'}</p>}
    {groups.map(([id])=>{
      const g = data.groups.find(g=>g.id===id)!
      return <div className="spread guest" key={id}>
        <div><b>{id} · {g.size} {g.size===1?'person':'people'}</b>
          <small>{g.label || 'Fictional group'}{g.needs_access?' · Step-free access':''}</small></div>
        <button className={arrived?'tool':'tool filled'} disabled={!!busy}
          onClick={()=>stay(id,arrived?'depart':'arrive')}>{arrived?<DoorOpen/>:<LogIn/>}{arrived?'Record departure':'Mark arrived'}</button>
      </div>
    })}
  </div>
}

function Status({s}:{s:Shelter}) {
  const {session,changeOperations,busy,toggle,data,save} = useCoordinator()
  const {issue} = operationsAt(session,s.id)
  const [adjust,edit] = useState<string>()
  return <section className="surface" id="operations">
    <h2><Flag/>Operations</h2>
    {issue && <p className="suggestions">{issue.kind} · {issue.status}</p>}
    {(!issue || issue.status==='Resolved') && <form className="drawer" onSubmit={e=>{
      e.preventDefault()
      const kind = issues.find(v=>v===new FormData(e.currentTarget).get('issue'))
      if (kind) changeOperations(s.id,{type:'raise',kind})
    }}>
      <label>Issue for coordinator<select name="issue" required defaultValue=""><option value="">Choose an issue…</option>
        {issues.map(v=><option key={v}>{v}</option>)}</select></label>
      <button className="tool" disabled={!!busy}>Flag issue</button>
    </form>}
    <h3>Bed settings</h3>
    {adjust ? <form className="drawer" onSubmit={e=>{
      e.preventDefault()
      if (adjust !== JSON.stringify(s) && !window.confirm('Bed settings changed elsewhere. Replace the latest counts with this draft?')) return
      const fields = new FormData(e.currentTarget)
      const shelters = data.shelters.map(row=>row!==s ? row : {...s,capacity:Number(fields.get('capacity')),
        occupied:Number(fields.get('occupied')),reserved:Number(fields.get('reserved')),buffer:Number(fields.get('buffer'))})
      save({...snapshot(data),shelters},s.id,()=>edit(undefined))
    }}>
      <p className="sub">Exclude all groups listed in this portal from external counts.</p>
      <div className="pair">{(['capacity','occupied','reserved','buffer'] as const).map((key,i)=>
        <label key={key}>{['Capacity','External occupancy','External holds','Safety buffer'][i]}
          <input name={key} type="number" min={0} max={10000} required defaultValue={s[key]}/></label>)}</div>
      <div className="pair"><button className="tool filled" disabled={!!busy}>Save beds</button>
        <button className="tool" type="button" onClick={()=>edit(undefined)}>Cancel</button></div>
    </form> : <div className="inline-tools">
      <button className="tool" onClick={()=>edit(JSON.stringify(s))}>Edit capacity</button>
      <button className="tool" disabled={!!busy} onClick={()=>{
        if (!s.open || window.confirm('Close '+s.name+' and send affected reservations for coordinator review?')) toggle(s.id)
      }}>{s.open?'Close shelter':'Reopen shelter'}</button>
    </div>}
  </section>
}

export default function Manager() {
  const {session,data,managed,setManaged,busy,setError,events} = useCoordinator()
  const s = data.shelters.find(row=>row.id===managed)
  if (!s) return <p className="surface">Create a shelter in the coordinator simulation to continue.</p>
  const {arrived,confirmed,available} = inventory(session,s)
  const {issue,stock} = operationsAt(session,s.id)
  const gaps = shortages(stock,confirmed)
  const latest = events[0]
  return <div className="content hub">
    <div className="spread">
      <div><div className="eyebrow">Shelter manager</div>
        <h1>{s.name} <span className={s.open?'green':'red'}>{s.open?'Open':'Closed'}</span></h1></div>
      <label className="switch-shelter">Demo shelter
        <select value={managed} disabled={!!busy} onChange={e=>{setManaged(e.target.value);setError('')}}>
          {data.shelters.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
    </div>
    {latest?.role==='Shelter manager' && latest.detail.startsWith(s.name+' ·') &&
      <p key={latest.id} className="saved" role="status"><Check/>{latest.title} · {latest.detail}</p>}
    <section className="surface bed-plan">
      <div className="headcounts">
        <div><UsersRound/>Currently here<strong>{s.occupied+arrived}</strong></div>
        <div><LogIn/>Expected<strong>{confirmed}</strong></div>
        <div><BedSingle/>Available<strong>{available} <small>of {s.capacity} beds</small></strong></div>
      </div>
      <Capacity s={s}/>
      {(gaps.blankets>0 || gaps.meals>0 || issue && issue.status!=='Resolved') && <div className="warnings">
        {!!(gaps.blankets || gaps.meals) && <b>{shortageLabels(gaps)}</b>}
        {issue && issue.status!=='Resolved' && <b>{issue.kind} · {issue.status}</b>}
      </div>}
    </section>
    <div className="manager-jumps">
      <button onClick={()=>document.getElementById('stock')?.scrollIntoView()}><Package/>Supplies</button>
      <button onClick={()=>document.getElementById('operations')?.scrollIntoView()}><Flag/>Operations</button>
    </div>
    <div className="manager-columns" key={s.id}>
      <div>
        <section className="surface"><h2>Group stays</h2>
          <PlacementList s={s}/><PlacementList s={s} arrived/>
        </section>
        <Status s={s}/>
      </div>
      <Stockroom s={s} incoming={confirmed}/>
    </div>
  </div>
}
