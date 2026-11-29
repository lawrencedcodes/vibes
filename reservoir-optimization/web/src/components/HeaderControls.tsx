import type { KeyboardEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Droplets,
  Flame,
  GitCompare,
  Sparkles,
  Waves,
  Zap,
} from 'lucide-react';
import type {
  DashboardView,
  FeaturedKey,
  PolicyRecord,
  ScenarioKey,
  SimulationMetadata,
} from '../types';
import {
  fmtNum,
  fmtSci,
  fmtSigned,
  SCENARIO_SHORT_LABELS,
  solverShortLabel,
} from '../utils/format';

interface HeaderControlsProps {
  metadata: SimulationMetadata;
  scenarioKey: ScenarioKey;
  onScenarioChange: (key: ScenarioKey) => void;
  policies: PolicyRecord[];
  selectedPolicy: PolicyRecord;
  baselinePolicy: PolicyRecord;
  onPolicyChange: (id: string) => void;
  activeView: DashboardView;
  onViewChange: (view: DashboardView) => void;
}

const FEATURED_ORDER: FeaturedKey[] = [
  'cooperative_balanced',
  'energy_first',
  'drought_shield',
  'baseline',
];

const FEATURED_SHORT_LABELS: Record<FeaturedKey, string> = {
  cooperative_balanced: 'Cooperative Balanced',
  energy_first: 'Energy-First',
  drought_shield: 'Drought-Shield',
  baseline: 'Static Baseline',
};

const SCENARIO_DISPLAY_ORDER: ScenarioKey[] = [
  'normal',
  'mega_drought',
  'whiplash',
];

const VIEW_TABS: { id: DashboardView; label: string; icon: typeof Waves }[] = [
  { id: 'cascade', label: 'Cascade Simulation', icon: Waves },
  { id: 'compare', label: 'Policy Comparison', icon: GitCompare },
  { id: 'pareto', label: 'Pareto Explorer', icon: BarChart3 },
  { id: 'math', label: 'Math & Architecture', icon: BookOpen },
];

