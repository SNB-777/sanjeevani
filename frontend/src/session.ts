import type { Scenario, Result, Shelter, Snapshot } from './api'
import type { Report } from './reportState'

export const pages = ['Overview', 'Reports', 'Allocation', 'Shelters', 'Activity'] as const
export type Page = typeof pages[number]
export type Destination = Page | 'Citizen' | 'Manager'
export type Role = 'Coordinator' | 'Citizen' | 'Shelter manager'
export const portal = {Citizen:'#/citizen/report', Manager:'#/manager/shelter'}
export const roleOf = (page:Destination):Role => page === 'Citizen' ? 'Citizen' : page === 'Manager' ? 'Shelter manager' : 'Coordinator'
export const href = (page: Page) => '#/coordinator/' + page.toLowerCase()
export const pageFromHash = (hash: string): Destination =>
  hash === portal.Citizen ? 'Citizen' : hash === portal.Manager ? 'Manager' : pages.find(p => href(p) === hash) ?? 'Overview'

export function subscribePage(update: () => void) {
  window.addEventListener('hashchange', update)
  return () => window.removeEventListener('hashchange', update)
}

export type Activity = {
  id: string
  simulationId: string
  at: string
  role: Role
  page: 'Reports' | 'Allocation' | 'Shelters'
  title: string
  detail: string
}
export type Action = Pick<Activity, 'page' | 'title' | 'detail'> & {role?: Role}

export function startSession(data: Scenario, reports: Report[]) {
  return {data, reports, operations:new Map<string,Operations>(), result: undefined as Result | undefined, dirty: false,
    simulationId: crypto.randomUUID() as string, events: [] as Activity[]}
}
export type Session = ReturnType<typeof startSession>
type Update = Partial<Pick<Session,'data'|'reports'|'result'|'dirty'|'operations'>>

export function complete(session: Session, changes: Update, action?: Action) {
  const next = {...session, ...changes}
  if (!action) return next
  // Generate metadata once, outside React's render and updater callbacks.
  const event: Activity = {...action, role:action.role ?? 'Coordinator', simulationId: session.simulationId,
    id: crypto.randomUUID(), at: new Date().toISOString()}
  return {...next, events: [event, ...session.events]}
}

// A reset or newer request invalidates prior completions. Consumption is one-shot.
export function requestGate() {
  let generation = 0
  return {
    invalidate() { generation++ },
    begin() {
      const ticket = ++generation
      return () => {
        if (ticket !== generation) return false
        generation++
        return true
      }
    },
  }
}

export function unchanged(data: Scenario, next: Snapshot) {
  const same = <T extends object>(a:T[], b:T[]) => a.length === b.length &&
    a.every((row,i) => (Object.keys(row) as (keyof T)[]).every(k => row[k] === b[i][k]))
  return same(data.groups,next.groups) && same(data.shelters,next.shelters) && same(data.confirmed,next.confirmed) &&
    same(data.arrived ?? [],next.arrived ?? []) && JSON.stringify(data.departed) === JSON.stringify(next.departed)
}

export function inventory({data,result}: Session, shelter: Shelter) {
  const assigned = new Map(result?.plan.assignments)
  const fixed = new Map(data.confirmed)
  const onsite = new Map(data.arrived)
  let arrived = 0, proposed = 0, confirmed = 0
  for (const g of data.groups) {
    if (onsite.has(g.id)) {
      if (onsite.get(g.id) === shelter.id) arrived += g.size
    } else if (fixed.get(g.id) === shelter.id) confirmed += g.size
    else if (!fixed.has(g.id) && assigned.get(g.id) === shelter.id) proposed += g.size
  }
  const usable = shelter.open ? Math.max(0, shelter.capacity - shelter.occupied - shelter.reserved - shelter.buffer) : 0
  const available = usable - confirmed - arrived
  return {proposed, confirmed, arrived, usable, available, free: available - proposed}
}

