"use client";

import { useId, useState } from "react";

/** Palette categoriale Titanio (ordine fisso, verificata per daltonismo): oro, blu, arancio, viola. */
export const SERIES = ["#B8860B", "#257de0", "#f47230", "#6a4ce2", "#00b894", "#ee7fac"];

const fmtEur = (v: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
const fmtNum = (v: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 }).format(v);

export type Series = { name: string; values: (number | null)[] };

function niceMax(max: number) {
  if (max <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  const n = max / p;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * p;
}

/**
 * Grafico a linee multi-serie (es. confronto anni per mese).
 * Un solo asse, griglia leggera, crocino + tooltip al passaggio del mouse.
 */
export function LineChart({
  labels,
  series,
  format = "number",
  height = 260,
}: {
  labels: string[];
  series: Series[];
  format?: "eur" | "number";
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const W = 720;
  const H = height;
  const pad = { l: 56, r: 16, t: 16, b: 32 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0))));
  const fmt = format === "eur" ? fmtEur : fmtNum;
  const x = (i: number) => pad.l + (labels.length > 1 ? (i / (labels.length - 1)) * iw : iw / 2);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const hasData = series.some((s) => s.values.some((v) => (v ?? 0) > 0));

  return (
    <div className="w-full">
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full select-none"
          role="img"
          aria-labelledby={id}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - rect.left) / rect.width) * W;
            let best = 0;
            let bd = Infinity;
            labels.forEach((_, i) => {
              const d = Math.abs(x(i) - px);
              if (d < bd) {
                bd = d;
                best = i;
              }
            });
            setHover(best);
          }}
        >
          <title id={id}>{series.map((s) => s.name).join(", ")}</title>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#E8E1D4" strokeWidth={1} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#7a7a7a">
                {fmt(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) => (
            <text key={l + i} x={x(i)} y={H - 10} textAnchor="middle" fontSize={11} fill="#7a7a7a">
              {l}
            </text>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="#1a1a1a" strokeOpacity={0.25} strokeDasharray="3 3" />}
          {series.map((s, si) => {
            const pts = s.values.map((v, i) => (v === null ? null : [x(i), y(v)] as const));
            const d = pts
              .map((p, i) => (p ? `${i === 0 || !pts[i - 1] ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}` : ""))
              .join(" ");
            return (
              <g key={s.name}>
                <path d={d} fill="none" stroke={SERIES[si % SERIES.length]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {pts.map((p, i) =>
                  p && (hover === i || labels.length <= 12) ? (
                    <circle key={i} cx={p[0]} cy={p[1]} r={hover === i ? 5 : 3} fill="#fff" stroke={SERIES[si % SERIES.length]} strokeWidth={2} />
                  ) : null,
                )}
              </g>
            );
          })}
          {!hasData && (
            <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#7a7a7a">
              Nessun dato disponibile
            </text>
          )}
        </svg>
        {hover !== null && hasData && (
          <div
            className="pointer-events-none absolute top-2 rounded-lg border border-sand bg-paper px-3 py-2 text-xs shadow-lg"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: x(hover) > W * 0.7 ? "translateX(-105%)" : "translateX(8px)" }}
          >
            <p className="mb-1 font-semibold">{labels[hover]}</p>
            {series.map((s, si) => (
              <p key={s.name} className="flex items-center gap-2 whitespace-nowrap">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SERIES[si % SERIES.length] }} />
                <span className="text-grey">{s.name}</span>
                <b className="ml-auto pl-3">{s.values[hover] === null ? "—" : fmt(s.values[hover] as number)}</b>
              </p>
            ))}
          </div>
        )}
      </div>
      {series.length > 1 && (
        <ul className="mt-2 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-grey">
          {series.map((s, si) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SERIES[si % SERIES.length] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Grafico a barre verticali (una serie), con etichette al passaggio. */
export function BarChart({ labels, values, format = "eur", height = 200 }: { labels: string[]; values: number[]; format?: "eur" | "number"; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const fmt = format === "eur" ? fmtEur : fmtNum;
  const max = niceMax(Math.max(0, ...values));
  const W = 720;
  const H = height;
  const pad = { l: 56, r: 12, t: 12, b: 30 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const bw = iw / Math.max(1, values.length);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" onMouseLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t * max)} y2={y(t * max)} stroke="#E8E1D4" />
            <text x={pad.l - 8} y={y(t * max) + 4} textAnchor="end" fontSize={11} fill="#7a7a7a">
              {fmt(t * max)}
            </text>
          </g>
        ))}
        {values.map((v, i) => (
          <g key={i} onMouseEnter={() => setHover(i)}>
            <rect x={pad.l + i * bw} y={pad.t} width={bw} height={ih} fill="transparent" />
            <rect
              x={pad.l + i * bw + bw * 0.2}
              y={y(v)}
              width={bw * 0.6}
              height={Math.max(0, pad.t + ih - y(v))}
              rx={3}
              fill={hover === i ? "#B8860B" : "#1a1a1a"}
              opacity={hover === null || hover === i ? 0.9 : 0.45}
            />
            {(values.length <= 16 || i % Math.ceil(values.length / 16) === 0) && (
              <text x={pad.l + i * bw + bw / 2} y={H - 10} textAnchor="middle" fontSize={10} fill="#7a7a7a">
                {labels[i]}
              </text>
            )}
          </g>
        ))}
        {values.every((v) => v === 0) && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#7a7a7a">
            Nessun dato disponibile
          </text>
        )}
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute top-1 rounded-lg border border-sand bg-paper px-3 py-1.5 text-xs shadow-lg" style={{ left: `${((pad.l + hover * bw + bw / 2) / W) * 100}%`, transform: "translateX(-50%)" }}>
          <b>{labels[hover]}</b> · {fmt(values[hover])}
        </div>
      )}
    </div>
  );
}

