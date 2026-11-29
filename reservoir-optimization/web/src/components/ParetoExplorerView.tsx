import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  MousePointerClick,
  Sparkles,
} from 'lucide-react';
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type {
  PolicyRecord,
  ScenarioKey,
  SimulationMetadata,
} from '../types';
import {
  evapColorScale,
  fmtNum,
  SCENARIO_SHORT_LABELS,
  solverLabel,
  solverShortLabel,
} from '../utils/format';

interface ParetoExplorerViewProps {
  metadata: SimulationMetadata;
  scenarioKey: ScenarioKey;
  policies: PolicyRecord[];
  selectedPolicy: PolicyRecord;
  baselinePolicy: PolicyRecord;
  onSelectPolicy: (id: string) => void;
  onJumpToCascade: () => void;
}

type PlotMode = 'active' | 'mean';

interface ScatterDatum {
  id: string;
  name: string;
  role: PolicyRecord['role'];
  featured_key: PolicyRecord['featured_key'];
  solver: PolicyRecord['solver'];
  strictly_dominates_baseline_md: boolean;
  deficitPct: number;
  twh: number;
  evapBcm: number;
  deadPoolMonths: number;
  evapSavedBcm: number;
  fillColor: string;
  isSelected: boolean;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ScatterDatum }>;
  modeLabel: string;
}

function ParetoTooltip({ active, payload, modeLabel }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;
  return (
    <div className="min-w-[240px] rounded-lg border border-slate-700 bg-[#0b1220]/96 p-3 text-xs shadow-xl backdrop-blur-sm">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2">
        <div>
          <div className="font-semibold text-slate-100">{d.name}</div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400">
            {solverLabel(d.solver)} · {modeLabel}
          </div>
        </div>
        {d.role === 'baseline' ? (
          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
            Dominated
          </span>
        ) : d.strictly_dominates_baseline_md ? (
          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
            Dominates MD
          </span>
        ) : (
          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
            Pareto
          </span>
        )}
      </div>

      <dl className="mt-2 space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-4">
          <dt className="text-slate-400">Hydropower:</dt>
          <dd className="font-semibold text-amber-300">
            {fmtNum(d.twh, 1)} TWh
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate-400">Irrigation Deficit:</dt>
          <dd
            className={
              d.deficitPct > 2 ? 'text-rose-400' : 'text-emerald-400'
            }
          >
            {fmtNum(d.deficitPct, 2)}%
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate-400">Basin Evaporation:</dt>
          <dd className="text-cyan-300">{fmtNum(d.evapBcm, 1)} BCM</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate-400">Dead-Pool Breaches:</dt>
          <dd
            className={
              d.deadPoolMonths > 0
                ? 'font-bold text-rose-400'
                : 'text-emerald-400'
            }
          >
            {fmtNum(d.deadPoolMonths, d.deadPoolMonths % 1 === 0 ? 0 : 1)} mo
          </dd>
        </div>
      </dl>

      <div className="mt-2 border-t border-slate-800 pt-1.5 text-[11px] text-cyan-300">
        Click point to activate across dashboard
      </div>
    </div>
  );
}

interface CustomPointProps {
  cx?: number;
  cy?: number;
  payload?: ScatterDatum;
  onSelect: (id: string) => void;
}

