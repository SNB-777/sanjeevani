import type { Scenario, Result, Shelter, Snapshot } from './api'
import type { Report } from './reportState'

export const pages = ['Overview', 'Reports', 'Allocation', 'Shelters', 'Activity'] as const
export type Page = typeof pages[number]
export const href = (page: Page) => '#/coordinator/' + page.toLowerCase()
export const pageFromHash = (hash: string): Page => pages.find(p => href(p) === hash) ?? 'Overview'

export function subscribePage(update: () => void) {
  window.addEventListener('hashchange', update)
  return () => window.removeEventListener('hashchange', update)
}

export type Activity = {
  id: string
  simulationId: string
  at: string
  page: 'Reports' | 'Allocation' | 'Shelters'
  title: string
  detail: string
}
export type Action = Pick<Activity, 'page' | 'title' | 'detail'>

export function startSession(data: Scenario, reports: Report[]) {
  return {data, reports, result: undefined as Result | undefined, dirty: false,
    simulationId: crypto.randomUUID(), events: [] as Activity[]}
}
export type Session = ReturnType<typeof startSession>
type Update = Partial<Pick<Session,'data'|'reports'|'result'|'dirty'>>

export function complete(session: Session, changes: Update, action?: Action) {
  const next = {...session, ...changes}
  if (!action) return next
  // Generate metadata once, outside React's render and updater callbacks.
  const event: Activity = {...action, simulationId: session.simulationId,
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
  return same(data.groups,next.groups) && same(data.shelters,next.shelters) && same(data.confirmed,next.confirmed)
}

export function inventory({data,result}: Session, shelter: Shelter) {
  const assigned = new Map(result?.plan.assignments)
  const fixed = new Map(data.confirmed)
  let proposed = 0, confirmed = 0
  for (const g of data.groups) {
    if (fixed.get(g.id) === shelter.id) confirmed += g.size
    else if (!fixed.has(g.id) && assigned.get(g.id) === shelter.id) proposed += g.size
  }
  const usable = shelter.open ? Math.max(0, shelter.capacity - shelter.occupied - shelter.reserved - shelter.buffer) : 0
  return {proposed, confirmed, usable, free: usable - confirmed - proposed}
}

export function totals(session: Session) {
  const {data, reports, result, dirty} = session
  const people = data.groups.reduce((sum,g) => sum + g.size, 0)
  const beds = data.shelters.map(s => inventory(session, s))
  const sum = (k: keyof typeof beds[number]) => beds.reduce((n,b) => n + b[k], 0)
  const confirmed = sum('confirmed'), proposed = sum('proposed')
  const awaiting = people - confirmed - proposed
  const phase = dirty && people ? 'Recalculation required' : proposed ? 'Proposed plan'
    : confirmed && !awaiting ? 'Placements confirmed' : result && people ? 'Review required'
    : people ? 'Awaiting allocation' : 'No verified groups'
  return {people, confirmed, proposed, awaiting, phase, usable: sum('usable'), free: sum('free'),
    unresolved: reports.filter(r=> !r.incident).length}
}
