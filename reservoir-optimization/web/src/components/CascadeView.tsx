import { useId, useMemo } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Droplets,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Zap,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  PolicyRecord,
  ScenarioKey,
  SimulationMetadata,
} from '../types';
import { fmtNum, getActiveRegimeBand } from '../utils/format';

interface CascadeViewProps {
  metadata: SimulationMetadata;
  scenarioKey: ScenarioKey;
  inflows: [number[], number[], number[]];
  selectedPolicy: PolicyRecord;
  monthIndex: number;
  onMonthChange: (m: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
}

const SPEEDS = [1, 2, 5, 10] as const;

interface HydroChartPoint {
  month: number;
  label: string;
  gerdStorage: number;
  aswanStorage: number;
  totalInflow: number;
  deficit: number;
}

export function CascadeView({
  metadata,
  scenarioKey,
  inflows,
  selectedPolicy,
  monthIndex,
  onMonthChange,
  isPlaying,
  onTogglePlay,
  speed,
  onSpeedChange,
}: CascadeViewProps) {
  const uid = useId().replace(/:/g, '');
  const ts = selectedPolicy.scenarios[scenarioKey].timeseries;
  const scenarioMeta = metadata.scenarios[scenarioKey];
  const reservoirs = metadata.reservoirs;
  const t = Math.max(0, Math.min(metadata.horizon_months - 1, monthIndex));
  const monthLabel = metadata.months_labels[t] ?? `M${t + 1}`;
  const calMonth = t % 12;

  const activeBand = getActiveRegimeBand(t, scenarioMeta.regime_bands);

  // Live telemetry at month t
  const gerd = reservoirs[0];
  const roseires = reservoirs[1];
  const aswan = reservoirs[2];

  const storage = [ts.storage_bcm[0][t], ts.storage_bcm[1][t], ts.storage_bcm[2][t]];
  const release = [ts.release_bcm[0][t], ts.release_bcm[1][t], ts.release_bcm[2][t]];
  const spill = [ts.spill_bcm[0][t], ts.spill_bcm[1][t], ts.spill_bcm[2][t]];
  const evap = [ts.evap_bcm[0][t], ts.evap_bcm[1][t], ts.evap_bcm[2][t]];
  const powerMw = [ts.power_mw[0][t], ts.power_mw[1][t], ts.power_mw[2][t]];
  const deadFlag = [
    ts.dead_pool_flag[0][t],
    ts.dead_pool_flag[1][t],
    ts.dead_pool_flag[2][t],
  ];

  const inflowGerd = inflows[0][t];
  const inflowRosLat = inflows[1][t];
  const inflowWhiteAtbara = inflows[2][t];
  const totalInflow = inflowGerd + inflowRosLat + inflowWhiteAtbara;

  const offtakeBcm = ts.offtake_bcm[t];
  const midstreamDemand = metadata.midstream_demand_monthly[calMonth];
  const irrDelivered = ts.irrigation_delivered_bcm[t];
  const irrDeficit = ts.irrigation_deficit_bcm[t];
  const downstreamDemand = metadata.downstream_demand_monthly[calMonth];
  const irrFulfillmentPct =
    downstreamDemand > 0
      ? Math.min(100, (irrDelivered / downstreamDemand) * 100)
      : 100;

  const totalPowerMw = powerMw[0] + powerMw[1] + powerMw[2];
  const totalPowerGw = totalPowerMw / 1000;
  const totalEvapMo = evap[0] + evap[1] + evap[2];

  // Fill fractions & dead-pool fractions
  const fillFrac = reservoirs.map((r, i) =>
    Math.max(0, Math.min(1, storage[i] / r.capacity_bcm))
  );
  const deadFrac = reservoirs.map((r) => r.dead_pool_bcm / r.capacity_bcm);

  // SVG Basin Geometry (viewBox 0 0 1200 440)
  // Basin 0 (GERD): steep narrow highland canyon: x 95..255, top y=82, bottom y=218 (h=136)
  // Basin 1 (Roseires): compact midstream buffer: x 430..550, top y=178, bottom y=268 (h=90)
  // Basin 2 (High Aswan): wide arid desert basin: x 730..1020, top y=228, bottom y=350 (h=122)
  const basins = [
    { x: 92, w: 162, topY: 82, botY: 218, h: 136, damX: 254, damW: 26 },
    { x: 432, w: 118, topY: 178, botY: 268, h: 90, damX: 550, damW: 22 },
    { x: 730, w: 286, topY: 228, botY: 350, h: 122, damX: 1016, damW: 28 },
  ];

  const waterRect = basins.map((b, i) => {
    const h = b.h * fillFrac[i];
    return { y: b.botY - h, h, deadY: b.botY - b.h * deadFrac[i] };
  });

  // Flow dynamics for channels
  const flow01 = release[0] + spill[0];
  const flow12 = release[1] + spill[1];
  const flowOut = irrDelivered;

  const flowStroke = (q: number) => Math.max(2.5, Math.min(11, 2.2 + q * 0.65));
  const flowDuration = (q: number) =>
    `${Math.max(0.45, Math.min(3.5, 2.8 / (0.6 + q * 0.35))).toFixed(2)}s`;

  const turbineDuration = (mw: number, maxMw: number, tripped: boolean) => {
    if (tripped || mw <= 1) return null;
    const load = Math.max(0.08, Math.min(1, mw / maxMw));
    return `${(2.8 - load * 2.15).toFixed(2)}s`;
  };

  // Evaporation wave heights & count scaled by monthly evap_bcm
  const evapWaveConfig = (eBcm: number, isAswan: boolean) => {
    // GERD ~0.05-0.25 BCM/mo, Roseires ~0.03-0.10, Aswan ~0.55-1.75 BCM/mo
    const intensity = Math.min(1, eBcm / 1.55);
    const waveHeight = 14 + intensity * (isAswan ? 44 : 26);
    const count = isAswan
      ? Math.max(4, Math.min(9, Math.round(4 + intensity * 5)))
      : Math.max(2, Math.min(5, Math.round(2 + intensity * 3)));
    const duration = `${Math.max(1.2, 2.8 - intensity * 1.3).toFixed(2)}s`;
    return { intensity, waveHeight, count, duration };
  };

  // Precompute 240-month chart data
  const chartData: HydroChartPoint[] = useMemo(() => {
    return Array.from({ length: metadata.horizon_months }, (_, i) => ({
      month: i,
      label: metadata.months_labels[i] ?? `M${i + 1}`,
      gerdStorage: Number(ts.storage_bcm[0][i].toFixed(2)),
      aswanStorage: Number(ts.storage_bcm[2][i].toFixed(2)),
      totalInflow: Number(
        (inflows[0][i] + inflows[1][i] + inflows[2][i]).toFixed(2)
      ),
      deficit: Number(ts.irrigation_deficit_bcm[i].toFixed(3)),
    }));
  }, [metadata.horizon_months, metadata.months_labels, ts, inflows]);

  const progressPct = (t / Math.max(1, metadata.horizon_months - 1)) * 100;

  return (
    <div className="space-y-4">
      {/* Main Cascade SVG Panel */}
      <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0f172a]">
        {/* Top Live Telemetry Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0b1220] px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-bold text-slate-50 tabular-nums">
                {monthLabel}
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300 tabular-nums">
                Month {t + 1} / {metadata.horizon_months}
              </span>
            </div>

            {activeBand ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  activeBand.type === 'drought'
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                }`}
              >
                {activeBand.type === 'drought' ? (
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {activeBand.label}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 text-xs text-slate-300">
                Nominal Hydrology
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
            <div className="flex items-center gap-1.5 text-amber-300">
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Basin Output: <strong>{fmtNum(totalPowerGw, 2)} GW</strong> (
                {fmtNum(totalPowerMw, 0)} MW)
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-cyan-300">
              <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Inflow: <strong>{fmtNum(totalInflow, 2)}</strong> BCM/mo
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-orange-300">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Evap: <strong>{fmtNum(totalEvapMo, 2)}</strong> BCM/mo
              </span>
            </div>
          </div>
        </div>

        {/* Elevation Cross-Section SVG */}
        <div className="relative w-full overflow-x-auto bg-gradient-to-b from-[#08101e] via-[#0b1526] to-[#09101c] px-2 pt-3 pb-2">
          <svg
            viewBox="0 0 1200 445"
            className="mx-auto block h-auto w-full min-w-[760px] max-w-[1380px]"
            role="img"
            aria-label={`Eastern Nile 3-dam cascade simulation at ${monthLabel}. Total hydropower ${fmtNum(totalPowerGw, 2)} gigawatts. GERD storage ${fmtNum(storage[0], 1)} BCM, Roseires ${fmtNum(storage[1], 1)} BCM, High Aswan ${fmtNum(storage[2], 1)} BCM.`}
          >
            <defs>
              {/* Water gradients */}
              <linearGradient
                id={`water-cool-${uid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#0369a1" stopOpacity="0.95" />
              </linearGradient>
              <linearGradient
                id={`water-mid-${uid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#0e7490" stopOpacity="0.95" />
              </linearGradient>
              <linearGradient
                id={`water-desert-${uid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#0891b2" stopOpacity="0.86" />
                <stop offset="100%" stopColor="#164e63" stopOpacity="0.96" />
              </linearGradient>
              <linearGradient
                id={`water-trip-${uid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#881337" stopOpacity="0.94" />
              </linearGradient>

              {/* Terrain & rock gradients */}
              <linearGradient
                id={`rock-highland-${uid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#1e293b" />
                <stop offset="100%" stopColor="#0b1322" />
              </linearGradient>
              <linearGradient
                id={`desert-glow-${uid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#f97316" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
              </linearGradient>

              {/* Basin clip paths */}
              <clipPath id={`clip-gerd-${uid}`}>
                {/* Steep V-shaped Ethiopian canyon */}
                <polygon points="92,82 254,82 254,218 140,218" />
              </clipPath>
              <clipPath id={`clip-ros-${uid}`}>
                {/* Midstream Sudan buffer */}
                <polygon points="432,178 550,178 550,268 456,268" />
              </clipPath>
              <clipPath id={`clip-aswan-${uid}`}>
                {/* Wide shallow-sloped desert basin (Lake Nasser) */}
                <polygon points="730,228 1016,228 1016,350 788,350" />
              </clipPath>

              {/* Arrow marker */}
              <marker
                id={`arrow-cyan-${uid}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#22d3ee" />
              </marker>
              <marker
                id={`arrow-emerald-${uid}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#10b981" />
              </marker>
            </defs>

            {/* Subtle elevation grid lines */}
            {[82, 178, 228, 350].map((y, idx) => (
              <g key={y}>
                <line
                  x1="20"
                  y1={y}
                  x2="1180"
                  y2={y}
                  stroke="#1e293b"
                  strokeDasharray="3 6"
                  strokeWidth="1"
                />
                <text
                  x="22"
                  y={y - 4}
                  fill="#475569"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {['~640 m', '~490 m', '~182 m', '~110 m'][idx]}
                </text>
              </g>
            ))}

            {/* Desert thermal radiance halo above High Aswan */}
            <rect
              x="715"
              y="135"
              width="320"
              height="96"
              fill={`url(#desert-glow-${uid})`}
              opacity={Math.min(1, 0.35 + evap[2] * 0.45)}
            />

            {/* =======================================================
                CONTINUOUS ELEVATION TERRAIN PROFILE
               ======================================================= */}
            <path
              d="M 18 76 L 92 82 L 140 218 L 280 218 L 350 262 L 432 262 L 456 268 L 572 268 L 650 340 L 730 340 L 788 350 L 1044 350 L 1185 370 L 1185 435 L 18 435 Z"
              fill={`url(#rock-highland-${uid})`}
              stroke="#334155"
              strokeWidth="1.5"
            />

            {/* =======================================================
                BLUE NILE HEADWATER INFLOW (Left -> GERD)
               ======================================================= */}
            <path
              d="M 24 102 Q 62 102 108 118"
              fill="none"
              stroke="#0ea5e9"
              strokeWidth={flowStroke(inflowGerd)}
              strokeOpacity="0.3"
              strokeLinecap="round"
            />
            <path
              d="M 24 102 Q 62 102 108 118"
              fill="none"
              stroke="#38bdf8"
              strokeWidth={Math.max(2, flowStroke(inflowGerd) * 0.6)}
              strokeDasharray="10 14"
              strokeLinecap="round"
              markerEnd={`url(#arrow-cyan-${uid})`}
              className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
              style={{ animationDuration: flowDuration(inflowGerd) }}
            />
            <g transform="translate(22, 42)">
              <rect
                x="0"
                y="0"
                width="106"
                height="36"
                rx="6"
                fill="#0b1322"
                stroke="#1e3a5f"
              />
              <text x="8" y="14" fill="#7dd3fc" fontSize="9.5" fontWeight="600">
                BLUE NILE INFLOW
              </text>
              <text
                x="8"
                y="28"
                fill="#f8fafc"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
              >
                {fmtNum(inflowGerd, 2)} BCM/mo
              </text>
            </g>

            {/* =======================================================
                RESERVOIR 0: GERD-CLASS (Steep Cool Highland Canyon)
               ======================================================= */}
            <g>
              {/* Canyon empty interior */}
              <polygon
                points="92,82 254,82 254,218 140,218"
                fill="#07101e"
                stroke="#334155"
                strokeWidth="1.2"
              />
              {/* Clipped animated water fill */}
              <g clipPath={`url(#clip-gerd-${uid})`}>
                <rect
                  x="90"
                  y={waterRect[0].y}
                  width="170"
                  height={Math.max(0, waterRect[0].h)}
                  fill={
                    deadFlag[0] === 1
                      ? `url(#water-trip-${uid})`
                      : `url(#water-cool-${uid})`
                  }
                  className="svg-water-fill"
                />
                {/* Water surface highlight */}
                <line
                  x1="90"
                  y1={waterRect[0].y}
                  x2="256"
                  y2={waterRect[0].y}
                  stroke={deadFlag[0] === 1 ? '#fda4af' : '#67e8f9'}
                  strokeWidth="2"
                />
                {/* Dead-pool dashed line */}
                <line
                  x1="90"
                  y1={waterRect[0].deadY}
                  x2="256"
                  y2={waterRect[0].deadY}
                  stroke="#f43f5e"
                  strokeWidth="1.6"
                  strokeDasharray="5 4"
                />
              </g>

              {/* Evaporation shimmer waves above GERD surface */}
              {(() => {
                const cfg = evapWaveConfig(evap[0], false);
                return Array.from({ length: cfg.count }, (_, idx) => {
                  const x = 132 + idx * 28;
                  const baseY = Math.min(204, waterRect[0].y - 4);
                  return (
                    <path
                      key={`ev0-${idx}`}
                      d={`M ${x} ${baseY} q -4 -${cfg.waveHeight * 0.35} 0 -${cfg.waveHeight * 0.7} t 0 -${cfg.waveHeight * 0.5}`}
                      fill="none"
                      stroke="#38bdf8"
                      strokeOpacity="0.6"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      className={`animate-evap-rise ${!isPlaying ? 'animation-paused' : ''}`}
                      style={{
                        animationDuration: cfg.duration,
                        animationDelay: `${idx * 0.35}s`,
                      }}
                    />
                  );
                });
              })()}

              {/* GERD Concrete Gravity Dam Wall */}
              <polygon
                points="254,78 274,78 286,218 254,218"
                fill="#475569"
                stroke="#94a3b8"
                strokeWidth="1.2"
              />
              {/* Spillway overflow if spill > 0.01 */}
              {spill[0] > 0.01 && (
                <path
                  d="M 254 84 Q 282 84 292 214"
                  fill="none"
                  stroke="#fb923c"
                  strokeWidth={Math.min(7, 2.5 + spill[0] * 0.8)}
                  strokeDasharray="8 6"
                  strokeLinecap="round"
                  className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                  style={{ animationDuration: '0.6s' }}
                />
              )}

              {/* Turbine Housing & Spinning Rotor */}
              <g transform="translate(274, 200)">
                <circle
                  cx="0"
                  cy="0"
                  r="13"
                  fill="#0f172a"
                  stroke={deadFlag[0] === 1 ? '#f43f5e' : '#f59e0b'}
                  strokeWidth="2"
                />
                {(() => {
                  const dur = turbineDuration(
                    powerMw[0],
                    gerd.max_power_mw,
                    deadFlag[0] === 1
                  );
                  return (
                    <g
                      className={
                        dur
                          ? `animate-turbine-spin ${!isPlaying ? 'animation-paused' : ''}`
                          : ''
                      }
                      style={dur ? { animationDuration: dur } : undefined}
                    >
                      <line
                        x1="-8"
                        y1="0"
                        x2="8"
                        y2="0"
                        stroke={deadFlag[0] === 1 ? '#f43f5e' : '#fbbf24'}
                        strokeWidth="2"
                      />
                      <line
                        x1="0"
                        y1="-8"
                        x2="0"
                        y2="8"
                        stroke={deadFlag[0] === 1 ? '#f43f5e' : '#fbbf24'}
                        strokeWidth="2"
                      />
                      <circle
                        cx="0"
                        cy="0"
                        r="2.5"
                        fill={deadFlag[0] === 1 ? '#f43f5e' : '#f59e0b'}
                      />
                    </g>
                  );
                })()}
              </g>

              {/* Dead-Pool Warning Badge */}
              {deadFlag[0] === 1 && (
                <g
                  transform="translate(132, 120)"
                  className="animate-deadpool-pulse"
                >
                  <rect
                    x="0"
                    y="0"
                    width="112"
                    height="24"
                    rx="4"
                    fill="#881337"
                    stroke="#fb7185"
                    strokeWidth="1.5"
                  />
                  <text
                    x="56"
                    y="15.5"
                    textAnchor="middle"
                    fill="#ffe4e6"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    TURBINE TRIP
                  </text>
                </g>
              )}

              {/* GERD Telemetry Label Card */}
              <g transform="translate(136, 4)">
                <rect
                  x="0"
                  y="0"
                  width="176"
                  height="54"
                  rx="6"
                  fill="#0b1322"
                  fillOpacity="0.94"
                  stroke={deadFlag[0] === 1 ? '#f43f5e' : '#1e293b'}
                />
                <text x="9" y="15" fill="#e2e8f0" fontSize="11" fontWeight="700">
                  {gerd.name}
                </text>
                <text
                  x="167"
                  y="15"
                  textAnchor="end"
                  fill="#22d3ee"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmtNum(fillFrac[0] * 100, 0)}% full
                </text>
                <text
                  x="9"
                  y="30"
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  S: <tspan fill="#f8fafc">{fmtNum(storage[0], 1)}</tspan>/
                  {gerd.capacity_bcm} BCM
                </text>
                <text
                  x="9"
                  y="45"
                  fill="#fbbf24"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {fmtNum(powerMw[0], 0)} MW
                </text>
                <text
                  x="167"
                  y="45"
                  textAnchor="end"
                  fill="#7dd3fc"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  E: {fmtNum(evap[0], 2)} BCM
                </text>
              </g>
            </g>

            {/* =======================================================
                CHANNEL 1: GERD -> ROSEIRES
               ======================================================= */}
            <g>
              <path
                d="M 284 214 L 350 256 L 434 256"
                fill="none"
                stroke="#0284c7"
                strokeWidth={flowStroke(flow01)}
                strokeOpacity="0.32"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M 284 214 L 350 256 L 434 256"
                fill="none"
                stroke="#22d3ee"
                strokeWidth={Math.max(2, flowStroke(flow01) * 0.6)}
                strokeDasharray="10 14"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                style={{ animationDuration: flowDuration(flow01) }}
              />
              <g transform="translate(306, 174)">
                <rect
                  x="0"
                  y="0"
                  width="106"
                  height="34"
                  rx="5"
                  fill="#0b1322"
                  stroke="#1e293b"
                />
                <text
                  x="53"
                  y="13"
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="9"
                >
                  RELEASE {spill[0] > 0.01 ? '+ SPILL' : ''}
                </text>
                <text
                  x="53"
                  y="27"
                  textAnchor="middle"
                  fill={spill[0] > 0.01 ? '#fb923c' : '#67e8f9'}
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  {fmtNum(flow01, 2)} BCM/mo
                </text>
              </g>
            </g>

            {/* =======================================================
                RESERVOIR 1: ROSEIRES-CLASS (Midstream Buffer + Sudan Off-take)
               ======================================================= */}
            <g>
              <polygon
                points="432,178 550,178 550,268 456,268"
                fill="#07101e"
                stroke="#334155"
                strokeWidth="1.2"
              />
              <g clipPath={`url(#clip-ros-${uid})`}>
                <rect
                  x="430"
                  y={waterRect[1].y}
                  width="124"
                  height={Math.max(0, waterRect[1].h)}
                  fill={
                    deadFlag[1] === 1
                      ? `url(#water-trip-${uid})`
                      : `url(#water-mid-${uid})`
                  }
                  className="svg-water-fill"
                />
                <line
                  x1="430"
                  y1={waterRect[1].y}
                  x2="552"
                  y2={waterRect[1].y}
                  stroke={deadFlag[1] === 1 ? '#fda4af' : '#67e8f9'}
                  strokeWidth="2"
                />
                <line
                  x1="430"
                  y1={waterRect[1].deadY}
                  x2="552"
                  y2={waterRect[1].deadY}
                  stroke="#f43f5e"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
              </g>

              {/* Roseires Evap Shimmer */}
              {(() => {
                const cfg = evapWaveConfig(evap[1], false);
                return Array.from({ length: cfg.count }, (_, idx) => {
                  const x = 460 + idx * 24;
                  const baseY = Math.min(256, waterRect[1].y - 4);
                  return (
                    <path
                      key={`ev1-${idx}`}
                      d={`M ${x} ${baseY} q -3 -${cfg.waveHeight * 0.35} 0 -${cfg.waveHeight * 0.7} t 0 -${cfg.waveHeight * 0.4}`}
                      fill="none"
                      stroke="#fbbf24"
                      strokeOpacity="0.55"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      className={`animate-evap-rise ${!isPlaying ? 'animation-paused' : ''}`}
                      style={{
                        animationDuration: cfg.duration,
                        animationDelay: `${idx * 0.3}s`,
                      }}
                    />
                  );
                });
              })()}

              {/* Roseires Dam Wall */}
              <polygon
                points="550,174 567,174 576,268 550,268"
                fill="#475569"
                stroke="#94a3b8"
                strokeWidth="1.2"
              />
              {spill[1] > 0.01 && (
                <path
                  d="M 550 180 Q 574 180 582 266"
                  fill="none"
                  stroke="#fb923c"
                  strokeWidth={Math.min(6, 2.5 + spill[1] * 0.7)}
                  strokeDasharray="7 5"
                  strokeLinecap="round"
                  className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                  style={{ animationDuration: '0.6s' }}
                />
              )}

              {/* Roseires Turbine Rotor */}
              <g transform="translate(566, 253)">
                <circle
                  cx="0"
                  cy="0"
                  r="11"
                  fill="#0f172a"
                  stroke={deadFlag[1] === 1 ? '#f43f5e' : '#f59e0b'}
                  strokeWidth="1.8"
                />
                {(() => {
                  const dur = turbineDuration(
                    powerMw[1],
                    roseires.max_power_mw,
                    deadFlag[1] === 1
                  );
                  return (
                    <g
                      className={
                        dur
                          ? `animate-turbine-spin ${!isPlaying ? 'animation-paused' : ''}`
                          : ''
                      }
                      style={dur ? { animationDuration: dur } : undefined}
                    >
                      <line
                        x1="-6.5"
                        y1="0"
                        x2="6.5"
                        y2="0"
                        stroke={deadFlag[1] === 1 ? '#f43f5e' : '#fbbf24'}
                        strokeWidth="1.8"
                      />
                      <line
                        x1="0"
                        y1="-6.5"
                        x2="0"
                        y2="6.5"
                        stroke={deadFlag[1] === 1 ? '#f43f5e' : '#fbbf24'}
                        strokeWidth="1.8"
                      />
                    </g>
                  );
                })()}
              </g>

              {/* Sudan Midstream Agricultural Off-take Branch */}
              <path
                d="M 505 268 L 505 322 L 478 340"
                fill="none"
                stroke="#10b981"
                strokeWidth="3.5"
                strokeOpacity="0.35"
              />
              <path
                d="M 505 268 L 505 322 L 478 340"
                fill="none"
                stroke="#34d399"
                strokeWidth="2.2"
                strokeDasharray="6 8"
                markerEnd={`url(#arrow-emerald-${uid})`}
                className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                style={{ animationDuration: flowDuration(offtakeBcm * 3) }}
              />
              <g transform="translate(362, 344)">
                <rect
                  x="0"
                  y="0"
                  width="160"
                  height="42"
                  rx="6"
                  fill="#0b1322"
                  stroke="#065f46"
                />
                <text
                  x="9"
                  y="15"
                  fill="#6ee7b7"
                  fontSize="9.5"
                  fontWeight="600"
                >
                  SUDAN AG OFF-TAKE
                </text>
                <text
                  x="9"
                  y="31"
                  fill="#f8fafc"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  {fmtNum(offtakeBcm, 2)} / {fmtNum(midstreamDemand, 2)} BCM
                </text>
              </g>

              {/* Roseires Telemetry Label Card */}
              <g transform="translate(422, 92)">
                <rect
                  x="0"
                  y="0"
                  width="162"
                  height="58"
                  rx="6"
                  fill="#0b1322"
                  fillOpacity="0.92"
                  stroke={deadFlag[1] === 1 ? '#f43f5e' : '#1e293b'}
                />
                <text x="9" y="16" fill="#e2e8f0" fontSize="11" fontWeight="700">
                  {roseires.name}
                </text>
                <text
                  x="153"
                  y="16"
                  textAnchor="end"
                  fill="#22d3ee"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmtNum(fillFrac[1] * 100, 0)}%
                </text>
                <text
                  x="9"
                  y="32"
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  S: <tspan fill="#f8fafc">{fmtNum(storage[1], 1)}</tspan>/
                  {roseires.capacity_bcm} BCM
                </text>
                <text
                  x="9"
                  y="47"
                  fill="#fbbf24"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {fmtNum(powerMw[1], 0)} MW
                </text>
                <text
                  x="153"
                  y="47"
                  textAnchor="end"
                  fill="#fdba74"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  E: {fmtNum(evap[1], 2)}
                </text>
              </g>
            </g>

            {/* =======================================================
                CHANNEL 2: ROSEIRES -> ASWAN + WHITE NILE / ATBARA TRIBUTARY
               ======================================================= */}
            <g>
              <path
                d="M 574 264 L 650 334 L 732 334"
                fill="none"
                stroke="#0284c7"
                strokeWidth={flowStroke(flow12)}
                strokeOpacity="0.32"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M 574 264 L 650 334 L 732 334"
                fill="none"
                stroke="#22d3ee"
                strokeWidth={Math.max(2, flowStroke(flow12) * 0.6)}
                strokeDasharray="10 14"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                style={{ animationDuration: flowDuration(flow12) }}
              />

              {/* White Nile & Atbara Tributary Inflow Converging Arrow */}
              <path
                d="M 664 214 Q 664 270 694 328"
                fill="none"
                stroke="#38bdf8"
                strokeWidth={Math.max(2.5, flowStroke(inflowWhiteAtbara) * 0.7)}
                strokeDasharray="8 10"
                strokeLinecap="round"
                markerEnd={`url(#arrow-cyan-${uid})`}
                className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                style={{ animationDuration: flowDuration(inflowWhiteAtbara) }}
              />
              <g transform="translate(602, 162)">
                <rect
                  x="0"
                  y="0"
                  width="126"
                  height="42"
                  rx="6"
                  fill="#0b1322"
                  stroke="#1e3a5f"
                />
                <text
                  x="63"
                  y="14"
                  textAnchor="middle"
                  fill="#7dd3fc"
                  fontSize="9"
                  fontWeight="600"
                >
                  WHITE NILE + ATBARA
                </text>
                <text
                  x="63"
                  y="30"
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  +{fmtNum(inflowWhiteAtbara, 2)} BCM/mo
                </text>
              </g>
            </g>

            {/* =======================================================
                RESERVOIR 2: HIGH ASWAN-CLASS (Wide Arid Desert Basin)
               ======================================================= */}
            <g>
              <polygon
                points="730,228 1016,228 1016,350 788,350"
                fill="#07101e"
                stroke="#334155"
                strokeWidth="1.2"
              />
              <g clipPath={`url(#clip-aswan-${uid})`}>
                <rect
                  x="728"
                  y={waterRect[2].y}
                  width="290"
                  height={Math.max(0, waterRect[2].h)}
                  fill={
                    deadFlag[2] === 1
                      ? `url(#water-trip-${uid})`
                      : `url(#water-desert-${uid})`
                  }
                  className="svg-water-fill"
                />
                <line
                  x1="728"
                  y1={waterRect[2].y}
                  x2="1018"
                  y2={waterRect[2].y}
                  stroke={deadFlag[2] === 1 ? '#fda4af' : '#38bdf8'}
                  strokeWidth="2"
                />
                <line
                  x1="728"
                  y1={waterRect[2].deadY}
                  x2="1018"
                  y2={waterRect[2].deadY}
                  stroke="#f43f5e"
                  strokeWidth="1.8"
                  strokeDasharray="6 4"
                />
              </g>

              {/* Dramatic Desert Heat Shimmer Evaporation Waves over Lake Nasser */}
              {(() => {
                const cfg = evapWaveConfig(evap[2], true);
                const startX = 766;
                const spacing = 224 / Math.max(1, cfg.count - 1);
                return Array.from({ length: cfg.count }, (_, idx) => {
                  const x = startX + idx * spacing;
                  const baseY = Math.min(335, waterRect[2].y - 5);
                  return (
                    <path
                      key={`ev2-${idx}`}
                      d={`M ${x} ${baseY} q -6 -${cfg.waveHeight * 0.35} 0 -${cfg.waveHeight * 0.7} t 0 -${cfg.waveHeight * 0.55}`}
                      fill="none"
                      stroke={evap[2] > 1.1 ? '#fb7185' : '#fb923c'}
                      strokeOpacity={Math.min(0.95, 0.45 + cfg.intensity * 0.5)}
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      className={`animate-evap-rise ${!isPlaying ? 'animation-paused' : ''}`}
                      style={{
                        animationDuration: cfg.duration,
                        animationDelay: `${(idx % 4) * 0.28}s`,
                      }}
                    />
                  );
                });
              })()}

              {/* High Aswan Dam Wall */}
              <polygon
                points="1016,222 1038,222 1052,350 1016,350"
                fill="#475569"
                stroke="#94a3b8"
                strokeWidth="1.2"
              />
              {spill[2] > 0.01 && (
                <path
                  d="M 1016 228 Q 1046 228 1056 346"
                  fill="none"
                  stroke="#fb923c"
                  strokeWidth={Math.min(7, 2.5 + spill[2] * 0.8)}
                  strokeDasharray="8 6"
                  strokeLinecap="round"
                  className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                  style={{ animationDuration: '0.55s' }}
                />
              )}

              {/* High Aswan Turbine Rotor */}
              <g transform="translate(1038, 332)">
                <circle
                  cx="0"
                  cy="0"
                  r="13"
                  fill="#0f172a"
                  stroke={deadFlag[2] === 1 ? '#f43f5e' : '#f59e0b'}
                  strokeWidth="2"
                />
                {(() => {
                  const dur = turbineDuration(
                    powerMw[2],
                    aswan.max_power_mw,
                    deadFlag[2] === 1
                  );
                  return (
                    <g
                      className={
                        dur
                          ? `animate-turbine-spin ${!isPlaying ? 'animation-paused' : ''}`
                          : ''
                      }
                      style={dur ? { animationDuration: dur } : undefined}
                    >
                      <line
                        x1="-8"
                        y1="0"
                        x2="8"
                        y2="0"
                        stroke={deadFlag[2] === 1 ? '#f43f5e' : '#fbbf24'}
                        strokeWidth="2"
                      />
                      <line
                        x1="0"
                        y1="-8"
                        x2="0"
                        y2="8"
                        stroke={deadFlag[2] === 1 ? '#f43f5e' : '#fbbf24'}
                        strokeWidth="2"
                      />
                      <circle
                        cx="0"
                        cy="0"
                        r="2.5"
                        fill={deadFlag[2] === 1 ? '#f43f5e' : '#f59e0b'}
                      />
                    </g>
                  );
                })()}
              </g>

              {/* High Aswan Dead-Pool Warning Badge */}
              {deadFlag[2] === 1 && (
                <g
                  transform="translate(822, 266)"
                  className="animate-deadpool-pulse"
                >
                  <rect
                    x="0"
                    y="0"
                    width="136"
                    height="26"
                    rx="4"
                    fill="#881337"
                    stroke="#fb7185"
                    strokeWidth="1.5"
                  />
                  <text
                    x="68"
                    y="17"
                    textAnchor="middle"
                    fill="#ffe4e6"
                    fontSize="10.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    DEAD POOL · TRIP
                  </text>
                </g>
              )}

              {/* High Aswan Telemetry Label Card */}
              <g transform="translate(768, 92)">
                <rect
                  x="0"
                  y="0"
                  width="238"
                  height="64"
                  rx="6"
                  fill="#0b1322"
                  fillOpacity="0.94"
                  stroke={deadFlag[2] === 1 ? '#f43f5e' : '#7c2d12'}
                />
                <text x="10" y="17" fill="#e2e8f0" fontSize="11.5" fontWeight="700">
                  {aswan.name} (Arid Basin)
                </text>
                <text
                  x="228"
                  y="17"
                  textAnchor="end"
                  fill="#22d3ee"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmtNum(fillFrac[2] * 100, 0)}% full
                </text>
                <text
                  x="10"
                  y="35"
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  S: <tspan fill="#f8fafc">{fmtNum(storage[2], 1)}</tspan>/
                  {aswan.capacity_bcm} BCM
                </text>
                <text
                  x="10"
                  y="52"
                  fill="#fbbf24"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {fmtNum(powerMw[2], 0)} MW
                </text>
                <text
                  x="228"
                  y="52"
                  textAnchor="end"
                  fill="#fb923c"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  Evap: {fmtNum(evap[2], 2)} BCM/mo
                </text>
              </g>
            </g>

            {/* =======================================================
                EGYPT DOWNSTREAM IRRIGATION CANAL
               ======================================================= */}
            <g>
              <path
                d="M 1052 346 L 1178 364"
                fill="none"
                stroke={irrDeficit > 0.01 ? '#f43f5e' : '#10b981'}
                strokeWidth={flowStroke(flowOut)}
                strokeOpacity="0.32"
                strokeLinecap="round"
              />
              <path
                d="M 1052 346 L 1178 364"
                fill="none"
                stroke={irrDeficit > 0.01 ? '#fb7185' : '#34d399'}
                strokeWidth={Math.max(2, flowStroke(flowOut) * 0.6)}
                strokeDasharray="9 12"
                strokeLinecap="round"
                markerEnd={`url(#arrow-emerald-${uid})`}
                className={`animate-river-flow ${!isPlaying ? 'animation-paused' : ''}`}
                style={{ animationDuration: flowDuration(flowOut) }}
              />
              <g transform="translate(1056, 250)">
                <rect
                  x="0"
                  y="0"
                  width="132"
                  height="76"
                  rx="6"
                  fill="#0b1322"
                  stroke={irrDeficit > 0.01 ? '#f43f5e' : '#065f46'}
                  strokeWidth="1.4"
                />
                <text
                  x="9"
                  y="16"
                  fill={irrDeficit > 0.01 ? '#fda4af' : '#6ee7b7'}
                  fontSize="9.5"
                  fontWeight="700"
                >
                  EGYPT IRRIGATION
                </text>
                <text
                  x="9"
                  y="33"
                  fill="#f8fafc"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  {fmtNum(irrDelivered, 2)} / {fmtNum(downstreamDemand, 2)}
                </text>
                <text
                  x="9"
                  y="46"
                  fill="#94a3b8"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  BCM/mo ({fmtNum(irrFulfillmentPct, 1)}%)
                </text>
                {/* Mini fulfillment bar */}
                <rect
                  x="9"
                  y="54"
                  width="114"
                  height="7"
                  rx="3.5"
                  fill="#1e293b"
                />
                <rect
                  x="9"
                  y="54"
                  width={Math.max(0, (114 * irrFulfillmentPct) / 100)}
                  height="7"
                  rx="3.5"
                  fill={irrDeficit > 0.01 ? '#f43f5e' : '#10b981'}
                />
              </g>
            </g>

            {/* Legend strip at bottom of SVG */}
            <g transform="translate(26, 405)">
              <line
                x1="0"
                y1="10"
                x2="24"
                y2="10"
                stroke="#f43f5e"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
              <text x="30" y="13" fill="#94a3b8" fontSize="10">
                Dead-Pool Sill (Turbine Cutoff)
              </text>

              <line
                x1="215"
                y1="10"
                x2="239"
                y2="10"
                stroke="#fb923c"
                strokeWidth="2.5"
                strokeDasharray="5 4"
              />
              <text x="245" y="13" fill="#94a3b8" fontSize="10">
                Spillway Overflow & Desert Evap Shimmer
              </text>

              <circle cx="485" cy="10" r="5" fill="none" stroke="#f59e0b" strokeWidth="1.8" />
              <text x="496" y="13" fill="#94a3b8" fontSize="10">
                Turbine Load (Spin Speed ∝ MW)
              </text>
            </g>
          </svg>
        </div>

        {/* Live Downstream Irrigation Fulfillment & Shortage Alert Bar */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-800 bg-[#0b1220] px-4 py-3 md:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs">
            <span className="text-slate-400">Downstream Fulfillment</span>
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span
                className={`font-bold ${
                  irrDeficit > 0.01 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {fmtNum(irrFulfillmentPct, 1)}%
              </span>
              <span className="text-slate-400">
                ({fmtNum(irrDelivered, 2)} / {fmtNum(downstreamDemand, 2)} BCM)
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs">
            <span className="text-slate-400">Active Storage Shift (GERD / Aswan)</span>
            <span className="font-mono font-semibold text-cyan-300 tabular-nums">
              {fmtNum(fillFrac[0] * 100, 0)}% / {fmtNum(fillFrac[2] * 100, 0)}%
            </span>
          </div>

          <div
            className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
              irrDeficit > 0.01 || deadFlag.some((f) => f === 1)
                ? 'border-rose-500/50 bg-rose-950/35 text-rose-200'
                : 'border-emerald-500/30 bg-emerald-950/20 text-emerald-300'
            }`}
          >
            {irrDeficit > 0.01 ? (
              <>
                <span className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                  SHORTAGE ALERT
                </span>
                <span className="font-mono font-bold tabular-nums">
                  −{fmtNum(irrDeficit, 2)} BCM deficit
                </span>
              </>
            ) : deadFlag.some((f) => f === 1) ? (
              <>
                <span className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                  DEAD-POOL BREACH
                </span>
                <span className="font-mono font-bold">Turbine Trip Active</span>
              </>
            ) : (
              <>
                <span className="font-medium">System Status</span>
                <span className="font-mono font-semibold">
                  Nominal · 0 Deficit
                </span>
              </>
            )}
          </div>
        </div>

        {/* Timeline Player Controls */}
        <div className="border-t border-slate-800 bg-[#0f172a] px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Play/Pause (No aria-pressed since accessible label toggles Play <-> Pause per WCAG/motion guide) */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePlay}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/60 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onMonthChange(Math.max(0, t - 1))}
                aria-label="Previous month"
                className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() =>
                  onMonthChange(Math.min(metadata.horizon_months - 1, t + 1))
                }
                aria-label="Next month"
                className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onMonthChange(0)}
                aria-label="Reset to month 1"
                className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Speed Selector */}
            <div
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#080d16] p-0.5"
              role="group"
              aria-label="Playback speed"
            >
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSpeedChange(s)}
                  aria-pressed={speed === s}
                  className={`rounded-md px-2 py-1 font-mono text-xs tabular-nums transition-colors ${
                    speed === s
                      ? 'bg-cyan-500/20 font-semibold text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>

            {/* Month Scrubber Slider */}
            <div className="flex min-w-[200px] flex-1 items-center gap-3">
              <label
                htmlFor="month-scrubber"
                className="sr-only"
              >
                Simulation month timeline scrubber
              </label>
              <input
                id="month-scrubber"
                type="range"
                min={0}
                max={metadata.horizon_months - 1}
                value={t}
                onChange={(e) => onMonthChange(Number(e.target.value))}
                style={{ '--progress': `${progressPct}%` } as React.CSSProperties}
                className="nexus-scrubber h-2 w-full"
              />
              <span className="shrink-0 font-mono text-xs text-slate-300 tabular-nums">
                {monthLabel}
              </span>
            </div>

            {/* Quick-Jump Stress Window Pills */}
            {scenarioMeta.regime_bands.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {scenarioMeta.regime_bands.map((band) => (
                  <button
                    key={band.label}
                    type="button"
                    onClick={() => onMonthChange(band.start_month)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      band.type === 'drought'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                        : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
                    }`}
                  >
                    Jump: {band.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Synchronized 240-Month Recharts Hydrograph */}
      <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Synchronized 240-Month Basin Hydrograph
            </h2>
            <p className="text-xs text-slate-400">
              Storage trajectories (BCM), basin inflow, and monthly irrigation
              deficit — click any month to scrub the cascade playhead.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
              GERD Storage
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              High Aswan Storage
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-400/50" />
              Basin Inflow
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
              Irrigation Deficit
            </span>
          </div>
        </div>

        <div className="h-[270px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
              onClick={(state) => {
                if (
                  state &&
                  typeof state.activeTooltipIndex === 'number' &&
                  state.activeTooltipIndex >= 0
                ) {
                  onMonthChange(state.activeTooltipIndex);
                }
              }}
            >
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                interval={23}
              />
              <YAxis
                yAxisId="storage"
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                domain={[0, 170]}
                label={{
                  value: 'Storage (BCM)',
                  angle: -90,
                  position: 'insideLeft',
                  fill: '#94a3b8',
                  fontSize: 11,
                  offset: 10,
                }}
              />
              <YAxis
                yAxisId="flux"
                orientation="right"
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                domain={[0, 32]}
                label={{
                  value: 'Inflow / Deficit (BCM/mo)',
                  angle: 90,
                  position: 'insideRight',
                  fill: '#94a3b8',
                  fontSize: 11,
                  offset: 10,
                }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0b1220',
                  border: '1px solid #334155',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontFamily: 'JetBrains Mono, monospace',
                }}
                labelStyle={{ color: '#e2e8f0', fontWeight: 700 }}
              />

              {/* Regime Bands Shading */}
              {scenarioMeta.regime_bands.map((band) => (
                <ReferenceArea
                  key={band.label}
                  yAxisId="storage"
                  x1={metadata.months_labels[band.start_month]}
                  x2={metadata.months_labels[band.end_month]}
                  fill={band.type === 'drought' ? '#f43f5e' : '#06b6d4'}
                  fillOpacity={band.type === 'drought' ? 0.13 : 0.1}
                  label={{
                    value: band.label,
                    position: 'insideTop',
                    fill: band.type === 'drought' ? '#fda4af' : '#67e8f9',
                    fontSize: 10,
                  }}
                />
              ))}

              {/* Basin Inflow */}
              <Area
                yAxisId="flux"
                type="monotone"
                dataKey="totalInflow"
                name="Basin Inflow (BCM/mo)"
                fill="#38bdf8"
                fillOpacity={0.18}
                stroke="#38bdf8"
                strokeOpacity={0.55}
                strokeWidth={1.2}
                isAnimationActive={false}
              />

              {/* Monthly Irrigation Deficit */}
              <Bar
                yAxisId="flux"
                dataKey="deficit"
                name="Irrigation Deficit (BCM)"
                fill="#f43f5e"
                barSize={4}
                isAnimationActive={false}
              />

              {/* GERD & High Aswan Storage */}
              <Line
                yAxisId="storage"
                type="monotone"
                dataKey="aswanStorage"
                name="High Aswan Storage (BCM)"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                yAxisId="storage"
                type="monotone"
                dataKey="gerdStorage"
                name="GERD Storage (BCM)"
                stroke="#06b6d4"
                strokeWidth={2.2}
                dot={false}
                isAnimationActive={false}
              />

              {/* Active Playhead Line */}
              <ReferenceLine
                yAxisId="storage"
                x={monthLabel}
                stroke="#f8fafc"
                strokeWidth={2}
                strokeDasharray="3 3"
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
