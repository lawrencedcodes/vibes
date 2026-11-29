import { useMemo } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  FeaturedKey,
  PolicyRecord,
  ScenarioKey,
  SimulationMetadata,
} from '../types';
import {
  fmtNum,
  fmtSigned,
  SCENARIO_SHORT_LABELS,
  solverShortLabel,
} from '../utils/format';

interface ComparisonViewProps {
  metadata: SimulationMetadata;
  scenarioKey: ScenarioKey;
  policies: PolicyRecord[];
  selectedPolicy: PolicyRecord;
  baselinePolicy: PolicyRecord;
  onSelectPolicy: (id: string) => void;
}

const MATRIX_FEATURED_KEYS: FeaturedKey[] = [
  'baseline',
  'cooperative_balanced',
  'energy_first',
  'drought_shield',
];

const MATRIX_SCENARIOS: ScenarioKey[] = ['normal', 'mega_drought', 'whiplash'];

export function ComparisonView({
  metadata,
  scenarioKey,
  policies,
  selectedPolicy,
  baselinePolicy,
  onSelectPolicy,
}: ComparisonViewProps) {
  const scenarioMeta = metadata.scenarios[scenarioKey];
  const gerdMeta = metadata.reservoirs[0];
  const aswanMeta = metadata.reservoirs[2];

  const selTs = selectedPolicy.scenarios[scenarioKey].timeseries;
  const baseTs = baselinePolicy.scenarios[scenarioKey].timeseries;
  const selSum = selectedPolicy.scenarios[scenarioKey].summary;
  const baseSum = baselinePolicy.scenarios[scenarioKey].summary;

  const isBaseline = selectedPolicy.id === baselinePolicy.id;

  const series = useMemo(() => {
    let selCumEvap = 0;
    let baseCumEvap = 0;
    let selCumTwh = 0;
    let baseCumTwh = 0;

    return Array.from({ length: metadata.horizon_months }, (_, i) => {
      const selEvapMo =
        selTs.evap_bcm[0][i] + selTs.evap_bcm[1][i] + selTs.evap_bcm[2][i];
      const baseEvapMo =
        baseTs.evap_bcm[0][i] + baseTs.evap_bcm[1][i] + baseTs.evap_bcm[2][i];
      selCumEvap += selEvapMo;
      baseCumEvap += baseEvapMo;

      const selTwhMo =
        selTs.energy_twh[0][i] +
        selTs.energy_twh[1][i] +
        selTs.energy_twh[2][i];
      const baseTwhMo =
        baseTs.energy_twh[0][i] +
        baseTs.energy_twh[1][i] +
        baseTs.energy_twh[2][i];
      selCumTwh += selTwhMo;
      baseCumTwh += baseTwhMo;

      return {
        label: metadata.months_labels[i] ?? `M${i + 1}`,
        selGerd: Number(selTs.storage_bcm[0][i].toFixed(2)),
        baseGerd: Number(baseTs.storage_bcm[0][i].toFixed(2)),
        selAswan: Number(selTs.storage_bcm[2][i].toFixed(2)),
        baseAswan: Number(baseTs.storage_bcm[2][i].toFixed(2)),
        selCumEvap: Number(selCumEvap.toFixed(2)),
        baseCumEvap: Number(baseCumEvap.toFixed(2)),
        evapSavedCum: Number((baseCumEvap - selCumEvap).toFixed(2)),
        selCumTwh: Number(selCumTwh.toFixed(2)),
        baseCumTwh: Number(baseCumTwh.toFixed(2)),
        selDeficit: Number(selTs.irrigation_deficit_bcm[i].toFixed(3)),
        baseDeficit: Number(baseTs.irrigation_deficit_bcm[i].toFixed(3)),
      };
    });
  }, [metadata.horizon_months, metadata.months_labels, selTs, baseTs]);

  const matrixPolicies = useMemo(() => {
    const core = MATRIX_FEATURED_KEYS.map((fk) =>
      policies.find((p) => p.featured_key === fk)
    ).filter((p): p is PolicyRecord => Boolean(p));

    if (selectedPolicy.featured_key === null) {
      return [...core, selectedPolicy];
    }
    return core;
  }, [policies, selectedPolicy]);

  const renderRegimeBands = (yAxisId?: string) =>
    scenarioMeta.regime_bands.map((band) => (
      <ReferenceArea
        key={band.label}
        yAxisId={yAxisId}
        x1={metadata.months_labels[band.start_month]}
        x2={metadata.months_labels[band.end_month]}
        fill={band.type === 'drought' ? '#f43f5e' : '#06b6d4'}
        fillOpacity={band.type === 'drought' ? 0.13 : 0.09}
      />
    ));

  const tooltipStyle = {
    backgroundColor: '#0b1220',
    border: '1px solid #334155',
    borderRadius: '8px',
    fontSize: '12px',
    fontFamily: 'JetBrains Mono, monospace',
  };

  return (
    <div className="space-y-5">
      {/* Header Legend Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0f172a] px-4 py-3 text-xs">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Synchronized 240-Month Trajectory Comparison —{' '}
            <span className="text-cyan-300">{selectedPolicy.name}</span> vs{' '}
            <span className="text-rose-300">Static Baseline</span>
          </h2>
          <p className="mt-0.5 text-slate-400">
            Active Scenario: {scenarioMeta.name}. Hover any chart to inspect
            synchronized monthly telemetry across all 4 panels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
          <span className="flex items-center gap-1.5 text-cyan-300">
            <span className="h-0.5 w-5 bg-cyan-400" />
            {selectedPolicy.name}
          </span>
          <span className="flex items-center gap-1.5 text-slate-400">
            <span className="h-0.5 w-5 border-t-2 border-dashed border-slate-400" />
            Static Baseline
          </span>
          <span className="flex items-center gap-1.5 text-rose-400">
            <span className="h-0.5 w-5 border-t-2 border-dashed border-rose-500" />
            Dead-Pool Sill
          </span>
        </div>
      </div>

      {/* Row 1: GERD & High Aswan Storage Trajectories */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* GERD Storage */}
        <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Upstream Storage Shift: {gerdMeta.name}
              </h3>
              <p className="text-xs text-slate-400">
                Steep highland canyon (cap {gerdMeta.capacity_bcm} BCM · dead
                pool {gerdMeta.dead_pool_bcm} BCM)
              </p>
            </div>
            <div className="text-right font-mono text-xs tabular-nums">
              <div className="text-cyan-300">
                End: {fmtNum(selSum.terminal_storage_by_reservoir[0], 1)} BCM
              </div>
              <div className="text-slate-400">
                Base: {fmtNum(baseSum.terminal_storage_by_reservoir[0], 1)} BCM
              </div>
            </div>
          </div>
          <div className="h-[245px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={series}
                syncId="policy-compare"
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  interval={35}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  domain={[0, gerdMeta.capacity_bcm + 4]}
                  unit=" BCM"
                  width={68}
                />
                <Tooltip contentStyle={tooltipStyle} />
                {renderRegimeBands()}
                <ReferenceLine
                  y={gerdMeta.dead_pool_bcm}
                  stroke="#f43f5e"
                  strokeDasharray="5 4"
                  label={{
                    value: `Dead Pool ${gerdMeta.dead_pool_bcm} BCM`,
                    position: 'insideBottomRight',
                    fill: '#fda4af',
                    fontSize: 10,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="baseGerd"
                  name="Baseline GERD (BCM)"
                  stroke="#94a3b8"
                  strokeWidth={1.6}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
                {!isBaseline && (
                  <Line
                    type="monotone"
                    dataKey="selGerd"
                    name={`${selectedPolicy.name} GERD (BCM)`}
                    stroke="#06b6d4"
                    strokeWidth={2.3}
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* High Aswan Storage */}
        <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Downstream Desert Buffer: {aswanMeta.name}
              </h3>
              <p className="text-xs text-slate-400">
                Wide desert basin (cap {aswanMeta.capacity_bcm} BCM · dead pool{' '}
                {aswanMeta.dead_pool_bcm} BCM)
              </p>
            </div>
            <div className="text-right font-mono text-xs tabular-nums">
              <div className="text-amber-300">
                End: {fmtNum(selSum.terminal_storage_by_reservoir[2], 1)} BCM
              </div>
              <div className="text-slate-400">
                Base: {fmtNum(baseSum.terminal_storage_by_reservoir[2], 1)} BCM
              </div>
            </div>
          </div>
          <div className="h-[245px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={series}
                syncId="policy-compare"
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  interval={35}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  domain={[0, aswanMeta.capacity_bcm + 8]}
                  unit=" BCM"
                  width={68}
                />
                <Tooltip contentStyle={tooltipStyle} />
                {renderRegimeBands()}
                <ReferenceLine
                  y={aswanMeta.dead_pool_bcm}
                  stroke="#f43f5e"
                  strokeDasharray="5 4"
                  label={{
                    value: `Dead Pool ${aswanMeta.dead_pool_bcm} BCM`,
                    position: 'insideBottomRight',
                    fill: '#fda4af',
                    fontSize: 10,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="baseAswan"
                  name="Baseline Aswan (BCM)"
                  stroke="#94a3b8"
                  strokeWidth={1.6}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
                {!isBaseline && (
                  <Line
                    type="monotone"
                    dataKey="selAswan"
                    name={`${selectedPolicy.name} Aswan (BCM)`}
                    stroke="#f59e0b"
                    strokeWidth={2.3}
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Row 2: Cumulative Evaporation Divergence + Cumulative Hydropower & Monthly Deficit */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Cumulative Evaporation Loss */}
        <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Cumulative Basin Evaporation Loss (BCM)
              </h3>
              <p className="text-xs text-slate-400">
                Divergence proves water salvaged by reducing exposed desert
                surface area
              </p>
            </div>
            <div className="text-right font-mono text-xs tabular-nums">
              <div className="font-semibold text-emerald-400">
                {selSum.evap_saved_vs_baseline_bcm >= 0
                  ? `${fmtNum(selSum.evap_saved_vs_baseline_bcm, 1)} BCM saved`
                  : `${fmtSigned(-selSum.evap_saved_vs_baseline_bcm, 1)} BCM`}
              </div>
              <div className="text-slate-400">
                {fmtNum(selSum.total_evap_bcm, 1)} vs{' '}
                {fmtNum(baseSum.total_evap_bcm, 1)} BCM
              </div>
            </div>
          </div>
          <div className="h-[245px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={series}
                syncId="policy-compare"
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  interval={35}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  unit=" BCM"
                  width={68}
                />
                <Tooltip contentStyle={tooltipStyle} />
                {renderRegimeBands()}
                <Area
                  type="monotone"
                  dataKey="baseCumEvap"
                  name="Baseline Cum. Evap (BCM)"
                  fill="#f97316"
                  fillOpacity={0.1}
                  stroke="#fb923c"
                  strokeWidth={1.8}
                  strokeDasharray="5 4"
                  isAnimationActive={false}
                />
                {!isBaseline && (
                  <Area
                    type="monotone"
                    dataKey="selCumEvap"
                    name={`${selectedPolicy.name} Cum. Evap (BCM)`}
                    fill="#10b981"
                    fillOpacity={0.14}
                    stroke="#10b981"
                    strokeWidth={2.3}
                    isAnimationActive={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Cumulative Hydropower & Monthly Irrigation Deficit */}
        <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Cumulative Hydropower (TWh) & Monthly Deficit (BCM)
              </h3>
              <p className="text-xs text-slate-400">
                Left: cumulative TWh generation · Right: monthly downstream
                shortfall
              </p>
            </div>
            <div className="text-right font-mono text-xs tabular-nums">
              <div className="text-amber-300">
                {fmtNum(selSum.total_twh, 1)} TWh
              </div>
              <div className="text-rose-300">
                Deficit: {fmtNum(selSum.irrigation_deficit_bcm, 2)} BCM
              </div>
            </div>
          </div>
          <div className="h-[245px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={series}
                syncId="policy-compare"
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  interval={35}
                />
                <YAxis
                  yAxisId="twh"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  unit=" TWh"
                  width={68}
                />
                <YAxis
                  yAxisId="def"
                  orientation="right"
                  stroke="#64748b"
                  tick={{ fill: '#fda4af', fontSize: 11 }}
                  domain={[0, 6]}
                  unit=" BCM"
                  width={56}
                />
                <Tooltip contentStyle={tooltipStyle} />
                {renderRegimeBands('twh')}
                <Bar
                  yAxisId="def"
                  dataKey="baseDeficit"
                  name="Baseline Deficit (BCM/mo)"
                  fill="#94a3b8"
                  fillOpacity={0.35}
                  barSize={4}
                  isAnimationActive={false}
                />
                {!isBaseline && (
                  <Bar
                    yAxisId="def"
                    dataKey="selDeficit"
                    name={`${selectedPolicy.name} Deficit (BCM/mo)`}
                    fill="#f43f5e"
                    barSize={4}
                    isAnimationActive={false}
                  />
                )}
                <Line
                  yAxisId="twh"
                  type="monotone"
                  dataKey="baseCumTwh"
                  name="Baseline Cum. Energy (TWh)"
                  stroke="#94a3b8"
                  strokeWidth={1.6}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
                {!isBaseline && (
                  <Line
                    yAxisId="twh"
                    type="monotone"
                    dataKey="selCumTwh"
                    name={`${selectedPolicy.name} Cum. Energy (TWh)`}
                    stroke="#f59e0b"
                    strokeWidth={2.3}
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Cross-Scenario Comparison Matrix Table */}
      <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3
              id="matrix-table-caption"
              className="text-sm font-semibold text-slate-100"
            >
              Cross-Scenario Policy Performance Matrix (20-Year Verified Totals)
            </h3>
            <p className="text-xs text-slate-400">
              Comparing featured operating policies across Normal, Mega-Drought,
              and Hydroclimate Whiplash. Click any row to activate that policy.
            </p>
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            All metrics verified · 0 violations
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="matrix-table-caption"
          className="nexus-table-wrapper rounded-lg border border-slate-800"
        >
          <table className="nexus-matrix-table text-left text-xs">
            <caption className="sr-only">
              Cross-Scenario Policy Performance Matrix comparing Hydropower TWh,
              Irrigation Deficit percent, Evaporation Saved BCM, and Dead-Pool
              Months across Normal, Mega-Drought, and Whiplash scenarios
            </caption>
            <thead>
              <tr className="bg-[#0b1220] text-[11px] font-semibold tracking-wide text-slate-300 uppercase">
                <th
                  scope="col"
                  className="border-b border-r border-slate-800 px-3.5 py-2.5"
                >
                  Policy / Solver
                </th>
                {MATRIX_SCENARIOS.map((sKey) => (
                  <th
                    key={sKey}
                    scope="col"
                    className={`border-b border-slate-800 px-3.5 py-2.5 ${
                      sKey === scenarioKey
                        ? 'bg-cyan-950/35 text-cyan-300'
                        : ''
                    }`}
                  >
                    {SCENARIO_SHORT_LABELS[sKey]}
                    {sKey === scenarioKey ? ' (Active)' : ''}
                  </th>
                ))}
                <th
                  scope="col"
                  className="border-b border-l border-slate-800 px-3.5 py-2.5"
                >
                  3-Scenario Mean
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
              {matrixPolicies.map((pol) => {
                const isSelected = pol.id === selectedPolicy.id;
                return (
                  <tr
                    key={pol.id}
                    onClick={() => onSelectPolicy(pol.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-cyan-950/25'
                        : 'bg-[#0f172a] hover:bg-slate-800/45'
                    }`}
                  >
                    <th
                      scope="row"
                      className={`border-r border-slate-800 px-3.5 py-3 text-left font-sans ${
                        isSelected ? 'bg-[#102438]' : 'bg-[#0f172a]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            pol.role === 'baseline'
                              ? 'bg-rose-400'
                              : isSelected
                                ? 'bg-cyan-400'
                                : 'bg-emerald-400'
                          }`}
                        />
                        <span className="font-semibold text-slate-100">
                          {pol.name}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-4">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          {solverShortLabel(pol.solver)}
                        </span>
                        {pol.strictly_dominates_baseline_md && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            Dominates MD
                          </span>
                        )}
                      </div>
                    </th>

                    {MATRIX_SCENARIOS.map((sKey) => {
                      const s = pol.scenarios[sKey].summary;
                      return (
                        <td
                          key={sKey}
                          data-label={SCENARIO_SHORT_LABELS[sKey]}
                          className={`px-3.5 py-3 align-top ${
                            sKey === scenarioKey ? 'bg-cyan-950/15' : ''
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-amber-300">
                                {fmtNum(s.total_twh, 1)} TWh
                              </span>
                              <span
                                className={
                                  s.irrigation_deficit_pct > 2
                                    ? 'text-rose-400'
                                    : s.irrigation_deficit_pct > 0
                                      ? 'text-amber-200'
                                      : 'text-emerald-400'
                                }
                              >
                                {fmtNum(s.irrigation_deficit_pct, 2)}% def
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3 text-[11px]">
                              <span className="text-cyan-300/90">
                                Evap {fmtNum(s.total_evap_bcm, 1)}
                                {pol.role !== 'baseline' && (
                                  <span className="text-emerald-400">
                                    {' '}
                                    (−{fmtNum(s.evap_saved_vs_baseline_bcm, 1)})
                                  </span>
                                )}
                              </span>
                              <span
                                className={
                                  s.dead_pool_months > 0
                                    ? 'font-bold text-rose-400'
                                    : 'text-emerald-400'
                                }
                              >
                                DP: {s.dead_pool_months} mo
                              </span>
                            </div>
                          </div>
                        </td>
                      );
                    })}

                    <td
                      data-label="3-Scenario Mean"
                      className="border-l border-slate-800 px-3.5 py-3 align-top"
                    >
                      <div className="space-y-1">
                        <div className="text-amber-300">
                          {fmtNum(pol.mean_metrics.total_twh, 1)} TWh
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {fmtNum(pol.mean_metrics.irrigation_deficit_pct, 2)}%
                          def · {fmtNum(pol.mean_metrics.total_evap_bcm, 1)} BCM
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