function ParetoPointShape({ cx, cy, payload, onSelect }: CustomPointProps) {
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
    return null;
  }

  const isBase = payload.role === 'baseline';
  const isFeatured = payload.role === 'featured';
  const isSelected = payload.isSelected;

  const shortTag =
    payload.featured_key === 'cooperative_balanced'
      ? 'Balanced'
      : payload.featured_key === 'energy_first'
        ? 'Energy-First'
        : payload.featured_key === 'drought_shield'
          ? 'Drought-Shield'
          : isBase
            ? 'Static Baseline'
            : null;

  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onSelect(payload.id);
      }}
      style={{ cursor: 'pointer' }}
    >
      {/* Active selection halo */}
      {isSelected && (
        <circle
          cx={cx}
          cy={cy}
          r={isBase ? 15 : 14}
          fill="none"
          stroke="#22d3ee"
          strokeWidth={2.2}
          strokeDasharray="3 2"
        />
      )}

      {/* Featured ring */}
      {isFeatured && !isSelected && (
        <circle
          cx={cx}
          cy={cy}
          r={11.5}
          fill="none"
          stroke="#f8fafc"
          strokeOpacity={0.75}
          strokeWidth={1.6}
        />
      )}

      {isBase ? (
        /* Distinct Rose Diamond + X for dominated Static Baseline */
        <g>
          <polygon
            points={`${cx},${cy - 9} ${cx + 9},${cy} ${cx},${cy + 9} ${cx - 9},${cy}`}
            fill="#881337"
            stroke="#fb7185"
            strokeWidth={2}
          />
          <line
            x1={cx - 4}
            y1={cy - 4}
            x2={cx + 4}
            y2={cy + 4}
            stroke="#ffe4e6"
            strokeWidth={1.8}
          />
          <line
            x1={cx + 4}
            y1={cy - 4}
            x2={cx - 4}
            y2={cy + 4}
            stroke="#ffe4e6"
            strokeWidth={1.8}
          />
        </g>
      ) : payload.solver === 'de_sa' ? (
        /* Rounded Square for MO-DE/SA provenance */
        <rect
          x={cx - (isFeatured ? 7 : 5.5)}
          y={cy - (isFeatured ? 7 : 5.5)}
          width={isFeatured ? 14 : 11}
          height={isFeatured ? 14 : 11}
          rx={2.5}
          fill={payload.fillColor}
          stroke={isSelected ? '#ffffff' : '#0f172a'}
          strokeWidth={isSelected ? 2 : 1.3}
        />
      ) : (
        /* Circle for NSGA-II provenance */
        <circle
          cx={cx}
          cy={cy}
          r={isFeatured ? 7.5 : 6}
          fill={payload.fillColor}
          stroke={isSelected ? '#ffffff' : '#0f172a'}
          strokeWidth={isSelected ? 2 : 1.3}
        />
      )}

      {/* Clean label pill for featured policies + baseline */}
      {shortTag && (
        <text
          x={cx + (isBase ? 13 : 12)}
          y={cy + (payload.featured_key === 'cooperative_balanced' ? -10 : 4)}
          fill={isBase ? '#fda4af' : '#f8fafc'}
          fontSize="11"
          fontWeight="600"
          fontFamily="Inter, sans-serif"
          style={{ pointerEvents: 'none' }}
        >
          {shortTag}
        </text>
      )}
    </g>
  );
}

