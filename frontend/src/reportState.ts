import { cloud, type Scenario, type Result } from './api.ts'

export type Report = {
  id: string; synthetic: true; timestamp: string; lat: number; lon: number
  size: number; description: string; landmark: string; needs_access: boolean | null
  details?: Record<string, string | number | boolean> | null
  status: 'pending' | 'verified' | 'linked' | 'deferred'; incident: string | null
}

export type Analysis = {
  method: string; threshold: number | null
  matches: {
    id: string; score: number | null; flag: boolean
    evidence: {
      metres: number; minutes: number; count_gap: number; text: number | null
      landmark: number; landmark_missing: number; text_missing: number
      access_conflict: number; access_unknown: number
    }
  }[]
}
export type ReviewResponse = {
  reports: Report[]; scenario: Scenario; changed: boolean; analysis?: Analysis; id?: string
}

export function reviewedState(previous: Scenario, plan: Result | undefined, response: ReviewResponse) {
  // A change to verified demand expires the displayed plan, including its baseline.
  return { data: response.changed ? response.scenario : previous,
    result: response.changed ? undefined : plan, reports: response.reports }
}

export type Draft = {
  size: number | null; minimum: number | null; maximum: number | null
  children: number | null; elderly: number | null
  wheelchair: boolean | null; step_free: boolean | null; blankets: boolean | null
  landmark: string | null; other_needs: string | null
  count_quote: string | null; access_quote: string | null
  missing: string[]; contradictions: string[]; uncertainties: string[]; questions: string[]
}

export function pendingReport(fields: FormData) {
  if (!fields.has('confirmed')) return null
  const get = (name: string) => String(fields.get(name) ?? '')
  const details: Record<string, number | string | boolean> = {}
  for (const k of ['children', 'elderly']) if (get(k)) details[k] = +get(k)
  for (const k of ['wheelchair', 'blankets']) if (get(k)) details[k] = get(k) === 'yes'
  if (get('other_needs')) details.other_needs = get('other_needs')
  return { id: get('id'), synthetic: true, timestamp: '2026-12-18T' + get('time'),
    size: +get('size'), lat: +get('lat'), lon: +get('lon'), description: get('description'),
    landmark: get('landmark'), needs_access: get('access') ? get('access') === 'yes' : null,
    details }
}

export async function extractDraft(text: string, synthetic: boolean): Promise<Draft> {
  if (cloud) throw Error('disabled')
  if (!synthetic || !text.trim()) throw Error()
  const response = await fetch('/api/reports/extract', {method: 'POST',
    headers: {'Content-Type':'application/json'}, signal: AbortSignal.timeout(20000),
    body: JSON.stringify({text, synthetic})})
  const data = await response.json()
  if (!response.ok || !data.available || !data.draft) throw Error(data.error)
  return data.draft
}

export function reportReference(reports:Report[]) {
  let id:string
  do { id = 'R-' + crypto.randomUUID().slice(0,8).toUpperCase() }
  while (reports.some(r=>r.id===id))
  return id
}

export function simulationTime(count:number) {
  return '20:' + String(15+count).padStart(2,'0')
}

export function canSubmit(reports:Report[], id:string) {
  return reports.length < 15 && !reports.some(r=>r.id === id)
}
