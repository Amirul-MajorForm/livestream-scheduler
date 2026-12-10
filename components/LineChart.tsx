/**
 * Line chart drawn as SVG on the server (same look as BarChart): one y-axis, 2px lines, recessive
 * grid. A series can be dashed (e.g. the previous period) so it never relies on colour alone. Hover
 * any day for a crosshair, its markers and a tooltip with every series (global tooltip layer).
 * `null` values leave a gap (e.g. days of the current month that haven't happened yet).
 */
export interface LineSeries { name: string; color: string; values: (number | null)[]; dashed?: boolean }

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};
const shortMoney = (v: number) => v >= 1e6 ? `$${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${+(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k` : `$${Math.round(v)}`;

export default function LineChart({ series, labels, tips, height = 260, label, money = true }: {
  series: LineSeries[]; labels: string[]; tips: string[]; height?: number; label: string; money?: boolean;
}) {
  const W = 1000, H = height, L = 52, R = 12, T = 10, B = 24;
  const n = labels.length;
  const max = niceMax(Math.max(0, ...series.flatMap(s => s.values.map(v => v ?? 0))));
  const plotH = H - T - B, plotW = W - L - R;
  const step = plotW / Math.max(1, n - 1);
  const x = (i: number) => L + step * i;
  const y = (v: number) => T + plotH - (v / max) * plotH;
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1].map(f => f * max);
  const fmtTick = (v: number) => (money ? shortMoney(v) : String(Math.round(v * 10) / 10));
  const labelStep = n > 16 ? 5 : n > 8 ? 2 : 1;

  // One path per unbroken run of values (nulls make gaps).
  const paths = (vals: (number | null)[]) => {
    const out: string[] = [];
    let d = '';
    vals.forEach((v, i) => {
      if (v == null) { if (d) out.push(d); d = ''; return; }
      d += (d ? ' L' : 'M') + `${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    if (d) out.push(d);
    return out;
  };

  return (
    <figure className="chart line-chart" aria-label={label}>
      <figcaption className="chart-legend">
        {series.map(s => (
          <span key={s.name}>
            <svg width="22" height="8" aria-hidden="true"><line x1="1" x2="21" y1="4" y2="4" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dashed ? '5 3' : undefined} strokeLinecap="round" /></svg>
            {s.name}
          </span>
        ))}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {ticks.map(t => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis' : 'grid'} />
            <text x={L - 8} y={y(t) + 4} className="tick" textAnchor="end">{fmtTick(t)}</text>
          </g>
        ))}
        {labels.map((lab, i) => (i % labelStep === 0 || i === n - 1) && (
          <text key={'l' + i} x={x(i)} y={H - 8} className="tick" textAnchor="middle">{lab}</text>
        ))}
        {series.map(s => paths(s.values).map((d, k) => (
          <path key={s.name + k} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
            strokeDasharray={s.dashed ? '6 4' : undefined} />
        )))}
        {/* Last point of each series gets a small end marker. */}
        {series.map(s => {
          let i = s.values.length - 1;
          while (i >= 0 && s.values[i] == null) i--;
          return i >= 0 ? <circle key={s.name + 'end'} cx={x(i)} cy={y(s.values[i]!)} r={3.5} fill={s.color} className="line-end" /> : null;
        })}
        {/* Hover columns: crosshair, markers and the tooltip for that day. */}
        {labels.map((lab, i) => (
          <g key={'h' + i} className="line-col" data-tip={tips[i]}>
            <rect x={x(i) - step / 2} y={T} width={step} height={plotH} className="hit" />
            <line x1={x(i)} x2={x(i)} y1={T} y2={T + plotH} className="xhair" />
            {series.map(s => s.values[i] != null && (
              <circle key={s.name} cx={x(i)} cy={y(s.values[i]!)} r={4.5} fill={s.color} className="line-dot" />
            ))}
          </g>
        ))}
      </svg>
    </figure>
  );
}
