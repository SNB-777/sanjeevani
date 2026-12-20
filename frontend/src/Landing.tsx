import {useRef, useState} from 'react'
import {ArrowRight, ArrowUpRight, Building2, House, KeyRound, MapPinned, Moon, Play, RadioTower, X} from 'lucide-react'
import {href, portal} from './session'
import type {Sharing} from './shared'
import Night from './Night'

function Example(){
  const [optimal,set] = useState(false)
  const beds = optimal ? [[3,2],[4]] : [[4,0],[3,0]]
  return <section className="example-plan" aria-label="Nine bed example">
    <div>
      <span className="kicker">The nine-bed challenge</span>
      <h2>Same beds. Different outcomes.</h2>
      <div className="switch-plan">{['Nearest First','Optimize'].map((method,i)=>
        <button key={method} aria-pressed={optimal===!!i} onClick={()=>set(!!i)}>{method}</button>)}</div>
    </div>
    <div className="bed-rows">{beds.map((groups,i)=><div key={i}>
      <span><House/>Shelter {i?'B':'A'}</span>
      {groups.map(n=><div key={n} className={'unit u'+n} aria-label={n?n+' people together':'One free bed'}>
        {Array.from({length:n||1},(_,k)=><i key={k}/>)}
      </div>)}
    </div>)}</div>
    <div className="explain" aria-live="polite"><h2><b>{optimal?9:7} / 9</b> people sheltered</h2>
      <p>{optimal?'Three and two share A. Four stay together at B. Everyone fits.':'One bed is free at each shelter. The last two people can’t stay together.'}</p>
    </div>
  </section>
}

export default function Landing({link,launch,busy,error}:{link:Sharing;launch:(city:boolean)=>void;busy:boolean;error:string}){
  const modal=useRef<HTMLDialogElement>(null)
  const roles=[
    {name:'Citizen',detail:'Report a group',Icon:RadioTower,to:portal.Citizen},
    {name:'Coordinator',detail:'Plan placements',Icon:MapPinned,to:href('Overview')},
    {name:'Shelter Manager',detail:'Manage beds and arrivals',Icon:Building2,to:portal.Manager},
  ]
  return <div className="winter">
    <div className="winter-hero">
      <Night/>
      <div className="mast">
        <div className="signature"><House/>SANJEEVANI</div>
        <button onClick={()=>modal.current?.showModal()}><KeyRound/>Join simulation</button>
      </div>
      <div className="opening">
        <div className="kicker"><Moon/>Delhi · Cold wave simulation</div>
        <h1>Nine beds.<br/><em>One cold night.</em></h1>
        <p>Three groups need shelter. Can you find room for all nine people without splitting anyone up?</p>
        <div className="begin">
          <button disabled={busy} onClick={()=>launch(false)}><Play fill="currentColor"/>{busy?'Preparing…':'Start guided demo'}</button>
          <button disabled={busy} onClick={()=>launch(true)}>Explore city scale <ArrowUpRight/></button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="fiction">Fictional data · No live services</div>
    </div>
    <div className="entrances">
      {roles.map(({name,detail,Icon,to})=><a href={to} key={name}><Icon/><div><strong>{name}</strong><span>{detail}</span></div><ArrowRight/></a>)}
    </div>
    <Example/>
    <dialog ref={modal} aria-labelledby="join-title">
      <button aria-label="Close" onClick={()=>modal.current?.close()}><X/></button>
      <h2 id="join-title">Join a shared simulation</h2>
      <p>Use the private invitation for your role. Only enter fictional data.</p>
      <form method="post" autoComplete="off" onSubmit={e=>{
        e.preventDefault()
        void link.start(undefined,String(new FormData(e.currentTarget).get('invite')))
        e.currentTarget.reset()
      }}>
        <label>Invitation<input type="password" required name="invite" maxLength={68} autoComplete="off"/></label>
        <button className="tool filled" disabled={!!link.busy}>Join simulation</button>
      </form>
      {link.notice && <p role="alert">{link.notice}</p>}
    </dialog>
  </div>
}