export function HeaderControls({
  metadata,
  scenarioKey,
  onScenarioChange,
  policies,
  selectedPolicy,
  baselinePolicy,
  onPolicyChange,
  activeView,
  onViewChange,
}: HeaderControlsProps) {
  const { solver_stats, scenarios } = metadata;
  const activeScenario = scenarios[scenarioKey];
  const selSummary = selectedPolicy.scenarios[scenarioKey].summary;
  const baseSummary = baselinePolicy.scenarios[scenarioKey].summary;
  const isBaselineSelected = selectedPolicy.id === baselinePolicy.id;

  const deltaTwh = selSummary.total_twh - baseSummary.total_twh;
  const deltaTwhPct =
    baseSummary.total_twh > 0 ? (deltaTwh / baseSummary.total_twh) * 100 : 0;

  const deltaDeficitPct =
    selSummary.irrigation_deficit_pct - baseSummary.irrigation_deficit_pct;
  const deltaDeficitBcm =
    selSummary.irrigation_deficit_bcm - baseSummary.irrigation_deficit_bcm;

  const evapSaved = selSummary.evap_saved_vs_baseline_bcm;
  const deltaDeadPool =
    selSummary.dead_pool_months - baseSummary.dead_pool_months;

  const featuredPolicies = FEATURED_ORDER.map((fk) =>
    policies.find((p) => p.featured_key === fk)
  ).filter((p): p is PolicyRecord => Boolean(p));

  const isCustomPareto = selectedPolicy.featured_key === null;

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % VIEW_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + VIEW_TABS.length) % VIEW_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = VIEW_TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const nextView = VIEW_TABS[nextIdx].id;
      onViewChange(nextView);
      const btn = document.getElementById(`tab-${nextView}`);
      btn?.focus();
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#080d16]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1440px] px-4 pt-3 sm:px-6">
          {/* Top Row: Title + Verified Audit Badge */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl">
                  Eastern Nile Nexus Optimizer
                </h1>
                <p className="font-mono text-xs text-slate-400 tabular-nums">
                  {metadata.horizon_months}-mo hydro-telemetry ·{' '}
                  {metadata.start_ym} → {metadata.end_ym} ·{' '}
                  {metadata.reservoirs.length}-dam cascade
                </p>
              </div>
            </div>

            {/* Live Physics Verification Badge */}
            <div
              className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/35 px-3 py-1.5 text-xs"
              title="All trajectories independently verified against nonlinear mass-balance and physical operating limits"
            >
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
              <span className="font-semibold text-emerald-300">
                Physics Verified
              </span>
              <span className="text-slate-500">|</span>
              <span className="font-mono text-slate-300 tabular-nums">
                max |ΔM| = {fmtSci(solver_stats.max_mass_balance_error_bcm)} BCM
              </span>
              <span className="text-slate-500">|</span>
              <span className="font-mono text-emerald-300 tabular-nums">
                {solver_stats.total_constraint_violations} violations
              </span>
            </div>
          </div>

          {/* Control Strip: Scenario Switcher + Featured Policy Switcher */}
          <div className="flex flex-col gap-2.5 border-t border-slate-800/70 py-2.5 lg:flex-row lg:items-center lg:justify-between">
            {/* Scenario Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Hydrology
              </span>
              {SCENARIO_DISPLAY_ORDER.map((sKey) => {
                const sMeta = scenarios[sKey];
                const active = scenarioKey === sKey;
                return (
                  <button
                    key={sKey}
                    type="button"
                    onClick={() => onScenarioChange(sKey)}
                    aria-pressed={active}
                    className={`group flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600 hover:text-slate-100'
                    }`}
                  >
                    <span>{SCENARIO_SHORT_LABELS[sKey]}</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-cyan-300' : 'text-slate-400'
                      }`}
                    >
                      {fmtNum(sMeta.annual_mean_bcm, 1)} BCM/yr
                    </span>
                    {sMeta.regime_bands.length > 0 && (
                      <span
                        className={`rounded px-1 py-0.5 font-mono text-[10px] ${
                          sKey === 'mega_drought'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {sKey === 'mega_drought'
                          ? `${fmtNum(sMeta.drought_mean_bcm, 0)} dry`
                          : `CV ${fmtNum(sMeta.annual_cv_pct, 0)}%`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Policy Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Policy
              </span>
              {featuredPolicies.map((pol) => {
                const fk = pol.featured_key!;
                const active = selectedPolicy.id === pol.id;
                const isBase = fk === 'baseline';
                return (
                  <button
                    key={pol.id}
                    type="button"
                    onClick={() => onPolicyChange(pol.id)}
                    aria-pressed={active}
                    className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? isBase
                          ? 'border-rose-400/70 bg-rose-500/15 text-rose-200'
                          : 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600 hover:text-slate-100'
                    }`}
                  >
                    <span>{FEATURED_SHORT_LABELS[fk]}</span>
                    {pol.strictly_dominates_baseline_md && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                        title="Strictly dominates Static Baseline on all objectives in Mega-Drought"
                      />
                    )}
                  </button>
                );
              })}

              {isCustomPareto && (
                <div className="flex items-center gap-1.5 rounded-md border border-amber-400/70 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                  <span>{selectedPolicy.name}</span>
                  <span className="rounded bg-amber-950/70 px-1 py-0.5 font-mono text-[10px] text-amber-300">
                    {solverShortLabel(selectedPolicy.solver)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Accessible Single-Row Tab Bar */}
          <div className="border-t border-slate-800/70">
            <div
              role="tablist"
              aria-label="Dashboard analytical views"
              className="nexus-tablist -mb-px"
            >
              {VIEW_TABS.map((tab, idx) => {
                const Icon = tab.icon;
                const selected = activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => onViewChange(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={`nexus-tab flex items-center gap-2 px-4 py-2.5 text-xs font-medium transition-colors sm:text-sm ${
                      selected
                        ? 'text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      {/* Persistent Scenario Banner + 4 Delta KPI Cards */}
      <section
        aria-label="Key performance indicators comparing selected policy against Static Baseline"
        className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0f172a]/70 px-3.5 py-2 text-xs text-slate-300">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-cyan-300">
              {activeScenario.name}:
            </span>
            <span className="text-slate-300">{activeScenario.description}</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
            <span>
              Active:{' '}
              <strong className="text-slate-100">{selectedPolicy.name}</strong>
            </span>
            <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-slate-300">
              {solverShortLabel(selectedPolicy.solver)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* KPI 1: Total Hydropower */}
          <article className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Total Hydropower (20 yr)
              </span>
              <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-50 tabular-nums">
                {fmtNum(selSummary.total_twh, 1)}
              </span>
              <span className="font-mono text-xs text-amber-400">TWh</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs tabular-nums">
              {isBaselineSelected ? (
                <span className="font-mono text-slate-400">
                  Reference baseline
                </span>
              ) : (
                <span
                  className={`font-mono font-medium ${
                    deltaTwh >= 0 ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {fmtSigned(deltaTwh, 1, 'TWh')} ({fmtSigned(deltaTwhPct, 1)}%)
                </span>
              )}
              <span className="font-mono text-[11px] text-slate-400">
                Base {fmtNum(baseSummary.total_twh, 1)}
              </span>
            </div>
          </article>

          {/* KPI 2: Downstream Irrigation Deficit */}
          <article className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Downstream Irrigation Deficit
              </span>
              <Droplets
                className={`h-4 w-4 ${
                  selSummary.irrigation_deficit_pct > 2
                    ? 'text-rose-400'
                    : 'text-emerald-400'
                }`}
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-50 tabular-nums">
                {fmtNum(selSummary.irrigation_deficit_pct, 2)}%
              </span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                ({fmtNum(selSummary.irrigation_deficit_bcm, 2)} BCM)
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs tabular-nums">
              {isBaselineSelected ? (
                <span className="font-mono text-slate-400">
                  Peak mo: {fmtNum(selSummary.peak_monthly_deficit_pct, 1)}%
                </span>
              ) : (
                <span
                  className={`font-mono font-medium ${
                    deltaDeficitPct <= 0.005
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {fmtSigned(deltaDeficitPct, 2, 'pp')} (
                  {fmtSigned(deltaDeficitBcm, 2, 'BCM')})
                </span>
              )}
              <span className="font-mono text-[11px] text-slate-400">
                Base {fmtNum(baseSummary.irrigation_deficit_pct, 2)}%
              </span>
            </div>
          </article>

          {/* KPI 3: Basin Evaporation Loss & Saved */}
          <article className="rounded-xl border border-slate-800 bg-[#0f172a] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Basin Evaporation Loss
              </span>
              <Flame className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-50 tabular-nums">
                {fmtNum(selSummary.total_evap_bcm, 1)}
              </span>
              <span className="font-mono text-xs text-cyan-400">BCM</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs tabular-nums">
              {isBaselineSelected ? (
                <span className="font-mono text-slate-400">
                  Aswan share:{' '}
                  {fmtNum(
                    (selSummary.evap_by_reservoir[2] /
                      Math.max(0.01, selSummary.total_evap_bcm)) *
                      100,
                    1
                  )}
                  %
                </span>
              ) : (
                <span
                  className={`font-mono font-medium ${
                    evapSaved >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {evapSaved >= 0
                    ? `${fmtNum(evapSaved, 1)} BCM saved`
                    : `+${fmtNum(Math.abs(evapSaved), 1)} BCM extra`}
                </span>
              )}
              <span className="font-mono text-[11px] text-slate-400">
                Base {fmtNum(baseSummary.total_evap_bcm, 1)}
              </span>
            </div>
          </article>

          {/* KPI 4: Dead-Pool Breach Months */}
          <article
            className={`rounded-xl border p-4 ${
              selSummary.dead_pool_months > 0
                ? 'border-rose-500/50 bg-rose-950/25'
                : 'border-slate-800 bg-[#0f172a]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Dead-Pool Breach Months
              </span>
              <AlertTriangle
                className={`h-4 w-4 ${
                  selSummary.dead_pool_months > 0
                    ? 'text-rose-400'
                    : 'text-emerald-400'
                }`}
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`font-mono text-2xl font-bold tabular-nums ${
                  selSummary.dead_pool_months > 0
                    ? 'text-rose-300'
                    : 'text-emerald-300'
                }`}
              >
                {selSummary.dead_pool_months}
              </span>
              <span className="font-mono text-xs text-slate-400">
                {selSummary.dead_pool_months === 1 ? 'month' : 'months'}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs tabular-nums">
              {isBaselineSelected ? (
                <span className="font-mono text-rose-300/90">
                  {selSummary.dead_pool_months > 0
                    ? `GERD ${selSummary.dead_pool_by_reservoir[0]} · Ros ${selSummary.dead_pool_by_reservoir[1]} · Asw ${selSummary.dead_pool_by_reservoir[2]}`
                    : 'No turbine trips'}
                </span>
              ) : (
                <span
                  className={`font-mono font-medium ${
                    deltaDeadPool <= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {deltaDeadPool === 0
                    ? 'Same as baseline (0)'
                    : `${fmtSigned(deltaDeadPool, 0, 'mo')} vs base`}
                </span>
              )}
              <span className="font-mono text-[11px] text-slate-400">
                Base {baseSummary.dead_pool_months} mo
              </span>
            </div>
          </article>
        </div>
      </section>
    </>
  );
}
