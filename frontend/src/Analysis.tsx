import { fmt, signed } from './api'
import type { Marginal, Recovery, Result } from './api'

export function Proof({ result }: { result: Result }) {
  return <span className="proof">Coverage {result.coverage_status} · Distance {result.distance_status}</span>
}

export function BedAnalysis({ analysis, apply, dismiss, busy }: {
  analysis: Marginal; apply: (id: string) => void; dismiss: () => void; busy: boolean
}) {
  const base = analysis.baseline.plan
  return <aside className="panel drawer">
    <button className="tool float-right" onClick={dismiss}>Back</button>
    <h2>One more bed</h2>
    <p className="hint">Optimized baseline · {base.accommodated} placed · {base.unassigned} awaiting · {fmt(base.person_metres)} person-m</p>
    <Proof result={analysis.baseline}/>
    <p className={analysis.proven ? 'analysis' : 'alert'}>{analysis.message}</p>
    {analysis.options.map(row => <div key={row.id} className="trial">
      <b>{row.name} · +{row.added} bed</b>
      <p>{signed(row.gain)} people · {row.plan.unassigned} awaiting</p>
      <p>{fmt(row.plan.person_metres)} person-m ({signed(row.distance_delta)})</p>
      <Proof result={row}/>
      <button disabled={busy} className={'tool ' + (analysis.leaders.includes(row.id) ? 'filled' : '')}
        onClick={() => apply(row.id)}>Apply simulation · {row.id}</button>
    </div>)}
  </aside>
}

export function Closure({ report, result, dismiss }: {
  report: Recovery['report']; result: Result; dismiss: () => void
}) {
  const { before, affected, people, preserved, reassigned } = report
  const list = (pairs: [string, string][]) => pairs.map(([g,s]) => g + ' → ' + s).join(', ') || 'None'
  return <aside className="panel drawer">
    <h2>Closure review</h2>
    <p className="alert">{report.shelter} closed · {report.lost} available beds → 0</p>
    <div className="trial">
      <b>{people} people affected</b><p>{affected.join(', ') || 'No groups affected'}</p>
      <h3>Confirmed and preserved ({preserved.length})</h3>{list(preserved)}
      <h3>Proposed placements ({reassigned.length})</h3>{list(reassigned)}
      <h3>Before → revised</h3>
      <p>Placed · {before.accommodated} → {result.plan.accommodated}</p>
      <p>Awaiting · {before.unassigned} → {result.plan.unassigned}</p>
      <p>Person-m · {fmt(before.person_metres)} → {fmt(result.plan.person_metres)}</p>
      <Proof result={result}/>
      <button className="tool" onClick={dismiss}>Inspect placements</button>
    </div>
  </aside>
}
