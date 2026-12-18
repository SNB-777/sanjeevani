import type { Scenario, Result } from './api'

export type Report = {
  id: string; synthetic: true; timestamp: string; lat: number; lon: number
  size: number; description: string; landmark: string; needs_access: boolean | null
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
