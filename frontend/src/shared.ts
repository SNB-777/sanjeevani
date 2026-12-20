import {useEffect, useRef, useState} from 'react'
import {validApiOrigin} from './apiOrigin.ts'
import {cloud} from './api.ts'
import type {Recovery} from './api.ts'
import type {Role, Session} from './session'

type Access = {token:string; invites?:Record<string,string>}
export type View = Partial<Omit<Session,'operations'>> & {
  role:Role; revision:number; expiresAt:number; recovery?:Recovery['report']
  operations?:Record<string,Session['operations'] extends Map<string,infer T> ? T : never>
}
type ResponseData = View & {unchanged?:boolean; invites?:Record<string,string>}
const origin = (import.meta.env?.VITE_API_BASE_URL ?? '').replace(/\/$/,'')
const storage = cloud ? 'sanjeevani.shared.v1:'+origin : 'sanjeevani.local.session.v1'
const expired = 'Session expired or invitation invalid. Leave to start again.'
const offline = 'Disconnected. Reconnecting…'
const conflict = 'Session changed. Review the latest values and your draft before retrying.'

export async function exchange(path:string, body:object, token?:string) {
  if (cloud && (!origin || !validApiOrigin(origin) || !['/read','/command'].includes(path))) throw Error('Unavailable')
  const response = await fetch(origin+'/api/sessions'+path, {method:'POST', credentials:'omit', redirect:'error',
    signal:AbortSignal.timeout(10000), cache:'no-store', headers:{'Content-Type':'application/json',
      ...(token ? {Authorization:'Bearer '+token} : {})}, body:JSON.stringify(body)})
  if (!response.ok) throw new Error(String(response.status))
  return await response.json() as ResponseData
}

export function hydrate(view:View):Session {
  return {simulationId:'shared', reports:view.reports ?? [], events:view.events ?? [],
    result:view.result ?? undefined, dirty:false, operations:new Map(Object.entries(view.operations ?? {})),
    data:view.data ?? {groups:[], shelters:[], confirmed:[], arrived:[], departed:[], distances:{},
      locked:{assignments:[],accommodated:0,unassigned:0,person_metres:0,source:'Confirmed'}}}
}

export function useSharing() {
  const [access] = useState<Access|undefined>(()=> {
    try { return JSON.parse(sessionStorage.getItem(storage) ?? 'null') }
    catch { return undefined }
  })
  const [view,show] = useState<View>()
  const [status,update] = useState('Connecting…')
  const [notice,warn] = useState('')
  const [busy,working] = useState('')
  const pending = useRef(false)
  const revision = useRef<number>(undefined)
  const retry = useRef<{signature:string; body:object}>(undefined)
  const stopped = useRef(false)

  async function start(preset?:string, invitation?:string) {
    if (pending.current) return
    pending.current = true
    working('join')
    try {
      const invites = preset ? (await exchange('', {preset})).invites : undefined
      const token = invites?.Coordinator ?? invitation?.trim()
      if (!token) throw Error()
      await exchange('/read',{},token)
      sessionStorage.setItem(storage,JSON.stringify({token,invites}))
      location.reload()
    } catch {
      warn('Could not start. Check the invitation and connection.')
    } finally {
      pending.current = false
      working('')
    }
  }

  useEffect(()=>{
    if (!access) return
    let disposed = false, timer = 0, failures = 0, polling = false
    async function poll() {
      clearTimeout(timer)
      if (polling || document.hidden || stopped.current || disposed) return
      if (pending.current) {
        timer = window.setTimeout(poll,500)
        return
      }
      polling = pending.current = true
      try {
        const data = await exchange('/read',{revision:revision.current},access!.token)
        if (disposed) return
        if (!data.unchanged && data.revision > (revision.current ?? -1)) {
          show(data)
          revision.current = data.revision
        }
        failures = 0
        update('Synced')
      } catch (e) {
        if (disposed) return
        stopped.current = e instanceof Error && ['403','410'].includes(e.message)
        update(stopped.current ? expired : offline)
        failures++
      } finally {
        polling = pending.current = false
        if (!disposed && !stopped.current && !document.hidden)
          timer = window.setTimeout(poll,Math.min(60000,(5500+Math.random()*2500)*2**failures))
      }
    }
    void poll()
    document.addEventListener('visibilitychange',poll)
    window.addEventListener('focus',poll)
    return ()=>{
      disposed = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',poll)
      window.removeEventListener('focus',poll)
    }
  },[access])

  async function command<T>(op:string,args:object,done?:(value:T)=>void) {
    if (!access || !view || stopped.current) return
    if (pending.current || revision.current !== view.revision || status !== 'Synced') {
      warn('Wait for synchronization, then check your draft and retry.')
      return
    }
    pending.current = true
    working(op)
    warn('')
    const signature = JSON.stringify({op,args})
    if (retry.current && retry.current.signature !== signature) {
      warn('Previous outcome unknown. Retry the same action or reload and inspect activity first.')
      pending.current = false
      working('')
      return
    }
    const body = retry.current?.body ?? {op,args,revision:view.revision,key:crypto.randomUUID()}
    try {
      const result = await exchange('/command',body,access.token)
      retry.current = undefined
      done?.(result as T)
    } catch(e) {
      const code = e instanceof Error ? e.message : ''
      if (code === '410') {
        stopped.current = true
        update(expired)
        return
      }
      if (['400','403','409','413'].includes(code)) {
        retry.current = undefined
        warn(code==='409' ? conflict : 'Action rejected. Check permissions, limits and placements.')
      } else {
        retry.current = {signature,body}
        warn('Outcome unknown. Retry the same action after synchronization.')
      }
    } finally {
      try {
        if (!stopped.current) {
          const fresh = await exchange('/read',{revision:revision.current},access.token)
          if (!fresh.unchanged && fresh.revision > (revision.current ?? -1)) {
            revision.current = fresh.revision
            show(fresh)
          }
          update('Synced')
        }
      } catch { update(offline) }
      pending.current = false
      working('')
    }
  }
  return {access,view,status,notice,warn,busy,start,command,
    leave(){sessionStorage.removeItem(storage); location.reload()}}
}
export type Sharing = ReturnType<typeof useSharing>