export function totals(session: Session) {
  const {data, reports, result, dirty} = session
  const people = data.groups.reduce((sum,g) => sum + g.size, 0)
  const beds = data.shelters.map(s => inventory(session, s))
  const sum = (k: keyof typeof beds[number]) => beds.reduce((n,b) => n + b[k], 0)
  const confirmed = sum('confirmed'), proposed = sum('proposed')
  const arrived = sum('arrived')
  const awaiting = people - confirmed - arrived - proposed
  const phase = dirty && awaiting ? 'Recalculation required' : proposed ? 'Proposed plan'
    : arrived === people && people ? 'All groups on site' : (confirmed || arrived) && !awaiting ? 'Placements confirmed' : result && people ? 'Review required'
    : people ? 'Awaiting allocation' : 'No verified groups'
  return {people, confirmed, proposed, awaiting, phase, usable: sum('usable'), free: sum('free'),
    unresolved: reports.filter(r=> !r.incident).length}
}

export const supplies = ['Blankets','Meal portions','First-aid kits'] as const
export type Stock = Record<typeof supplies[number],number>
export const issues = ['Heating unavailable','Water interruption','Entrance obstructed','Supply delivery delayed'] as const
type Issue = {kind:typeof issues[number]; status:'Open'|'Acknowledged'|'Resolved'}
type Operations = {stock:Stock; issue?:Issue}
export type Change = {type:'stock'; stock:Stock} | {type:'raise'; kind:Issue['kind']} | {type:'acknowledge'|'resolve'}

export function operationsAt(session:Session, id:string): Operations {
  const seed = id.charCodeAt(0)
  return session.operations.get(id) ?? {stock:{
    Blankets: 2 + seed % 3, 'Meal portions': 3 + seed % 2, 'First-aid kits': 1 + seed % 2,
  }}
}

export function shortages(stock:Stock, incoming:number) {
  return {blankets:Math.max(0,incoming-stock.Blankets), meals:Math.max(0,incoming-stock['Meal portions'])}
}

export function updateOperations(session:Session, id:string, change:Change, role:Role) {
  const shelter = session.data.shelters.find(s=>s.id === id)
  if (!shelter) throw Error('Unknown shelter')
  const {stock,issue} = operationsAt(session,id)
  let next:Operations, title:string, detail:string
  if (change.type === 'stock') {
    if (role !== 'Shelter manager' || !supplies.every(k=>Number.isInteger(change.stock[k]) && change.stock[k]>=0 && change.stock[k]<=10000))
      throw Error('Enter whole quantities from 0 to 10,000.')
    const changes = supplies.filter(k=>stock[k] !== change.stock[k])
    if (!changes.length) return session
    title = 'Supply inventory updated'
    detail = changes.map(k=>k+' '+stock[k]+' → '+change.stock[k]).join(' · ')
    next = {stock:{...change.stock},issue}
  } else if (change.type === 'raise') {
    if (role !== 'Shelter manager' || !issues.includes(change.kind) || (issue && issue.status !== 'Resolved'))
      throw Error('Check the active issue first.')
    title = 'Operational issue raised'
    detail = change.kind
    next = {stock,issue:{kind:change.kind,status:'Open'}}
  } else {
    const acknowledge = change.type === 'acknowledge'
    if (role !== 'Coordinator' || !issue || issue.status !== (acknowledge ? 'Open' : 'Acknowledged'))
      throw Error('Review the current issue status.')
    title = acknowledge ? 'Issue acknowledged' : 'Issue resolved'
    detail = issue.kind
    next = {stock,issue:{kind:issue.kind,status:acknowledge ? 'Acknowledged' : 'Resolved'}}
  }
  return complete(session, {operations:new Map(session.operations).set(id,next)},
    {role,page:'Shelters',title,detail:shelter.name+' · '+detail})
}

export function shortageLabels({blankets,meals}:ReturnType<typeof shortages>) {
  return [blankets && blankets + (blankets===1?' blanket':' blankets') + ' short',
    meals && meals + (meals===1?' meal':' meals') + ' short'].filter(Boolean).join(' · ')
}

export function shelterAlerts(session:Session) {
  return session.data.shelters.flatMap(s=>{
    const {stock,issue} = operationsAt(session,s.id)
    const shortage = shortageLabels(shortages(stock,inventory(session,s).confirmed))
    const active = issue && issue.status!=='Resolved' ? issue.kind : ''
    const detail = [active,shortage].filter(Boolean).join(' · ')
    return detail ? [{id:s.id,text:s.name+' · '+detail,priority:active?1:0}] : []
  }).sort((a,b)=>b.priority-a.priority)
}
