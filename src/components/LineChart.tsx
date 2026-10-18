import { useEffect, useRef, useState } from 'react'
import { formatDate } from '../plan'

export interface ChartPoint {
  t: number
  v: number
}

interface Props {
  title: string
  unit: string
  points: ChartPoint[]
}

const HEIGHT = 180
const PAD = { top: 16, right: 44, bottom: 26, left: 36 }

function niceTicks(min: number, max: number, count = 4): number[] {
  const whole = Number.isInteger(min) && Number.isInteger(max)
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.1)
    min -= pad
    max += pad
  }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  // Whole-number data (reps, seconds) never gets half-step ticks.
  const steps = (whole ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((m) => m * mag).filter((s) => !whole || s >= 1)
  const step = steps.find((s) => s >= raw) ?? (whole ? Math.max(1, 10 * mag) : 10 * mag)
  const ticks = []
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) ticks.push(+v.toFixed(6))
  if (ticks.at(-1)! < max) ticks.push(+(ticks.at(-1)! + step).toFixed(6))
  return ticks
}

/** Single-series line chart: 2px line, ringed dots, hairline grid, crosshair + tooltip on hover or tap. */
export function LineChart({ title, unit, points }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(340)
  const [active, setActive] = useState<number | null>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const values = points.map((p) => p.v)
  const ticks = niceTicks(Math.min(...values), Math.max(...values))
  const y0 = ticks[0]
  const y1 = ticks.at(-1)!
  const t0 = points[0].t
  const t1 = points.at(-1)!.t
  const innerW = width - PAD.left - PAD.right
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const x = (t: number) => PAD.left + (t1 === t0 ? innerW / 2 : ((t - t0) / (t1 - t0)) * innerW)
  const y = (v: number) => PAD.top + (1 - (v - y0) / (y1 - y0)) * innerH
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const last = points.at(-1)!

  function pick(clientX: number) {
    const rect = wrap.current!.getBoundingClientRect()
    const px = clientX - rect.left
    let best = 0
    points.forEach((p, i) => {
      if (Math.abs(x(p.t) - px) < Math.abs(x(points[best].t) - px)) best = i
    })
    setActive(best)
  }

  const a = active != null ? points[active] : null
  const tipLeft = a ? Math.min(Math.max(x(a.t), 70), width - 70) : 0

  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div
        className="chart-wrap"
        ref={wrap}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
      >
        <svg width={width} height={HEIGHT} role="img" aria-label={`${title}: ${points.length} sessions, latest ${last.v} ${unit}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="chart-grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
              <text className="chart-tick" x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text>
            </g>
          ))}
          <text className="chart-tick" x={x(t0)} y={HEIGHT - 6} textAnchor={t1 === t0 ? 'middle' : 'start'}>{formatDate(t0)}</text>
          {t1 !== t0 && <text className="chart-tick" x={x(t1)} y={HEIGHT - 6} textAnchor="end">{formatDate(t1)}</text>}
          {a && <line className="chart-crosshair" x1={x(a.t)} x2={x(a.t)} y1={PAD.top} y2={PAD.top + innerH} />}
          <path className="chart-line" d={path} />
          {points.map((p, i) => (
            <circle key={i} className="chart-dot" cx={x(p.t)} cy={y(p.v)} r={i === active ? 6 : 4} />
          ))}
          <text className="chart-end" x={x(last.t) + 8} y={y(last.v)} dy="0.32em">{last.v}</text>
        </svg>
        {a && (
          <div className="chart-tip" style={{ left: tipLeft }}>
            <strong>{a.v} {unit}</strong>
            <span>{formatDate(a.t)}</span>
          </div>
        )}
      </div>
    </figure>
  )
}
