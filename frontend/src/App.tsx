import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Activity, Building2, ChevronDown, CircleAlert, ClipboardList, FlaskConical, LayoutDashboard, Map as MapIcon, PanelLeftClose, PanelLeftOpen, RotateCcw, X } from 'lucide-react'
import { motion } from 'motion/react'
import { cloud, request, snapshot } from './api'
import Landing from './Landing'
import {CITY,city} from './city'
import type { Scenario, Result } from './api'
import type { Report } from './reportState'
import { pages, href, pageFromHash, subscribePage } from './session'
import { Simulation, useSimulation } from './simulation'
import type { Preset } from './simulation'
import Citizen from './Citizen'
import Manager from './Manager'
import { portal } from './session'
import type { Role } from './session'
import Allocation from './Allocation'
import { Reports } from './Reports'
import Shelters from './Shelters'
import { Overview, History } from './Overview'

import {useSharing} from './shared'
import type {Sharing} from './shared'
import SharingBar from './SharingBar'

const DEMO_NAME = 'Duplicate reports'

function Brand() {
  return <div className="brand">
    <svg viewBox="0 0 36 36" width="35" height="35" aria-hidden="true" fill="none">
      <path d="M2 17 18 4l16 13M6 17v14l12-10 12 10V17" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round"/>
      <circle cx="18" cy="14" r="3.1" fill="var(--mint)"/>
    </svg>
    <strong>SANJEEVANI</strong>
  </div>
}


const icons = {Overview: LayoutDashboard, Allocation: MapIcon, Reports: ClipboardList, Shelters: Building2, Activity}
const readPage = () => pageFromHash(location.hash)

function RoleSwitcher({role,hindi=false}: {role:Role; hindi?:boolean}) {
  const routes = {'Coordinator':href('Overview'), 'Citizen':portal.Citizen, 'Shelter manager':portal.Manager}
  return <label className="role-switch" title="Demo roles only. No sign-in or access control.">
    <span>{hindi ? 'डेमो भूमिका' : 'Demo role'}</span>
    <select value={role} onChange={e=>{location.hash=routes[e.target.value as Role]}}>
      <option value="Citizen">{hindi ? 'नागरिक' : 'Citizen'}</option>
      <option value="Coordinator">{hindi ? 'समन्वयक' : 'Coordinator'}</option>
      <option value="Shelter manager">{hindi ? 'आश्रय प्रबंधक' : 'Shelter manager'}</option>
    </select>
  </label>
}

function Workspace({presets,name,restart,shared,initial,home}: {
  home:boolean
  initial?:Result
  shared?:Sharing;
  presets: Record<string,Preset>; name:string; restart:(name:string) => void
}) {
  const route = useSyncExternalStore(subscribePage, readPage)
  const roleScope = shared?.view?.role
  const page = roleScope === 'Citizen' ? 'Citizen' : roleScope === 'Shelter manager' ? 'Manager'
    : roleScope && (route==='Citizen' || route==='Manager') ? 'Overview' : route
  const simulation = useSimulation(presets[name], page, shared, initial)
  const {counts,busy,error,setError,role} = simulation
  const [hindi,setHindi] = useState(false)
  const citizen = page === 'Citizen'
  const hi = citizen && hindi
  const coordinator = role === 'Coordinator'
  const portalHeading = useRef<HTMLDivElement>(null)
  const [preference,setCompact] = useState<boolean>()
  const compact = preference ?? page === 'Allocation'
  const heading = useRef<HTMLHeadingElement>(null)
  const previous = useRef(page)
  useEffect(() => {
    document.title = home ? 'SANJEEVANI | Delhi winter shelter simulation' : page + ' · SANJEEVANI | Delhi simulation'
    if (previous.current !== page) {
      const target = coordinator ? heading : portalHeading
      target.current?.focus({preventScroll:true})
    }
    previous.current = page
  }, [page,coordinator,home])
  function reset(key:string) {
    if (window.confirm('Start “' + key + '” from its original data? This discards edits, report decisions, placements and activity in this simulation.')) {
      simulation.invalidate()
      restart(key)
    }
  }
  return <Simulation.Provider value={simulation}>
    {(!shared || !coordinator) && <div className={'portal '+(citizen?'public':'management')} hidden={coordinator} lang={hi?'hi':'en'}>
      <div className="portal-head" tabIndex={-1} ref={portalHeading}>
        <Brand/>
        <span>{hi ? 'दिल्ली · काल्पनिक अभ्यास' : 'Delhi simulation · Fictional data'}</span>
        {citizen && <button className="language" onClick={()=>setHindi(v=>!v)}>{hi?'English':'हिन्दी'}</button>}
        {!shared && <RoleSwitcher role={role} hindi={hi}/>}
      </div>
      {error && <div className="banner" role="alert">
        {citizen && hi ? 'विवरण और कनेक्शन जाँचें और फिर कोशिश करें।' : error}
        <button onClick={()=>setError('')} aria-label={hi?'बंद करें':'Dismiss'}><X/></button></div>}
      {(!shared || citizen) && <div hidden={!citizen} className="portal-body"><Citizen hindi={hindi}/></div>}
      {(!shared || !citizen) && <div hidden={page!=='Manager'} className="portal-body"><Manager/></div>}
    </div>}
    {(!shared || coordinator) && <div hidden={!coordinator} className={'shell ' + (compact ? 'compact ' : '') + 'on-' + page}>
      <div className="navigation">
        <Brand/>
        <nav aria-label="Coordinator">
          {pages.map(item => {
            const Icon = icons[item]
            return <a href={href(item)} key={item} aria-label={item} title={item}
              aria-current={item === page ? 'page' : undefined}>
              {item === page && <motion.i aria-hidden="true" className="active-mark" layoutId="current-page" transition={{duration:.18}}/>}
              <Icon/><span>{item}</span>
              {item === 'Reports' && counts.unresolved > 0 && <b>{counts.unresolved}</b>}
            </a>
          })}
        </nav>
        <button aria-label={compact ? 'Expand navigation' : 'Collapse navigation'}
          title={compact ? 'Expand navigation' : 'Collapse navigation'} onClick={() => setCompact(!compact)}>
          {compact ? <PanelLeftOpen/> : <><PanelLeftClose/>Collapse</>}
        </button>
      </div>
      <div className="stage">
        <header>
          <Brand/>
          <h1 ref={heading} tabIndex={-1}>{page}</h1>
          <div className="notice"><FlaskConical/>Delhi simulation · Fictional data</div>
          {!shared && <><RoleSwitcher role={role}/>
          <label className="picker"><span>Scenario</span>
            <select aria-label="Scenario" value={name} onChange={e=>reset(e.target.value)}>
              {[...new Set([...Object.keys(presets),CITY])].map(key=><option key={key}>{key}</option>)}
            </select><ChevronDown/>
          </label>
          <button className="reset" title="Reset scenario" aria-label="Reset scenario" onClick={()=>reset(name)}><RotateCcw/><span>Reset</span></button></>}
        </header>
        {busy && <div role="status" className="request-note">Working on {busy.startsWith('reports') ? 'reports' : 'the simulation'}…</div>}
        {error && <div className="banner error" role="alert"><CircleAlert/>{error}<button onClick={() => setError('')} aria-label="Dismiss error"><X/></button></div>}
        {!home && page === 'Overview' && <Overview/>}
        {/* Keep form trees alive, but mount a map only on the active page. */}
        <motion.div className="route" hidden={page !== 'Reports'} animate={{opacity:page === 'Reports' ? 1 : 0}} transition={{duration:.16}}><Reports/></motion.div>
        <div className="route" hidden={page !== 'Allocation'}><Allocation/></div>
        <div className="route" hidden={page !== 'Shelters'}><Shelters/></div>
        {page === 'Activity' && <History/>}
      </div>
    </div>}
  </Simulation.Provider>
}

