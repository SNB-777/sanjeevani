import { motion, useReducedMotion } from 'motion/react'
import type { Shelter } from './api'
import { inventory, operationsAt, shortages, shortageLabels } from './session'
import { useCoordinator } from './simulation'

export function Capacity({s,compact=false}:{s:Shelter;compact?:boolean}) {
  const {session} = useCoordinator()
  const {arrived,confirmed,available} = inventory(session,s)
  const reduced = useReducedMotion()
  const parts = [
    ['External occupancy',s.occupied],['Arrived',arrived],['External holds',s.reserved],
    ['Incoming',confirmed],['Safety buffer',s.buffer], [s.open?'Available':'Closed',s.open?available:s.capacity-s.occupied-s.buffer-s.reserved],
  ] as const
  return <div className={compact?'capacity-view mini':'capacity-view'}>
    <div className="bed-bar" role="img" aria-label={parts.map(([k,v])=>k+' '+v).join(', ')}>
      {parts.map(([k,n],i)=><motion.i key={k} className={'bed-'+i}
        initial={false} animate={{width:100*n/(s.capacity||1)+'%'}} transition={{duration:reduced?0:.24}}/>)}
      {!compact && s.capacity>0 && s.capacity<=40 && <div className="bed-lines" style={{backgroundSize:100/s.capacity+'% 100%'}}/>}
    </div>
    {!compact && <ul>{parts.map(([k,n],i)=><li key={k}><i className={'bed-'+i}/>{k}<b>{n}</b></li>)}</ul>}
  </div>
}

export function Attention({s}:{s:Shelter}) {
  const {session,changeOperations,busy} = useCoordinator()
  const {stock,issue} = operationsAt(session,s.id)
  const {blankets,meals} = shortages(stock,inventory(session,s).confirmed)
  return <div className="attention">
    <div><b>{s.name}</b><small>{stock.Blankets} blankets · {stock['Meal portions']} meals · {stock['First-aid kits']} first-aid kits</small></div>
    <span className={blankets || meals?'waiting':'green'}>{blankets || meals ?
      shortageLabels({blankets,meals}) : 'Incoming needs covered'}</span>
    {issue && <b>{issue.kind} · {issue.status}</b>}
    {issue && issue.status!=='Resolved' && <button className="tool" disabled={!!busy}
      onClick={()=>changeOperations(s.id,{type:issue.status==='Open'?'acknowledge':'resolve'})}>
      {issue.status==='Open'?'Acknowledge':'Resolve issue'}</button>}
  </div>
}