export function ParetoExplorerView({
  metadata,
  scenarioKey,
  policies,
  selectedPolicy,
  baselinePolicy,
  onSelectPolicy,
  onJumpToCascade,
}: ParetoExplorerViewProps) {
  const [plotMode, setPlotMode] = useState<PlotMode>('active');

  const modeLabel =
    plotMode === 'active'
      ? SCENARIO_SHORT_LABELS[scenarioKey]
      : '3-Scenario Mean';

  const { points, evapMin, evapMax, xMax, yMin, yMax } = useMemo(() => {
    const raw = policies.map((p) => {
      const m =
        plotMode === 'active'
          ? {
              deficitPct: p.scenarios[scenarioKey].summary.irrigation_deficit_pct,
              twh: p.scenarios[scenarioKey].summary.total_twh,
              evapBcm: p.scenarios[scenarioKey].summary.total_evap_bcm,
              deadPoolMonths: p.scenarios[scenarioKey].summary.dead_pool_months,
              evapSavedBcm:
                p.scenarios[scenarioKey].summary.evap_saved_vs_baseline_bcm,
            }
          : {
              deficitPct: p.mean_metrics.irrigation_deficit_pct,
              twh: p.mean_metrics.total_twh,
              evapBcm: p.mean_metrics.total_evap_bcm,
              deadPoolMonths: p.mean_metrics.dead_pool_months,
              evapSavedBcm:
                baselinePolicy.mean_metrics.total_evap_bcm -
                p.mean_metrics.total_evap_bcm,
            };
      return { p, m };
    });

    const evaps = raw.map((r) => r.m.evapBcm);
    const eMin = Math.min(...evaps);
    const eMax = Math.max(...evaps);

    const xs = raw.map((r) => r.m.deficitPct);
    const ys = raw.map((r) => r.m.twh);

    const pts: ScatterDatum[] = raw.map(({ p, m }) => ({
      id: p.id,
      name: p.name,
      role: p.role,
      featured_key: p.featured_key,
      solver: p.solver,
      strictly_dominates_baseline_md: p.strictly_dominates_baseline_md,
      deficitPct: Number(m.deficitPct.toFixed(3)),
      twh: Number(m.twh.toFixed(2)),
      evapBcm: Number(m.evapBcm.toFixed(2)),
      deadPoolMonths: m.deadPoolMonths,
      evapSavedBcm: Number(m.evapSavedBcm.toFixed(2)),
      fillColor: evapColorScale(m.evapBcm, eMin, eMax),
      isSelected: p.id === selectedPolicy.id,
    }));

    return {
      points: pts,
      evapMin: eMin,
      evapMax: eMax,
      xMax: Math.max(0.5, Math.ceil((Math.max(...xs) + 0.4) * 2) / 2),
      yMin: Math.floor((Math.min(...ys) - 20) / 10) * 10,
      yMax: Math.ceil((Math.max(...ys) + 15) / 10) * 10,
    };
  }, [policies, plotMode, scenarioKey, selectedPolicy.id, baselinePolicy]);

  const paretoCount = policies.filter((p) => p.is_pareto).length;
  const nsgaCount = policies.filter((p) => p.solver === 'nsga2').length;
  const desaCount = policies.filter((p) => p.solver === 'de_sa').length;

  const selPoint = points.find((pt) => pt.id === selectedPolicy.id);

  return (
    <div className="space-y-4">
      {/* Selected Policy Callout Banner + Jump to Cascade Action */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/35 bg-gradient-to-r from-cyan-950/35 via-[#0f172a] to-[#0f172a] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-100">
                Active Selection: {selectedPolicy.name}
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                {solverLabel(selectedPolicy.solver)}
              </span>
              {selectedPolicy.strictly_dominates_baseline_md && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  Strictly Dominates Baseline (Mega-Drought)
                </span>
              )}
            </div>
            {selPoint && (
              <p className="mt-0.5 font-mono text-xs text-slate-300 tabular-nums">
                {modeLabel}: {fmtNum(selPoint.twh, 1)} TWh ·{' '}
                {fmtNum(selPoint.deficitPct, 2)}% deficit ·{' '}
                {fmtNum(selPoint.evapBcm, 1)} BCM evap ·{' '}
                {fmtNum(selPoint.deadPoolMonths, 0)} dead-pool mo
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onJumpToCascade}
          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/70 bg-cyan-500/20 px-3.5 py-2 text-xs font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/30"
        >
          <span>Animate Policy in Cascade View</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Main Pareto ScatterChart Card */}
      <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Multi-Objective Pareto Frontier ({paretoCount} Verified Policies +
              Static Baseline)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Upper-left is optimal (higher hydropower, lower irrigation
              deficit). Color encodes Basin Evaporation Loss (BCM). Click any
              point to load it across all views.
            </p>
          </div>

          {/* Active Scenario vs 3-Scenario Mean Toggle */}
          <div
            className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-[#080d16] p-1"
            role="group"
            aria-label="Pareto objective aggregation mode"
          >
            <button
              type="button"
              onClick={() => setPlotMode('active')}
              aria-pressed={plotMode === 'active'}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                plotMode === 'active'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Active: {SCENARIO_SHORT_LABELS[scenarioKey]}
            </button>
            <button
              type="button"
              onClick={() => setPlotMode('mean')}
              aria-pressed={plotMode === 'mean'}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                plotMode === 'mean'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              3-Scenario Mean
            </button>
          </div>
        </div>

        {/* Visual Provenance & Continuous Evaporation Color Scale Legend */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0b1220] px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm bg-cyan-400" />
              MO-DE/SA ({desaCount} exported)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-full bg-cyan-400" />
              NSGA-II ({nsgaCount} exported)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rotate-45 border border-rose-400 bg-rose-900" />
              Static Baseline (Dominated)
            </span>
            <span className="flex items-center gap-1.5 text-slate-400">
              <MousePointerClick className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              Click any point to select
            </span>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            <span className="text-slate-400">Evap:</span>
            <span className="text-emerald-400">{fmtNum(evapMin, 0)}</span>
            <div
              className="h-2.5 w-28 rounded-full"
              style={{
                background:
                  'linear-gradient(to right, #10b981, #06b6d4, #f59e0b, #f43f5e)',
              }}
              aria-label={`Evaporation color scale from ${fmtNum(evapMin, 1)} to ${fmtNum(evapMax, 1)} BCM`}
            />
            <span className="text-rose-400">{fmtNum(evapMax, 0)} BCM</span>
          </div>
        </div>

        <div className="h-[420px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart
              margin={{ top: 20, right: 90, bottom: 26, left: 16 }}
            >
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey="deficitPct"
                name="Irrigation Deficit"
                unit="%"
                domain={[0, xMax]}
                padding={{ left: 16, right: 16 }}
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                label={{
                  value: `Downstream Irrigation Deficit (%) — Lower is Better (${modeLabel})`,
                  position: 'bottom',
                  offset: 8,
                  fill: '#94a3b8',
                  fontSize: 12,
                }}
              />
              <YAxis
                type="number"
                dataKey="twh"
                name="Total Hydropower"
                unit=" TWh"
                domain={[yMin, yMax]}
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                width={74}
                label={{
                  value: 'Total Hydropower (TWh) — Higher is Better',
                  angle: -90,
                  position: 'insideLeft',
                  offset: -2,
                  fill: '#94a3b8',
                  fontSize: 12,
                }}
              />
              <ZAxis range={[120, 120]} />
              <Tooltip
                cursor={{ stroke: '#475569', strokeDasharray: '3 3' }}
                content={<ParetoTooltip modeLabel={modeLabel} />}
              />
              <Scatter
                name="Verified Policies"
                data={points}
                isAnimationActive={false}
                shape={(props: unknown) => {
                  const p = props as {
                    cx?: number;
                    cy?: number;
                    payload?: ScatterDatum;
                  };
                  return (
                    <ParetoPointShape
                      cx={p.cx}
                      cy={p.cy}
                      payload={p.payload}
                      onSelect={onSelectPolicy}
                    />
                  );
                }}
              />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Keyboard-Accessible Policy Roster Grid (All 21 Verified Policies) */}
      <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              All {policies.length} Exported Verified Policies ({modeLabel})
            </h3>
            <p className="text-xs text-slate-400">
              Select any Pareto-optimal controller discovered by competing{' '}
              <code>pymoo</code> NSGA-II (
              {metadata.solver_stats.merged_from_nsga2} merged) & MO-DE/SA (
              {metadata.solver_stats.merged_from_de_sa} merged) solvers.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {points.map((pt) => (
            <button
              key={pt.id}
              type="button"
              onClick={() => onSelectPolicy(pt.id)}
              aria-pressed={pt.isSelected}
              className={`rounded-lg border p-2.5 text-left transition-colors ${
                pt.isSelected
                  ? 'border-cyan-400/80 bg-cyan-950/35'
                  : pt.role === 'baseline'
                    ? 'border-rose-500/35 bg-rose-950/15 hover:border-rose-400/60'
                    : 'border-slate-800 bg-[#0b1220] hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 truncate">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        pt.role === 'baseline' ? '#f43f5e' : pt.fillColor,
                    }}
                  />
                  <span className="truncate text-xs font-semibold text-slate-100">
                    {pt.name}
                  </span>
                </div>
                <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                  {solverShortLabel(pt.solver)}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-amber-300">{fmtNum(pt.twh, 1)} TWh</span>
                <span
                  className={
                    pt.deficitPct > 2 ? 'text-rose-400' : 'text-emerald-400'
                  }
                >
                  {fmtNum(pt.deficitPct, 2)}% def
                </span>
                <span className="text-cyan-300">{fmtNum(pt.evapBcm, 0)} BCM</span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
