import { ArrowRight, Building2, ClipboardList, History as Clock, Map as MapIcon, ChevronRight } from 'lucide-react'
import Night from './Night'
import { motion } from 'motion/react'
import { href, shelterAlerts } from './session'
import { useCoordinator } from './simulation'

const icons = {Reports: ClipboardList, Allocation: MapIcon, Shelters: Building2}

function Timeline({limit}: {limit?:number}) {
  const {events} = useCoordinator()
  return events.length ? <ol className="timeline">
    {events.slice(0,limit).map(event=>{
      const Icon = icons[event.page]
      return <li key={event.id}>
        <Icon/><div><a href={href(event.page)}><strong>{event.title}</strong></a><small>{event.role} · {event.detail}</small></div>
        <time dateTime={event.at} title={new Date(event.at).toLocaleString()}>
          {new Date(event.at).toLocaleTimeString('en-GB')}</time>
      </li>
    })}
  </ol> : <div className="quiet"><Clock/><p><b>No activity yet</b><br/>Review a report or run a plan to begin the timeline.</p></div>
}

export function History() {
  const {shared}=useCoordinator()
  return <div className="page">
    <div className="content log">
      <h2>Simulation history</h2>
      <p className="sub">Most recent first · Local time. {shared ? 'The latest 50 actions stay with this simulation until expiry.' : 'Standalone activity clears on reset, scenario change or refresh.'}</p>
      <div className="surface"><Timeline/></div>
    </div>
  </div>
}

export function Overview() {
  const {counts:c,data,session,result,reports} = useCoordinator()
  const short = c.people - c.usable
  const pending = reports.filter(r=>!r.incident).map(r=>r.id)
  const alerts = shelterAlerts(session)
  const next = pending.length ? 'Reports' : alerts.length || !c.usable ? 'Shelters' : !c.people ? 'Reports' : 'Allocation'
  const review = !!result?.coverage_status && c.awaiting > 0
  return <div className="page">
    <motion.div className="content" initial={{opacity:0}} animate={{opacity:1}} transition={{duration:.18}}>
      <section className="brief">
        <Night/>
        <div className="eyebrow">Delhi · Winter shelter coordination</div>
        <h2>{!c.people ? 'No verified groups yet' : c.awaiting ? c.awaiting + (c.awaiting === 1 ? ' person needs' : ' people need') + ' placement'
          : c.proposed ? 'Plan ready for review' : c.confirmed ? 'All placements confirmed' : 'All groups on site'}</h2>
        <p>{c.people} verified across {data.groups.length} {data.groups.length===1?'group':'groups'} · {c.unresolved} {c.unresolved===1?'report':'reports'} awaiting review</p>
        <a href={href(next)} className="tool filled jump">{next === 'Reports' ? pending.length ? 'Review reports' : 'Open reports' :
          next === 'Shelters' ? 'Review shelters' : c.proposed ? 'Review plan' : 'Open allocation'}<ArrowRight/></a>
      </section>
      <div className="numbers">
        {Object.entries({'Awaiting':c.awaiting,'Proposed':c.proposed,'Incoming':c.confirmed,'On site':c.people-c.awaiting-c.proposed-c.confirmed,'Free beds':c.free}).map(([k,v])=>
          <div key={k}><span>{k}</span><strong>{v}</strong></div>)}
      </div>
      <div className="columns">
        <section>
          <h2>Next steps</h2>
          {alerts.length>0 && <a className="task" href={href('Shelters')}><Building2/><div><b className="waiting">Shelters needing attention · {alerts.length}</b>
            {alerts.slice(0,2).map(v=><small key={v.id}>{v.text}</small>)}
            {alerts.length>2 && <small>View {alerts.length-2} more</small>}</div><ChevronRight/></a>}
          <a className="task" href={href('Reports')}><ClipboardList/><div><b>{pending.length ? 'Review ' + pending.length + (pending.length===1?' report':' reports') : 'Reports up to date'}</b>
            <small>{pending.length ? pending.join(', ') + ' · Excluded from demand until verified' : 'Add a fictional observation'}</small></div><ChevronRight/></a>
          <a className="task" href={href('Allocation')}><MapIcon/><div><b>{c.phase}</b>
            <small>{review ? 'Review unassigned groups and test one extra bed.' :
              c.proposed ? 'Inspect proposed placements before confirming.' : !c.people ? 'Add groups or verify reports.' :
              c.awaiting ? 'Compare Nearest First with optimization.' : data.confirmed.length+' incoming groups · '+data.arrived.length+' on site.'}</small></div><ChevronRight/></a>
          <a className="task" href={href('Shelters')}><Building2/><div><b className={short>0 ? 'red' : ''}>
            {short>0 ? 'Short by ' + short + (short===1?' bed':' beds') : 'Shelter capacity'}</b>
            <small>{data.shelters.filter(s=>s.open).length} of {data.shelters.length} open · {c.usable} usable beds · {data.confirmed.length} incoming groups</small></div><ChevronRight/></a>
        </section>
        <section>
          <div className="spread"><h2>Recent activity</h2><a className="jump" href={href('Activity')}>View all <ArrowRight/></a></div>
          <Timeline limit={3}/>
        </section>
      </div>
    </motion.div>
  </div>
}
