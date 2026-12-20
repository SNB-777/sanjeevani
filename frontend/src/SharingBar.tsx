import {House, KeyRound} from 'lucide-react'
import {CITY} from './city'
import {cloud} from './api'
import {useState} from 'react'
import type {Sharing} from './shared'

export default function SharingBar({link,name}:{link:Sharing;name:string}) {
  const {access,status,notice,view,busy} = link
  const [scope,choose] = useState('Citizen')
  return <div className="sharing">
    {!access && <a href="#/" aria-label="Simulation home"><House/>Home</a>}
    <span role="status">{access ? (view?.role ?? 'Shared simulation')+' · '+status+(view ? ' · v'+view.revision : '') : 'Standalone simulation'}</span>
    {access ? <>
      {access.invites && <details><summary>Invitations</summary>
        <div>Private demo access · expires 24 hours after creation
          <select aria-label="Invitation scope" value={scope} onChange={e=>choose(e.target.value)}>
            {Object.keys(access.invites).map(k=><option key={k}>{k}</option>)}
          </select>
          <button disabled={!!busy} onClick={async()=>{
            try { await navigator.clipboard.writeText(access.invites![scope]); link.warn('Copied '+scope+' invitation. Share privately.') }
            catch { link.warn('Clipboard unavailable. Use localhost and allow copying.') }
          }}>Copy invitation</button>
        </div></details>}
      <button disabled={!!busy} onClick={()=>{if(confirm('Leave and forget access on this tab? Save needed invitations first.')) link.leave()}}>Leave</button>
    </> : <details><summary><KeyRound/>{cloud || name===CITY ? 'Join simulation' : 'Share simulation'}</summary>
      <div>{cloud || name===CITY ? 'Enter the private invitation provided by the simulation owner.' : <>Starts from the selected preset. Save your coordinator invitation before leaving.
        <button disabled={!!busy} onClick={()=>link.start(name)}>Create shared session</button></>}
        <form method="post" autoComplete="off" onSubmit={e=>{e.preventDefault();void link.start(undefined,String(new FormData(e.currentTarget).get('invite'))); e.currentTarget.reset()}}>
          <input name="invite" maxLength={68} type="password" autoComplete="off" placeholder="Private invitation" required/>
          <button disabled={!!busy}>Join</button>
        </form>
      </div>
    </details>}
    {notice && <button role="alert" onClick={()=>link.warn('')}>{notice} ×</button>}
  </div>
}