/** Ciambella con legenda e valori; mostra "Nessun dato disponibile" se tutto a zero. */
export function Donut({
  title,
  slices,
  format = "number",
}: {
  title: string;
  slices: { label: string; value: number }[];
  format?: "eur" | "number";
}) {
  const [hover, setHover] = useState<number | null>(null);
  const total = slices.reduce((a, s) => a + s.value, 0);
  const fmt = format === "eur" ? fmtEur : fmtNum;
  const R = 54;
  const C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <div className="rounded-2xl border border-sand/70 p-4">
      <h3 className="mb-3 text-center text-lg">{title}</h3>
      {total <= 0 ? (
        <p className="py-10 text-center text-sm text-grey">Nessun dato disponibile</p>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <svg viewBox="0 0 140 140" className="h-36 w-36" onMouseLeave={() => setHover(null)}>
            <g transform="rotate(-90 70 70)">
              {slices.map((s, i) => {
                const frac = s.value / total;
                const dash = Math.max(0, frac * C - 2);
                const el = (
                  <circle
                    key={s.label}
                    cx={70}
                    cy={70}
                    r={R}
                    fill="none"
                    stroke={SERIES[i % SERIES.length]}
                    strokeWidth={hover === i ? 22 : 18}
                    strokeDasharray={`${dash} ${C - dash}`}
                    strokeDashoffset={-acc * C}
                    onMouseEnter={() => setHover(i)}
                  />
                );
                acc += frac;
                return el;
              })}
            </g>
            <text x={70} y={66} textAnchor="middle" fontSize={16} fontWeight={600} fill="#1a1a1a">
              {hover === null ? fmt(total) : fmt(slices[hover].value)}
            </text>
            <text x={70} y={84} textAnchor="middle" fontSize={10} fill="#7a7a7a">
              {hover === null ? "totale" : `${Math.round((slices[hover].value / total) * 100)}%`}
            </text>
          </svg>
          <ul className="w-full space-y-1 text-sm">
            {slices.map((s, i) => (
              <li key={s.label} className="flex items-center gap-2" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SERIES[i % SERIES.length] }} />
                <span className="truncate text-grey">{s.label}</span>
                <b className="ml-auto">{fmt(s.value)}</b>
                <span className="w-10 text-right text-xs text-grey">{total ? Math.round((s.value / total) * 100) : 0}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Barre orizzontali per classifiche (servizi, prodotti, categorie). */
export function HBars({ rows, format = "eur", max: maxIn }: { rows: { label: string; value: number; sub?: string }[]; format?: "eur" | "number"; max?: number }) {
  const max = maxIn ?? Math.max(0, ...rows.map((r) => r.value));
  const fmt = format === "eur" ? fmtEur : fmtNum;
  if (rows.length === 0) return <p className="text-sm text-grey">Nessun dato disponibile</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex justify-between gap-3 text-sm">
            <span className="truncate">
              {r.label}
              {r.sub && <span className="ml-2 text-xs text-grey">{r.sub}</span>}
            </span>
            <b className="shrink-0">{fmt(r.value)}</b>
          </div>
          <div className="mt-1 h-2 rounded-full bg-ivory">
            <div className="h-2 rounded-full bg-gold" style={{ width: `${max > 0 ? Math.max(1, (r.value / max) * 100) : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
