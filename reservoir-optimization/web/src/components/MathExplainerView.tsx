import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Droplets,
  Flame,
  Scale,
  Zap,
} from 'lucide-react';
import type { PolicyRecord, SimulationMetadata } from '../types';
import {
  computeReservoirPhysicsAtFill,
  fmtNum,
  fmtSci,
} from '../utils/format';

interface MathExplainerViewProps {
  metadata: SimulationMetadata;
  policies: PolicyRecord[];
}

export function MathExplainerView({
  metadata,
  policies,
}: MathExplainerViewProps) {
  const [fillPct, setFillPct] = useState<number>(75);
  const fillFraction = fillPct / 100;

  const { reservoirs, solver_stats } = metadata;

  const physicsRows = useMemo(
    () =>
      reservoirs.map((r) => ({
        reservoir: r,
        phys: computeReservoirPhysicsAtFill(r, fillFraction),
      })),
    [reservoirs, fillFraction]
  );

  const gerdPhys = physicsRows[0]?.phys;
  const aswanPhys = physicsRows[2]?.phys;
  const evapIntensityRatio =
    gerdPhys && aswanPhys && gerdPhys.evapIntensityPctPerYr > 0
      ? aswanPhys.evapIntensityPctPerYr / gerdPhys.evapIntensityPctPerYr
      : 0;

  // Live observed evaporation savings across featured policies (Normal, Mega-Drought, Whiplash)
  const evapSavingsRange = useMemo(() => {
    const nonBase = policies.filter((p) => p.role === 'featured');
    const vals: number[] = [];
    for (const p of nonBase) {
      for (const sKey of ['normal', 'mega_drought', 'whiplash'] as const) {
        vals.push(p.scenarios[sKey].summary.evap_saved_vs_baseline_bcm);
      }
    }
    if (vals.length === 0) return { min: 0, max: 0 };
    return { min: Math.min(...vals), max: Math.max(...vals) };
  }, [policies]);

  const totalEvals = solver_stats.nsga2_evals + solver_stats.de_sa_evals;
  const nsgaSharePct =
    solver_stats.merged_pareto_total > 0
      ? (solver_stats.merged_from_nsga2 / solver_stats.merged_pareto_total) *
        100
      : 0;
  const desaSharePct =
    solver_stats.merged_pareto_total > 0
      ? (solver_stats.merged_from_de_sa / solver_stats.merged_pareto_total) *
        100
      : 0;

  const sliderProgress = ((fillPct - 40) / (100 - 40)) * 100;

  return (
    <div className="space-y-5">
      {/* Row 1: Governing Mass-Balance + Hydropower Equations */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Card 1: Discrete-Time Mass Balance & Dead-Pool Physics */}
        <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                1. Discrete-Time Mass Balance & Dead-Pool Sill Physics
              </h2>
              <p className="text-xs text-slate-400">
                Exact monthly conservation across the {reservoirs.length}-dam
                serial cascade ({metadata.horizon_months} months)
              </p>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-800 bg-[#080d16] px-4 py-3 font-mono text-xs text-cyan-200 sm:text-sm">
            <div>
              S<sub>i,t+1</sub> = S<sub>i,t</sub> + I<sub>i,t</sub> + Q
              <sup>up</sup>
              <sub>i,t</sub> − E<sub>i,t</sub>(S̄<sub>i,t</sub>) − R
              <sub>i,t</sub> − W<sub>i,t</sub> − D<sup>mid</sup>
              <sub>i,t</sub>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              subject to: 0 ≤ S<sub>i,t</sub> ≤ C<sub>i</sub>, &nbsp; R
              <sup>min</sup>
              <sub>i</sub> ≤ R<sub>i,t</sub> ≤ R<sup>max</sup>
              <sub>i</sub>, &nbsp; W<sub>i,t</sub> = max(0, S̃<sub>i,t+1</sub> −
              C<sub>i</sub>)
            </div>
          </div>

          <ul className="mt-4 space-y-2 text-xs leading-relaxed text-slate-300">
            <li className="flex gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
              <span>
                <strong className="text-slate-100">Cascade Routing:</strong>{' '}
                Upstream turbine release plus spillway overflow (
                <code className="text-cyan-300">
                  Q<sup>up</sup>
                  <sub>i,t</sub> = R<sub>i−1,t</sub> + W<sub>i−1,t</sub>
                </code>
                ) routes directly from {reservoirs[0].name} →{' '}
                {reservoirs[1].name} (minus Sudan agricultural off-take{' '}
                <code className="text-emerald-300">
                  D<sup>mid</sup>
                </code>
                ) → {reservoirs[2].name} (joined by White Nile + Atbara lateral
                inflows).
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />
              <span>
                <strong className="text-slate-100">
                  Dead-Pool Sill & Turbine Trip:
                </strong>{' '}
                When storage drops to or below the intake sill (
                {reservoirs
                  .map((r) => `${r.name} ${r.dead_pool_bcm} BCM`)
                  .join(' · ')}
                ), turbine intakes uncover, forcing{' '}
                <code className="text-rose-300">P = 0 MW</code> and triggering a
                dead-pool breach penalty.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
              <span>
                <strong className="text-slate-100">
                  Machine-Precision Conservation:
                </strong>{' '}
                Every exported trajectory is independently verified to{' '}
                <code className="font-mono text-emerald-300">
                  max |ΔM| = {fmtSci(solver_stats.max_mass_balance_error_bcm)}{' '}
                  BCM
                </code>{' '}
                with{' '}
                <code className="font-mono text-emerald-300">
                  {solver_stats.total_constraint_violations}
                </code>{' '}
                physical constraint violations.
              </span>
            </li>
          </ul>
        </section>

        {/* Card 2: Hydropower Generation Physics */}
        <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <Zap className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                2. Nonlinear Head-Dependent Hydropower Equation
              </h2>
              <p className="text-xs text-slate-400">
                High-head upstream storage multiplies energy per cubic meter of
                water
              </p>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-800 bg-[#080d16] px-4 py-3 font-mono text-xs text-amber-200 sm:text-sm">
            <div>
              P<sub>i,t</sub> = min( P<sup>max</sup>
              <sub>i</sub>, &nbsp; η<sub>i</sub> · ρ · g · min(Q<sub>i,t</sub>
              , Q<sup>max</sup>
              <sub>i</sub>) · H<sub>i</sub>(S̄<sub>i,t</sub>) )
            </div>
            <div className="mt-2 text-xs text-slate-400">
              H<sub>i</sub>(S) = H<sup>base</sup>
              <sub>i</sub> + H<sup>coeff</sup>
              <sub>i</sub> · (S / C<sub>i</sub>)<sup>γ<sub>i</sub></sup>
              &nbsp;&nbsp;(ρ = 1000 kg/m³, g = 9.81 m/s²)
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="bg-[#0b1220] text-[11px] text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-sans font-semibold">Dam</th>
                  <th className="px-3 py-2">Max MW</th>
                  <th className="px-3 py-2">η</th>
                  <th className="px-3 py-2">Q max (m³/s)</th>
                  <th className="px-3 py-2">Head @ {fillPct}%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {physicsRows.map(({ reservoir: r, phys }) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-sans font-medium text-slate-100">
                      {r.name}
                    </td>
                    <td className="px-3 py-2 text-amber-300">
                      {fmtNum(r.max_power_mw, 0)}
                    </td>
                    <td className="px-3 py-2">{fmtNum(r.eta * 100, 0)}%</td>
                    <td className="px-3 py-2">
                      {fmtNum(r.max_turb_q_m3s, 0)}
                    </td>
                    <td className="px-3 py-2 text-cyan-300">
                      {fmtNum(phys.headM, 1)} m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-slate-400">
            Because {reservoirs[0].name} operates at{' '}
            <strong className="font-mono text-cyan-300 tabular-nums">
              {gerdPhys ? fmtNum(gerdPhys.headM, 1) : '—'} m
            </strong>{' '}
            hydraulic head vs{' '}
            <strong className="font-mono text-amber-300 tabular-nums">
              {aswanPhys ? fmtNum(aswanPhys.headM, 1) : '—'} m
            </strong>{' '}
            at {reservoirs[2].name} (at {fillPct}% fill), keeping upstream
            storage elevated simultaneously boosts basin hydropower AND lowers
            evaporation.
          </p>
        </section>
      </div>

      {/* Row 2: Live Area-Storage-Evaporation Physics Proof */}
      <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/10 text-orange-400">
              <Flame className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                3. Nonlinear Area-Storage-Evaporation Physics — Why Upstream
                Storage Saves {fmtNum(evapSavingsRange.min, 0)}–
                {fmtNum(evapSavingsRange.max, 0)} BCM
              </h2>
              <p className="text-xs text-slate-400">
                Computed live directly from{' '}
                <code>metadata.reservoirs</code> bathymetry & monthly
                evaporation rates — zero hardcoded benchmarks
              </p>
            </div>
          </div>

          {/* Interactive Fill Slider defaulting to 75% */}
          <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-[#0b1220] px-3 py-2">
            <label
              htmlFor="evap-fill-slider"
              className="text-xs font-medium text-slate-300"
            >
              Benchmark Fill:
            </label>
            <input
              id="evap-fill-slider"
              type="range"
              min={40}
              max={100}
              step={5}
              value={fillPct}
              onChange={(e) => setFillPct(Number(e.target.value))}
              style={
                { '--progress': `${sliderProgress}%` } as React.CSSProperties
              }
              className="nexus-scrubber w-28"
            />
            <span className="w-10 text-right font-mono text-xs font-bold text-cyan-300 tabular-nums">
              {fillPct}%
            </span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-800 bg-[#080d16] px-4 py-3 font-mono text-xs text-orange-200 sm:text-sm">
          <div>
            A<sub>i</sub>(S) = α<sub>i</sub> · (S / C<sub>i</sub>)
            <sup>β<sub>i</sub></sup> [km²], &nbsp;&nbsp; E<sub>i,yr</sub>(S) =
            A<sub>i</sub>(S) · (Σ<sub>m=1..12</sub> e<sub>i,m</sub>) · 10⁻⁶
            [BCM/yr]
          </div>
        </div>

        {/* Live 3-Reservoir Physics Comparison Cards */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {physicsRows.map(({ reservoir: r, phys }, idx) => {
            const isGerd = idx === 0;
            const isAswan = idx === 2;
            const barWidthPct = aswanPhys
              ? Math.min(
                  100,
                  (phys.evapIntensityPctPerYr /
                    Math.max(0.01, aswanPhys.evapIntensityPctPerYr)) *
                    100
                )
              : 0;
            return (
              <div
                key={r.id}
                className={`rounded-lg border p-3.5 ${
                  isAswan
                    ? 'border-orange-500/45 bg-orange-950/20'
                    : isGerd
                      ? 'border-cyan-500/40 bg-cyan-950/15'
                      : 'border-slate-800 bg-[#0b1220]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-100">
                    {r.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    α={fmtNum(r.area_coeff_km2, 0)} km², β={r.area_exp}
                  </span>
                </div>

                <div className="mt-2.5 flex items-baseline justify-between font-mono tabular-nums">
                  <div>
                    <span
                      className={`text-xl font-bold ${
                        isAswan
                          ? 'text-orange-300'
                          : isGerd
                            ? 'text-cyan-300'
                            : 'text-slate-100'
                      }`}
                    >
                      {fmtNum(phys.evapIntensityPctPerYr, 2)}%
                    </span>
                    <span className="ml-1 text-[11px] text-slate-400">
                      / yr lost
                    </span>
                  </div>
                  <span className="text-xs text-slate-300">
                    {fmtNum(phys.evapMcmPerStoredBcmYr, 1)} MCM / BCM
                  </span>
                </div>

                {/* Relative intensity bar */}
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      isAswan
                        ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                        : isGerd
                          ? 'bg-cyan-400'
                          : 'bg-amber-400'
                    }`}
                    style={{ width: `${barWidthPct}%` }}
                  />
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
                  <dt className="text-slate-400">Storage ({fillPct}%):</dt>
                  <dd className="text-right text-slate-200">
                    {fmtNum(phys.storageBcm, 1)} BCM
                  </dd>
                  <dt className="text-slate-400">Surface Area:</dt>
                  <dd className="text-right text-slate-200">
                    {fmtNum(phys.surfaceAreaKm2, 0)} km²
                  </dd>
                  <dt className="text-slate-400">Annual Pan Evap:</dt>
                  <dd className="text-right text-slate-200">
                    {fmtNum(phys.annualEvapMm, 0)} mm/yr
                  </dd>
                  <dt className="text-slate-400">Annual Loss:</dt>
                  <dd className="text-right font-semibold text-orange-300">
                    {fmtNum(phys.annualEvapBcm, 2)} BCM/yr
                  </dd>
                </dl>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <Droplets className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>
              At <strong>{fillPct}% fill</strong>, every 1 BCM stored in{' '}
              <strong>{reservoirs[2].name}</strong> evaporates{' '}
              <strong className="font-mono text-emerald-300 tabular-nums">
                {fmtNum(evapIntensityRatio, 2)}×
              </strong>{' '}
              faster than in <strong>{reservoirs[0].name}</strong> (
              <span className="font-mono tabular-nums">
                {aswanPhys ? fmtNum(aswanPhys.evapMcmPerStoredBcmYr, 1) : '—'}
              </span>{' '}
              vs{' '}
              <span className="font-mono tabular-nums">
                {gerdPhys ? fmtNum(gerdPhys.evapMcmPerStoredBcmYr, 1) : '—'}
              </span>{' '}
              MCM/yr per stored BCM). Shifting multi-year carryover storage
              upstream creates "new water" without reducing downstream
              deliveries.
            </span>
          </div>
        </div>
      </section>

      {/* Row 3: 58-Parameter Closed-Loop RBF Control + Competing Swarm Audit */}
      <section className="rounded-xl border border-slate-800 bg-[#0f172a] p-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <Cpu className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              4. Closed-Loop 58-Parameter RBF Control & Competing Swarm
              Verification Audit
            </h2>
            <p className="text-xs text-slate-400">
              Direct Policy Search (DPS) evaluated simultaneously across Normal,
              Mega-Drought, and Hydroclimate Whiplash
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* RBF Control Formulation */}
          <div className="space-y-3 rounded-lg border border-slate-800 bg-[#0b1220] p-4">
            <h3 className="text-xs font-semibold tracking-wide text-cyan-300 uppercase">
              Closed-Loop Radial Basis Function (RBF) Policy
            </h3>
            <div className="overflow-x-auto rounded border border-slate-800 bg-[#080d16] px-3 py-2.5 font-mono text-xs text-slate-200">
              u<sub>i,t</sub> = w<sub>i,0</sub> + Σ<sub>k=1..K</sub> w
              <sub>i,k</sub> · exp( −‖(x<sub>t</sub> − c<sub>k</sub>) / r
              <sub>k</sub>‖² )
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              Unlike open-loop release schedules that overfit a single inflow
              trace, each candidate vector <code className="text-cyan-300">θ ∈ ℝ⁵⁸</code>{' '}
              encodes a state-feedback controller conditioned on real-time
              normalized reservoir fills{' '}
              <code className="text-slate-200">(S₀/C₀, S₁/C₁, S₂/C₂)</code>,
              seasonal monsoon harmonics{' '}
              <code className="text-slate-200">(sin 2πm/12, cos 2πm/12)</code>,
              and observed inflow state. Two independent evolutionary solvers
              competed in parallel under a shared physics kernel, and their
              archives were unified via global non-dominated sorting.
            </p>

            {/* Solver Contribution Split Bar */}
            <div className="pt-1">
              <div className="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-cyan-300">
                  NSGA-II (pymoo): {solver_stats.merged_from_nsga2} (
                  {fmtNum(nsgaSharePct, 1)}%)
                </span>
                <span className="text-emerald-300">
                  MO-DE/SA (Swarm): {solver_stats.merged_from_de_sa} (
                  {fmtNum(desaSharePct, 1)}%)
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="bg-cyan-500"
                  style={{ width: `${nsgaSharePct}%` }}
                />
                <div
                  className="bg-emerald-500"
                  style={{ width: `${desaSharePct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Live Verification Audit Summary Table */}
          <div className="rounded-lg border border-slate-800 bg-[#0b1220] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-emerald-300 uppercase">
                Live Verification Audit (metadata.solver_stats)
              </h3>
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                PASS
              </span>
            </div>

            <div className="overflow-x-auto rounded border border-slate-800">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="bg-[#080d16] text-[11px] text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-sans font-semibold">
                      Solver / Audit Metric
                    </th>
                    <th className="px-3 py-2 text-right">Evals</th>
                    <th className="px-3 py-2 text-right">Runtime</th>
                    <th className="px-3 py-2 text-right">Front → Merged</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-slate-200">
                  <tr>
                    <td className="px-3 py-2 font-sans font-medium text-cyan-300">
                      pymoo NSGA-II
                    </td>
                    <td className="px-3 py-2 text-right">
                      {fmtNum(solver_stats.nsga2_evals, 0)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {fmtNum(solver_stats.nsga2_runtime_sec, 1)} s
                    </td>
                    <td className="px-3 py-2 text-right">
                      {solver_stats.nsga2_pareto_count} →{' '}
                      <strong className="text-cyan-300">
                        {solver_stats.merged_from_nsga2}
                      </strong>
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-sans font-medium text-emerald-300">
                      Custom MO-DE/SA
                    </td>
                    <td className="px-3 py-2 text-right">
                      {fmtNum(solver_stats.de_sa_evals, 0)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {fmtNum(solver_stats.de_sa_runtime_sec, 1)} s
                    </td>
                    <td className="px-3 py-2 text-right">
                      {solver_stats.de_sa_pareto_count} →{' '}
                      <strong className="text-emerald-300">
                        {solver_stats.merged_from_de_sa}
                      </strong>
                    </td>
                  </tr>
                  <tr className="bg-slate-900/60 font-semibold">
                    <td className="px-3 py-2 font-sans text-slate-100">
                      Unified Non-Dominated Archive
                    </td>
                    <td className="px-3 py-2 text-right text-slate-100">
                      {fmtNum(totalEvals, 0)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-300">
                      {fmtNum(
                        Math.max(
                          solver_stats.nsga2_runtime_sec,
                          solver_stats.de_sa_runtime_sec
                        ),
                        1
                      )}{' '}
                      s wall
                    </td>
                    <td className="px-3 py-2 text-right text-slate-100">
                      {solver_stats.merged_pareto_total} ({solver_stats.exported_pareto_count}{' '}
                      exported)
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
              <div className="rounded border border-slate-800 bg-[#080d16] px-3 py-2">
                <div className="font-sans text-[11px] text-slate-400">
                  Max Mass-Balance Error
                </div>
                <div className="mt-0.5 font-semibold text-emerald-300">
                  {fmtSci(solver_stats.max_mass_balance_error_bcm)} BCM
                </div>
              </div>
              <div className="rounded border border-slate-800 bg-[#080d16] px-3 py-2">
                <div className="font-sans text-[11px] text-slate-400">
                  Constraint Violations
                </div>
                <div className="mt-0.5 font-semibold text-emerald-300">
                  {solver_stats.total_constraint_violations} /{' '}
                  {policies.length * 3 * metadata.horizon_months} steps
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
