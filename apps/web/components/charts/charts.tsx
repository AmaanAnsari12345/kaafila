"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Checked for colour-blind separation and contrast on the app's dark surface; used in this order. */
export const SERIES = ["#338ced", "#e76624", "#00a888"] as const;
const SURFACE = "#0a0e18";
const GRID = "#232a3a";
const AXIS = "#475069";
const PAD = { top: 14, right: 14, bottom: 24, left: 48 };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.floor(entries[0]!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/** About three round steps covering lo..hi. */
function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo || 1) / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

interface FrameProps {
  title: string;
  height: number;
  count: number;
  /** x centre of a data position */
  x: (i: number, width: number) => number;
  active: number | null;
  setActive: (i: number | null) => void;
  tooltip: (i: number) => ReactNode;
  children: (width: number) => ReactNode;
  legend?: ReactNode;
  table: { head: string[]; rows: string[][] };
}

/** Shared shell: sizing, pointer and arrow-key reading, tooltip, and the same data as a table. */
function Frame({ title, height, count, x, active, setActive, tooltip, children, legend, table }: FrameProps) {
  const { ref, width } = useWidth();
  const nearest = (clientX: number) => {
    const left = ref.current!.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < count; i++) if (Math.abs(x(i, width) - (clientX - left)) < Math.abs(x(best, width) - (clientX - left))) best = i;
    return best;
  };
  const left = active === null ? 0 : x(active, width);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
        {title}
        {legend}
      </figcaption>
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 ? (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${title}. Use the arrow keys to read values, or open the table below.`}
            tabIndex={0}
            className="block rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onPointerMove={(e) => setActive(nearest(e.clientX))}
            onPointerDown={(e) => setActive(nearest(e.clientX))}
            onPointerLeave={() => setActive(null)}
            onFocus={() => active === null && setActive(count - 1)}
            onBlur={() => setActive(null)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              setActive(Math.min(count - 1, Math.max(0, (active ?? count - 1) + step)));
            }}
          >
            {children(width)}
          </svg>
        ) : null}
        {active !== null && width > 0 ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 w-max max-w-52 rounded-lg border border-white/15 bg-[#0f141c] px-3 py-2 text-xs shadow-xl"
            style={left > width / 2 ? { right: width - left + 10 } : { left: left + 10 }}
          >
            {tooltip(active)}
          </div>
        ) : null}
      </div>
      <details className="mt-1 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none">Show as table</summary>
        <div className="mt-2 max-h-56 overflow-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                {table.head.map((h) => (
                  <th key={h} className="py-1 pr-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums text-foreground">
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-white/5">
                  {r.map((c, j) => (
                    <td key={j} className="py-1 pr-3">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function YAxis({ at, y, width, format }: { at: number[]; y: (v: number) => number; width: number; format: (v: number) => string }) {
  return (
    <g>
      {at.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
          <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
            {format(t)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** One measure over time. The scale fits the data, so it doesn't start at zero. */
export function LineChart({ title, points, format, tick = format, xName, valueName, height = 170 }: { title: string; points: { label: string; value: number }[]; format: (v: number) => string; tick?: (v: number) => string; xName: string; valueName: string; height?: number }) {
  const [active, setActive] = useState<number | null>(null);
  const values = points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const margin = Math.max((hi - lo) * 0.15, Math.abs(hi) * 0.01, 0.1);
  const at = ticks(lo - margin, hi + margin);
  const [min, max] = [at[0]!, at[at.length - 1]!];
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (height - PAD.top - PAD.bottom);
  const x = (i: number, w: number) => PAD.left + (points.length === 1 ? 0.5 : i / (points.length - 1)) * (w - PAD.left - PAD.right);
  const last = points.length - 1;

  return (
    <Frame
      title={title}
      height={height}
      count={points.length}
      x={x}
      active={active}
      setActive={setActive}
      tooltip={(i) => (
        <>
          <p className="text-sm font-semibold">{format(points[i]!.value)}</p>
          <p className="text-muted-foreground">{points[i]!.label}</p>
        </>
      )}
      table={{ head: [xName, valueName], rows: points.map((p) => [p.label, format(p.value)]) }}
    >
      {(w) => {
        const line = points.map((p, i) => `${i ? "L" : "M"}${x(i, w)},${y(p.value)}`).join("");
        return (
          <>
            <YAxis at={at} y={y} width={w} format={tick} />
            <path d={`${line}L${x(last, w)},${y(min)}L${x(0, w)},${y(min)}Z`} fill={SERIES[0]} opacity={0.1} />
            {active !== null ? <line x1={x(active, w)} x2={x(active, w)} y1={PAD.top} y2={height - PAD.bottom} stroke={AXIS} strokeWidth={1} /> : null}
            <path d={line} fill="none" stroke={SERIES[0]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={x(active ?? last, w)} cy={y(points[active ?? last]!.value)} r={4.5} fill={SERIES[0]} stroke={SURFACE} strokeWidth={2} />
            <text x={PAD.left} y={height - 6} className="fill-muted-foreground text-[11px]">
              {points[0]!.label}
            </text>
            {last > 0 ? (
              <text x={w - PAD.right} y={height - 6} textAnchor="end" className="fill-muted-foreground text-[11px]">
                {points[last]!.label}
              </text>
            ) : null}
          </>
        );
      }}
    </Frame>
  );
}

/** Amounts per period, stacked by type when there is more than one series. */
export function ColumnChart({ title, series, rows, format, tick = format, xName, height = 210 }: { title: string; series: string[]; rows: { label: string; short: string; values: number[] }[]; format: (v: number) => string; tick?: (v: number) => string; xName: string; height?: number }) {
  const [active, setActive] = useState<number | null>(null);
  const totals = rows.map((r) => r.values.reduce((s, v) => s + v, 0));
  const at = ticks(0, Math.max(...totals, 1) * 0.999);
  const max = at[at.length - 1]!;
  const plot = height - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + (1 - v / max) * plot;
  const x = (i: number, w: number) => PAD.left + ((i + 0.5) / rows.length) * (w - PAD.left - PAD.right);

  return (
    <Frame
      title={title}
      height={height}
      count={rows.length}
      x={x}
      active={active}
      setActive={setActive}
      legend={
        series.length > 1 ? (
          <span className="flex flex-wrap gap-3 text-xs font-normal text-muted-foreground">
            {series.map((s, i) => (
              <span key={s} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i] }} />
                {s}
              </span>
            ))}
          </span>
        ) : undefined
      }
      tooltip={(i) => (
        <>
          <p className="text-sm font-semibold">{format(totals[i]!)}</p>
          <p className="text-muted-foreground">{rows[i]!.label}</p>
          {series.length > 1
            ? series.map((s, k) => (
                <p key={s} className="mt-1 flex items-center gap-2">
                  <span className="h-0.5 w-3" style={{ background: SERIES[k] }} />
                  <span className="font-medium">{format(rows[i]!.values[k]!)}</span>
                  <span className="text-muted-foreground">{s}</span>
                </p>
              ))
            : null}
        </>
      )}
      table={{ head: [xName, ...series, ...(series.length > 1 ? ["Total"] : [])], rows: rows.map((r, i) => [r.label, ...r.values.map(format), ...(series.length > 1 ? [format(totals[i]!)] : [])]) }}
    >
      {(w) => {
        const slot = (w - PAD.left - PAD.right) / rows.length;
        const bar = Math.min(24, Math.max(2, slot * 0.6));
        const every = Math.ceil(rows.length / Math.max(1, Math.floor((w - PAD.left - PAD.right) / 44)));
        return (
          <>
            <YAxis at={at} y={y} width={w} format={tick} />
            {rows.map((r, i) => {
              let base = 0;
              const top = r.values.reduce((t, v, k) => (v > 0 ? k : t), -1);
              return (
                <g key={r.label} opacity={active === null || active === i ? 1 : 0.55}>
                  {r.values.map((v, k) => {
                    if (v <= 0) return null;
                    const y1 = y(base + v);
                    const y0 = y(base) - (base > 0 ? 2 : 0); // 2px gap between stacked parts
                    base += v;
                    const h = Math.max(1, y0 - y1);
                    const rad = k === top ? Math.min(4, h, bar / 2) : 0;
                    const l = x(i, w) - bar / 2;
                    return <path key={k} fill={SERIES[k]} d={`M${l},${y1 + h}V${y1 + rad}Q${l},${y1} ${l + rad},${y1}H${l + bar - rad}Q${l + bar},${y1} ${l + bar},${y1 + rad}V${y1 + h}Z`} />;
                  })}
                  {i % every === 0 ? (
                    <text x={x(i, w)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                      {r.short}
                    </text>
                  ) : null}
                </g>
              );
            })}
            <line x1={PAD.left} x2={w - PAD.right} y1={y(0)} y2={y(0)} stroke={AXIS} strokeWidth={1} />
          </>
        );
      }}
    </Frame>
  );
}