export default function App() {
  const link = useSharing()
  const home = useSyncExternalStore(subscribePage,()=>!location.hash || location.hash==='#/') && !link.access
  const [initial,seed] = useState<Result>()
  const [preparing,prepare] = useState(false)
  const [warning,warn] = useState('')
  const [presets,setPresets] = useState<Record<string,Preset>>({})
  const [name,setName] = useState('')
  const [epoch,setEpoch] = useState(0)
  const [retry,setRetry] = useState(0)
  const [error,setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    Promise.all([request<Record<string,Scenario>>('presets', undefined, signal),
      request<{scenario:Scenario; reports:Report[]}>('reports/demo', undefined, signal)])
      .then(([items,demo]) => {
        if (controller.signal.aborted) return
        const base = Object.fromEntries(Object.entries(items).map(([key,data])=>[key,{data,reports:[]}]))
        setPresets({...base,[DEMO_NAME]:{data:demo.scenario,reports:demo.reports}})
        setName(Object.keys(items)[0])
      }).catch(e=>{ if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Please retry.') })
    return () => controller.abort()
  },[retry])
  async function start(key:string,guide=false,enter=false) {
    if (preparing) return
    prepare(true)
    warn('')
    try {
      const data=key===CITY && !presets[key] ? await request<Scenario>('scenario',{scenario:city()}) : presets[key].data
      const result=guide ? await request<Result>('greedy',{scenario:snapshot(data)}) : undefined
      if (enter && location.hash && location.hash!=='#/') return
      seed(result)
      if (key===CITY) setPresets(prev=>({...prev,[key]:{data,reports:[]}}))
      setName(key)
      setEpoch(v=>v+1)
      if (enter) location.hash=href('Allocation')
    } catch(e) {
      const message=e instanceof Error ? e.message : 'Cannot load simulation. Please retry.'
      if (enter) warn(message)
      else link.warn(message)
    } finally {prepare(false)}
  }
  if (!name) return <div className="startup" role="status">
    <Brand/>Delhi simulation · Fictional data
    {error ? <><p>Cannot load scenarios. {error}</p>
      <button className="tool" onClick={()=>{setError('');setRetry(v=>v+1)}}>Retry</button></> : <p>{cloud ? 'Loading cloud scenarios…' : 'Loading scenarios…'}</p>}
  </div>
  return <>
  {home && <Landing link={link} busy={preparing} error={warning}
    launch={large=>void start(large ? CITY : Object.keys(presets)[0], !large, true)}/>}
  <div className="local-app" hidden={home}>
    <SharingBar link={link} name={name}/>
    {link.access && !link.view ? <p>Delhi simulation · Waiting for authorized access.</p> :
    <Workspace home={home} initial={initial} shared={link.access ? link : undefined} key={epoch} presets={presets} name={name} restart={key=>void start(key)}/>}
  </div></>
}
