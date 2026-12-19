export type Point = { id: string; synthetic: true; lat: number; lon: number }
export type Group = Point & { label: string; size: number; needs_access: boolean }
export type Shelter = Point & {
  name: string; capacity: number; occupied: number; reserved: number; buffer: number
  open: boolean; accessible: boolean
}
export type Scenario = {
  confirmed: [string, string][]
  arrived: [string, string][]
  departed: string[]
  locked: Plan
  groups: Group[]
  shelters: Shelter[]
  distances: Record<string, Record<string, number>>
}
export type Plan = {
  assignments: [string, string | null][]
  accommodated: number
  unassigned: number
  person_metres: number
  source: string
}
export type Result = {
  plan: Plan
  baseline?: Plan
  coverage_status?: string
  distance_status?: string
}
export type Comparison = {
  alternative: Result
  people_delta: number
  distance_delta: number
  explanation: string
}

export const fmt = (n: number) => n.toLocaleString('en-IN')
export const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n)
export const destination = (plan: Plan | undefined, id: string) =>
  plan?.assignments.find(([group]) => group === id)?.[1]
export const available = (s: Shelter) =>
  s.open ? Math.max(0, s.capacity - s.occupied - s.reserved - s.buffer) : 0
export function remaining(data: Scenario, plan: Plan | undefined, s: Shelter) {
  return available(s) - data.groups.reduce((n, g) =>
    n + (destination(plan ?? data.locked, g.id) === s.id ? g.size : 0), 0)
}

export async function request<T>(endpoint: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/' + endpoint, {
    signal: signal ?? AbortSignal.timeout(8000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Local API unavailable. Check the Python server and retry.')
  }
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Request failed. Please retry.')
  return data
}

export type Snapshot = Pick<Scenario, 'groups' | 'shelters' | 'confirmed' | 'arrived' | 'departed'>
export function snapshot({groups, shelters, confirmed, arrived, departed}: Scenario): Snapshot {
  return { groups, shelters, confirmed, arrived, departed }
}

export type Marginal = {
  baseline: Result; message: string; leaders: string[]; proven: boolean
  options: (Result & { id: string; name: string; gain: number; added: number; distance_delta: number })[]
}
export type Recovery = {
  scenario: Scenario; result: Result
  report: {
    before: Plan; shelter: string; lost: number; affected: string[]; people: number
    preserved: [string, string][]; reassigned: [string, string][]
  }
}
