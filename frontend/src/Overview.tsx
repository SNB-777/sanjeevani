import { ArrowRight, Building2, ClipboardList, History as Clock, Map as MapIcon, ChevronRight } from 'lucide-react'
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
  </ol> : <div className="quiet"><Clock/><p><b>No activity yet</b><br/>Completed actions will appear here.</p></div>
}

export function History() {
  return <div className="page">
    <div className="content log">
      <h2>Simulation history</h2>
      <p className="sub">Most recent first · Local time. This temporary history clears on reset, scenario change or refresh.</p>
      <div className="surface"><Timeline/></div>
    </div>
  </div>
}

// Original Delhi skyline illustration. No operational data is encoded here.
function Skyline() {
  return <svg className="skyline" viewBox="0 0 512 206" fill="none" aria-hidden="true">
    <circle cx="332" cy="104" r="81" fill="#ffd6a2"/>
    <path d="M0 185h36v-29h28v11h12v-27h23v12h22v13h43v-32h19v15h31v-27h20v31h33v-14h12v14h36v-20h41v-19h22v24h17v-10h16v-11h24v28h14v-37h26v27h37v72H0Z" fill="#baded3"/>
    <path d="M95 179h24v-33h10c0-14 9-20 16-24v-10 10c8 4 16 10 16 24h10v33h108m105-9h28v-30l12-12 12 12v30h76" fill="#92c7bb" stroke="#92c7bb" strokeWidth="3"/>
    <g fill="#80b9ac" stroke="#236561" strokeWidth="2" strokeLinejoin="round">
      <path d="M234 186v-18h5V77l-6-7h9V58h5V47h60l16 9v13h5l-5 9v90h5v18h-37v-56c0-26-34-26-34 0v56Z"/>
      <path fill="#fff1d8" fillRule="evenodd" d="M225 186v-14h5V79l-7-9h8V57h6V47h69v10h5v13h8l-7 9v93h5v14h-31v-55a15 19 0 0 0-30 0v55Z"/>
      <path d="M223 70h96m-89 9h82m-80-21h79m-81 114h26m30 0h26m-82-70h82m-67 70v-39a26 29 0 0 1 52 0v39" fill="none"/>
      <path d="M238 85h12v11h-12zm54 0h12v11h-12zM262 63h18"/>
    </g>
    {[72,106,184,211,333,368,459,498].map((x,i)=><g key={x} transform={'translate('+x+' 190) scale('+(i%3===1?1.2:.8)+')'}>
      <ellipse cy="-28" rx="19" ry="26" fill={i%2 ? '#43897d' : '#649f92'}/>
      <path d="M0 0v-37m0 21 9-10m-9 0-7-7" stroke="#205e5c" strokeWidth="2"/>
    </g>)}
    <path d="M25 191h487M121 199h222M150 63q5-3 10 3 4-9 10-9m204-8q6-3 11 3 6-10 12-8m-284 33q4-2 8 3 4-6 9-6" stroke="#236561" strokeWidth="2" strokeLinecap="round"/>
  </svg>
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
        <Skyline/>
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
