import { useMemo, useRef, useState } from 'react'

// Shared categorical palette (6 slots, fixed order) for expert-identity charts.
// Validated against the app's dark card surface (#254f3e): CVD-safe adjacent pairs,
// normal-vision floor clear. Assign by position in EXPERT_LABELS, never by rank/value.
export const EXPERT_COLORS: Record<string, string> = {
  draftsharks: '#3987e5',
  boone: '#d95926',
  smythe: '#199e70',
  harmon: '#c98500',
  pianowski: '#d55181',
  winks: '#9085e9',
}
export const colorFor = (source: string, i: number) =>
  EXPERT_COLORS[source] ?? ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#9085e9'][i % 6]

export interface LineSeries {
  key: string
  label: string
  color: string
  points: (number | null)[]
}

/**
 * Multi-series line chart with a crosshair tooltip. X positions are shared index ticks (xLabels).
 * The legend doubles as a filter: click a name to fade every other series, so one trend can be
 * traced without the rest competing for attention; click it again (or "Show all") to reset.
 */
export function LineChart({
  series, xLabels, yFormat = (n: number) => n.toFixed(1), height = 220, zeroLine = false,
}: { series: LineSeries[]; xLabels: string[]; yFormat?: (n: number) => string; height?: number; zeroLine?: boolean }) {
  const W = 640
  const H = height
  const padL = 36, padR = 20, padT = 10, padB = 24
  const [hover, setHover] = useState<number | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  const n = xLabels.length
  const allVals = series.flatMap(s => s.points.filter((v): v is number => v != null))
  const vMax = allVals.length ? Math.max(...allVals) : 1
  const vMin = allVals.length ? Math.min(...allVals) : 0
  const lo = zeroLine ? Math.min(0, vMin) : vMin
  const hi = zeroLine ? Math.max(0, vMax) : vMax
  const span = hi - lo || 1
  const pad = span * 0.12
  const yLo = lo - pad, yHi = hi + pad

  const xAt = (i: number) => (n <= 1 ? padL : padL + (i / (n - 1)) * (W - padL - padR))
  const yAt = (v: number) => padT + (1 - (v - yLo) / (yHi - yLo)) * (H - padT - padB)

  const yTicks = useMemo(() => {
    const steps = 4
    return Array.from({ length: steps + 1 }, (_, i) => yLo + (i / steps) * (yHi - yLo))
  }, [yLo, yHi])

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return
    const px = ((e.clientX - rect.left) / rect.width) * W
    const idx = Math.round(((px - padL) / (W - padL - padR)) * (n - 1))
    setHover(Math.min(n - 1, Math.max(0, idx)))
  }

  return (
    <div className="space-y-2">
      <svg
        ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)} onPointerDown={onMove}
      >
        {yTicks.map((v, i) => (
          <g key={i}>
            <line x1={padL} x2={W - padR} y1={yAt(v)} y2={yAt(v)} stroke="var(--bg-card-border)" strokeWidth={1} />
            <text x={padL - 6} y={yAt(v)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="var(--text-secondary)">
              {yFormat(v)}
            </text>
          </g>
        ))}
        {zeroLine && yLo < 0 && hi > 0 && (
          <line x1={padL} x2={W - padR} y1={yAt(0)} y2={yAt(0)} stroke="var(--text-secondary)" strokeWidth={1} />
        )}
        {series.map(s => {
          const pts = s.points.map((v, i) => (v == null ? null : [xAt(i), yAt(v)] as const))
          const segs: string[] = []
          let cur: string[] = []
          pts.forEach(p => {
            if (p == null) { if (cur.length) { segs.push(cur.join(' ')); cur = [] } }
            else cur.push(`${p[0]},${p[1]}`)
          })
          if (cur.length) segs.push(cur.join(' '))
          const dimmed = active != null && active !== s.key
          const opacity = dimmed ? 0.15 : 1
          const strokeWidth = active === s.key ? 3 : 2
          return (
            <g key={s.key}>
              {segs.map((d, i) => (
                <polyline key={i} points={d} fill="none" stroke={s.color} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" opacity={opacity} />
              ))}
              {hover != null && pts[hover] && (
                <circle cx={pts[hover]![0]} cy={pts[hover]![1]} r={4} fill={s.color} stroke="var(--bg-card)" strokeWidth={2} opacity={opacity} />
              )}
            </g>
          )
        })}
        {hover != null && (
          <line x1={xAt(hover)} x2={xAt(hover)} y1={padT} y2={H - padB} stroke="var(--text-secondary)" strokeWidth={1} strokeDasharray="3,3" />
        )}
        {xLabels.map((lab, i) => (
          (n <= 10 || i % Math.ceil(n / 10) === 0 || i === n - 1) && (
            <text
              key={i} x={xAt(i)} y={H - padB + 14}
              textAnchor={i === n - 1 ? 'end' : i === 0 ? 'start' : 'middle'}
              fontSize={10} fill="var(--text-secondary)"
            >{lab}</text>
          )
        ))}
      </svg>
      {hover != null && (
        <div className="text-xs rounded-lg border px-2 py-1.5 inline-flex flex-col gap-0.5" style={{ borderColor: 'var(--bg-card-border)', background: 'var(--bg-sidebar)' }}>
          <span className="subtle">{xLabels[hover]}</span>
          {series.map(s => {
            const v = s.points[hover]
            const dimmed = active != null && active !== s.key
            return (
              <span key={s.key} className="flex items-center gap-1.5" style={{ opacity: dimmed ? 0.4 : 1 }}>
                <span style={{ display: 'inline-block', width: 10, height: 2, background: s.color }} />
                <span className="font-medium">{v == null ? '—' : yFormat(v)}</span>
                <span className="subtle">{s.label}</span>
              </span>
            )
          })}
        </div>
      )}
      <div className="flex flex-wrap gap-x-1 gap-y-1 text-xs items-center">
        {series.map(s => (
          <button
            key={s.key} type="button" aria-pressed={active === s.key}
            onClick={() => setActive(a => (a === s.key ? null : s.key))}
            className="flex items-center gap-1.5 px-1.5 py-0.5 rounded-md hover:bg-white/5"
            style={{ color: active === s.key ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: active === s.key ? 600 : 400 }}
          >
            <span style={{ display: 'inline-block', width: 10, height: 2, background: s.color }} />
            {s.label}
          </button>
        ))}
        {active != null && (
          <button type="button" onClick={() => setActive(null)} className="subtle px-1.5 py-0.5 rounded-md hover:bg-white/5 underline">
            Show all
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * One small sparkline panel per series, all sharing one y-scale so endpoint values stay
 * directly comparable across panels (unlike LineChart's isolate mode, nothing overlaps).
 */
export function SmallMultiples({
  series, xLabels, yFormat = (n: number) => n.toFixed(1), zeroLine = false,
}: { series: LineSeries[]; xLabels: string[]; yFormat?: (n: number) => string; zeroLine?: boolean }) {
  const w = 200, h = 90, padL = 4, padR = 4, padT = 6, padB = 6
  const n = xLabels.length
  const allVals = series.flatMap(s => s.points.filter((v): v is number => v != null))
  const vMax = allVals.length ? Math.max(...allVals) : 1
  const vMin = allVals.length ? Math.min(...allVals) : 0
  const lo = zeroLine ? Math.min(0, vMin) : vMin
  const hi = zeroLine ? Math.max(0, vMax) : vMax
  const span = hi - lo || 1
  const pad = span * 0.12
  const yLo = lo - pad, yHi = hi + pad
  const xAt = (i: number) => (n <= 1 ? padL : padL + (i / (n - 1)) * (w - padL - padR))
  const yAt = (v: number) => padT + (1 - (v - yLo) / (yHi - yLo)) * (h - padT - padB)

  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
      {series.map(s => {
        const last = [...s.points].reverse().find(v => v != null) ?? null
        const pts = s.points.map((v, i) => (v == null ? null : [xAt(i), yAt(v)] as const))
        const segs: string[] = []
        let cur: string[] = []
        pts.forEach(p => {
          if (p == null) { if (cur.length) { segs.push(cur.join(' ')); cur = [] } }
          else cur.push(`${p[0]},${p[1]}`)
        })
        if (cur.length) segs.push(cur.join(' '))
        const lastIdx = s.points.length - 1 - [...s.points].reverse().findIndex(v => v != null)
        return (
          <div key={s.key} className="rounded-lg border p-2 min-w-0" style={{ borderColor: 'var(--bg-card-border)', background: 'var(--bg-sidebar)' }}>
            <div className="flex items-center gap-1.5 text-xs font-medium mb-1">
              <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: s.color, flex: 'none' }} />
              <span className="truncate">{s.label}</span>
              <span className="subtle ml-auto">{last == null ? '—' : yFormat(last)}</span>
            </div>
            <svg viewBox={`0 0 ${w} ${h}`} className="w-full" style={{ height: 70 }}>
              {zeroLine && yLo < 0 && hi > 0 && (
                <line x1={padL} x2={w - padR} y1={yAt(0)} y2={yAt(0)} stroke="var(--bg-card-border)" strokeWidth={1} strokeDasharray="2,2" />
              )}
              {segs.map((d, i) => <polyline key={i} points={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
              {last != null && (
                <circle cx={xAt(lastIdx)} cy={yAt(last)} r={3} fill={s.color} stroke="var(--bg-sidebar)" strokeWidth={1.5} />
              )}
            </svg>
          </div>
        )
      })}
    </div>
  )
}

/** Diverging heatmap: good/clamp(-1..1)*maxAbs blended between --signal-down and --signal-up over the card surface. */
export function Heatmap({
  rows, cols, value, format, rowLabel,
}: { rows: string[]; cols: string[]; value: (row: string, col: string) => number | null; format: (n: number) => string; rowLabel: (row: string) => string }) {
  const vals = rows.flatMap(r => cols.map(c => value(r, c)).filter((v): v is number => v != null))
  const maxAbs = vals.length ? Math.max(1e-6, ...vals.map(v => Math.abs(v))) : 1
  const bg = (v: number | null) => {
    if (v == null) return 'transparent'
    const t = Math.min(1, Math.abs(v) / maxAbs)
    const pole = v >= 0 ? 'var(--signal-up)' : 'var(--signal-down)'
    return `color-mix(in srgb, ${pole} ${Math.round(t * 55)}%, var(--bg-card))`
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr><th className="sticky-col">Expert</th>{cols.map(c => <th key={c} className="text-right">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r}>
              <td className="sticky-col">{rowLabel(r)}</td>
              {cols.map(c => {
                const v = value(r, c)
                return (
                  <td key={c} className="text-right" style={{ background: bg(v) }}>
                    {v == null ? '—' : format(v)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StatTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'up' | 'down' | null }) {
  return (
    <div className="rounded-lg border px-3 py-2 min-w-[140px]" style={{ borderColor: 'var(--bg-card-border)', background: 'var(--bg-sidebar)' }}>
      <div className="subtle text-xs uppercase tracking-wide">{label}</div>
      <div className={`text-xl font-semibold ${tone === 'up' ? 'signal-up' : tone === 'down' ? 'signal-down' : ''}`}>{value}</div>
      {sub && <div className="subtle text-xs">{sub}</div>}
    </div>
  )
}
