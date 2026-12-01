import { useId, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Flame,
  RotateCcw,
  Sliders,
  Truck,
} from 'lucide-react';
import { LCOW_BENCHMARKS, SCENARIO_PRESETS } from '../../data/djiboutiData';
import type { SimulationParams, SimulationResult } from '../../types/model';

interface DroughtSimulatorProps {
  params: SimulationParams;
  result: SimulationResult;
  onChangeParams: (next: SimulationParams) => void;
  onReset: () => void;
}

const TANK_SIZES: Array<500 | 1000 | 1500> = [500, 1000, 1500];
const OUTAGE_COUNTS: Array<0 | 1 | 2> = [0, 1, 2];

function isPresetActive(current: SimulationParams, preset: SimulationParams): boolean {
  return (
    current.droughtDays === preset.droughtDays &&
    current.ethiopiaPipelinePct === preset.ethiopiaPipelinePct &&
    current.deployedNodes === preset.deployedNodes &&
    current.surgeRedundancyPct === preset.surgeRedundancyPct &&
    current.tankSizeM3 === preset.tankSizeM3 &&
    current.simultaneousOutages === preset.simultaneousOutages &&
    current.geothermalPhase2 === preset.geothermalPhase2
  );
}

export function DroughtSimulator({
  params,
  result,
  onChangeParams,
  onReset,
}: DroughtSimulatorProps) {
  const scopeId = useId().replace(/:/g, '');
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const series = result.dailySeries;
  const totalDays = series.length;
  const activeDayNumber =
    selectedDay !== null ? Math.max(1, Math.min(totalDays, selectedDay)) : totalDays;
  const inspectedPoint = series[activeDayNumber - 1] ?? series[series.length - 1];

  const finalPoint = series[series.length - 1];
  const maxY = Math.max(
    100,
    ...series.map((pt) => Math.max(pt.demandM3, pt.distributedSupplyM3, pt.centralizedSupplyM3))
  );
  const yCeiling = Math.ceil((maxY * 1.12) / 200) * 200;

  // SVG Chart Geometry
  const svgW = 760;
  const svgH = 310;
  const padL = 62;
  const padR = 24;
  const padT = 26;
  const padB = 46;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const xForDayIdx = (idx: number) => {
    if (totalDays <= 1) return padL;
    return padL + (idx / (totalDays - 1)) * plotW;
  };

  const yForVal = (val: number) => {
    const ratio = Math.max(0, Math.min(1, val / yCeiling));
    return padT + plotH - ratio * plotH;
  };

  const demandLinePoints = series
    .map((pt, idx) => `${xForDayIdx(idx).toFixed(1)},${yForVal(pt.demandM3).toFixed(1)}`)
    .join(' ');

  const centralizedLinePoints = series
    .map(
      (pt, idx) =>
        `${xForDayIdx(idx).toFixed(1)},${yForVal(pt.centralizedSupplyM3).toFixed(1)}`
    )
    .join(' ');

  const distributedLinePoints = series
    .map(
      (pt, idx) =>
        `${xForDayIdx(idx).toFixed(1)},${yForVal(pt.distributedSupplyM3).toFixed(1)}`
    )
    .join(' ');

  // Polygon shading the Centralized Deficit Zone between Demand and Centralized Supply
  const deficitAreaPoints = [
    ...series.map((pt, idx) => `${xForDayIdx(idx).toFixed(1)},${yForVal(pt.demandM3).toFixed(1)}`),
    ...[...series]
      .reverse()
      .map(
        (pt, revIdx) =>
          `${xForDayIdx(totalDays - 1 - revIdx).toFixed(1)},${yForVal(pt.centralizedSupplyM3).toFixed(1)}`
      ),
  ].join(' ');

  const distributedAreaPoints = [
    `${xForDayIdx(0).toFixed(1)},${yForVal(0).toFixed(1)}`,
    ...series.map(
      (pt, idx) =>
        `${xForDayIdx(idx).toFixed(1)},${yForVal(pt.distributedSupplyM3).toFixed(1)}`
    ),
    `${xForDayIdx(totalDays - 1).toFixed(1)},${yForVal(0).toFixed(1)}`,
  ].join(' ');

  const inspectedX = xForDayIdx(activeDayNumber - 1);
  const centralFailX =
    result.centralizedFailureDay !== null && result.centralizedFailureDay <= totalDays
      ? xForDayIdx(result.centralizedFailureDay - 1)
      : null;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yCeiling * t));
  const xTickIndices = Array.from(
    new Set([
      0,
      Math.floor((totalDays - 1) * 0.25),
      Math.floor((totalDays - 1) * 0.5),
      Math.floor((totalDays - 1) * 0.75),
      totalDays - 1,
    ])
  );

  const handleChartPointer = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / rect.width) * svgW;
    const clampedPlotX = Math.max(padL, Math.min(padL + plotW, relX));
    const ratio = (clampedPlotX - padL) / plotW;
    const day = Math.max(1, Math.min(totalDays, Math.round(ratio * (totalDays - 1)) + 1));
    setSelectedDay(day);
  };

  const updateParam = <K extends keyof SimulationParams>(key: K, value: SimulationParams[K]) => {
    onChangeParams({ ...params, [key]: value });
  };

  const pipelineBenchmark = LCOW_BENCHMARKS.find((b) => b.id === 'ethiopia-pipeline');
  const tankerBenchmark = LCOW_BENCHMARKS.find((b) => b.id === 'informal-tankers');
  const maxLcowChart = 10;

  return (
    <section className="dossier-section" aria-labelledby="simulator-heading">
      <style>{`
        .sim-grid-${scopeId} {
          display: grid;
          grid-template-columns: minmax(0, 390px) minmax(0, 1fr);
          gap: 1.25rem;
          align-items: start;
        }
        @media (max-width: 1024px) {
          .sim-grid-${scopeId} {
            grid-template-columns: 1fr;
          }
        }
        .sim-presets-${scopeId} {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
          gap: 0.75rem;
          margin-bottom: 1.5rem;
        }
        .sim-preset-btn-${scopeId} {
          text-align: left;
          background: var(--bg-surface);
          border: 1px solid var(--border);
          border-radius: var(--radius-md);
          padding: 0.85rem 1rem;
          cursor: pointer;
          transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
        }
        .sim-preset-btn-${scopeId}:hover {
          border-color: var(--teal);
          background: #f0f9ff;
        }
        .sim-preset-btn-${scopeId}[aria-pressed="true"] {
          border-color: var(--teal);
          border-width: 2px;
          background: #f0f9ff;
          box-shadow: var(--shadow-sm);
        }
        .sim-seg-group-${scopeId} {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 0.45rem;
        }
        .sim-seg-btn-${scopeId} {
          padding: 0.48rem 0.5rem;
          border-radius: var(--radius-sm);
          border: 1px solid var(--border);
          background: var(--bg-surface);
          color: var(--text-primary);
          font-family: var(--font-mono);
          font-size: 0.82rem;
          font-weight: 600;
          cursor: pointer;
        }
        .sim-seg-btn-${scopeId}[aria-pressed="true"] {
          background: var(--navy);
          color: #ffffff;
          border-color: var(--navy);
        }
      `}</style>

      <div className="dossier-container">
        <header className="section-header">
          <div className="section-kicker">
            <Sliders size={14} aria-hidden="true" />
            <span>04 · Ministerial Stress-Test Laboratory</span>
          </div>
          <h2 id="simulator-heading" className="section-title">
            Interactive Drought Duration &amp; Network Resilience Simulator
          </h2>
          <p className="section-subtitle">
            Adjust drought duration (0–180 days), Ethiopia pipeline capacity, deployed solar nodes,
            tank storage volume, concurrent outages, and Phase II geothermal baseload to compare
            centralized failure against distributed resilience in real time.
          </p>
        </header>

        {/* 4 Ministerial Scenario Presets */}
        <div
          className={`sim-presets-${scopeId}`}
          role="group"
          aria-label="Ministerial drought scenario presets"
        >
          {SCENARIO_PRESETS.map((preset) => {
            const active = isPresetActive(params, preset.params);
            return (
              <button
                key={preset.id}
                type="button"
                className={`sim-preset-btn-${scopeId}`}
                aria-pressed={active}
                onClick={() => {
                  onChangeParams(preset.params);
                  setSelectedDay(null);
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.4rem',
                    marginBottom: '0.25rem',
                  }}
                >
                  <strong style={{ color: 'var(--navy)', fontSize: '0.92rem' }}>
                    {preset.label}
                  </strong>
                  {active && (
                    <span className="status-pill status-pill--teal mono">Active</span>
                  )}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {preset.description}
                </div>
              </button>
            );
          })}
        </div>

        {/* Main 2-column Simulator Grid */}
        <div className={`sim-grid-${scopeId}`}>
          {/* Left Column: Controls */}
          <form
            className="dossier-card"
            aria-label="Simulation parameter controls"
            onSubmit={(e) => e.preventDefault()}
            style={{ display: 'grid', gap: '1.1rem' }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem',
                borderBottom: '1px solid var(--border-subtle)',
                paddingBottom: '0.75rem',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Stress-Test Parameters</h3>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  onReset();
                  setSelectedDay(null);
                }}
                style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reset Baseline</span>
              </button>
            </div>

            {/* 1. Drought Duration */}
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  marginBottom: '0.3rem',
                }}
              >
                <label htmlFor="sim-drought-days" style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  Drought Duration (Days)
                </label>
                <span className="status-pill status-pill--teal mono">
                  {params.droughtDays} days
                </span>
              </div>
              <input
                id="sim-drought-days"
                type="range"
                min={0}
                max={180}
                step={1}
                value={params.droughtDays}
                onChange={(e) => updateParam('droughtDays', Number(e.target.value))}
              />
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.72rem',
                  color: 'var(--text-muted)',
                }}
              >
                <span>0d (14d min chart)</span>
                <span>45d baseline</span>
                <span>180d extreme</span>
              </div>
            </div>

            {/* 2. Ethiopia Pipeline Capacity */}
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  marginBottom: '0.3rem',
                }}
              >
                <label htmlFor="sim-ethiopia-pct" style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  Ethiopia Pipeline Capacity
                </label>
                <span className="status-pill status-pill--fault mono">
                  {params.ethiopiaPipelinePct}%
                </span>
              </div>
              <input
                id="sim-ethiopia-pct"
                type="range"
                min={0}
                max={100}
                step={1}
                value={params.ethiopiaPipelinePct}
                onChange={(e) => updateParam('ethiopiaPipelinePct', Number(e.target.value))}
              />
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.72rem',
                  color: 'var(--text-muted)',
                }}
              >
                <span>0% blackout</span>
                <span>Historical 4–21% (16% def.)</span>
                <span>100%</span>
              </div>
            </div>

            {/* 3. Deployed Solar Desalination Nodes */}
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  marginBottom: '0.3rem',
                }}
              >
                <label htmlFor="sim-deployed-nodes" style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  Deployed Solar Desalination Nodes
                </label>
                <span className="status-pill status-pill--nominal mono">
                  {params.deployedNodes} nodes
                </span>
              </div>
              <input
                id="sim-deployed-nodes"
                type="range"
                min={3}
                max={15}
                step={1}
                value={params.deployedNodes}
                onChange={(e) => updateParam('deployedNodes', Number(e.target.value))}
              />
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.72rem',
                  color: 'var(--text-muted)',
                }}
              >
                <span>3 pilot</span>
                <span>10 Phase II national</span>
                <span>15 Phase III</span>
              </div>
            </div>

            {/* 4. Node Surge Redundancy */}
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  marginBottom: '0.3rem',
                }}
              >
                <label htmlFor="sim-surge-pct" style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  Node N+1 Surge Redundancy
                </label>
                <span className="status-pill status-pill--surge mono">
                  +{params.surgeRedundancyPct}% (
                  {Math.round(200 * (1 + params.surgeRedundancyPct / 100))} m³/d)
                </span>
              </div>
              <input
                id="sim-surge-pct"
                type="range"
                min={0}
                max={30}
                step={1}
                value={params.surgeRedundancyPct}
                onChange={(e) => updateParam('surgeRedundancyPct', Number(e.target.value))}
              />
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.72rem',
                  color: 'var(--text-muted)',
                }}
              >
                <span>0%</span>
                <span>20% default (240 m³/d)</span>
                <span>30% max</span>
              </div>
            </div>

            {/* 5. Ground Tank Storage Size */}
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: '0.4rem' }}>
                Ground Tank Storage Size (per Node)
              </div>
              <div
                className={`sim-seg-group-${scopeId}`}
                role="group"
                aria-label="Ground Tank Storage Size"
              >
                {TANK_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={`sim-seg-btn-${scopeId}`}
                    aria-pressed={params.tankSizeM3 === size}
                    onClick={() => updateParam('tankSizeM3', size)}
                  >
                    {size.toLocaleString()} m³
                  </button>
                ))}
              </div>
            </div>

            {/* 6. Simultaneous Node Outages */}
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '0.4rem',
                  gap: '0.5rem',
                }}
              >
                <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  Simultaneous Node Outages
                </span>
                {params.faultedNodeIds.length > 0 && (
                  <span className="status-pill status-pill--fault mono">
                    +{params.faultedNodeIds.length} map fault
                  </span>
                )}
              </div>
              <div
                className={`sim-seg-group-${scopeId}`}
                role="group"
                aria-label="Simultaneous Node Outages"
              >
                {OUTAGE_COUNTS.map((count) => (
                  <button
                    key={count}
                    type="button"
                    className={`sim-seg-btn-${scopeId}`}
                    aria-pressed={params.simultaneousOutages === count}
                    onClick={() => updateParam('simultaneousOutages', count)}
                  >
                    {count} {count === 1 ? 'Outage' : 'Outages'}
                  </button>
                ))}
              </div>
            </div>

            {/* 7. Phase II Asal Geothermal Hybrid */}
            <div
              style={{
                padding: '0.75rem 0.85rem',
                borderRadius: 'var(--radius-sm)',
                background: params.geothermalPhase2 ? '#ecfdf5' : 'var(--bg-surface-warm)',
                border: `1px solid ${params.geothermalPhase2 ? 'var(--emerald)' : 'var(--border)'}`,
              }}
            >
              <label
                htmlFor="sim-geothermal"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.6rem',
                  cursor: 'pointer',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  color: 'var(--navy)',
                }}
              >
                <input
                  id="sim-geothermal"
                  type="checkbox"
                  checked={params.geothermalPhase2}
                  onChange={(e) => updateParam('geothermalPhase2', e.target.checked)}
                  style={{ marginTop: '0.2rem', flexShrink: 0 }}
                />
                <span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Flame size={15} color="#d97706" aria-hidden="true" />
                    Phase II Asal Geothermal Hybrid (359–363°C)
                  </span>
                  <span
                    style={{
                      display: 'block',
                      fontWeight: 400,
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary)',
                      marginTop: '0.2rem',
                    }}
                  >
                    Adds 24/7 geothermal baseload, lowering coastal LCOW from $2.08/m³ to $1.48/m³.
                  </span>
                </span>
              </label>
            </div>
          </form>

          {/* Right Column: Live KPIs + Hydrograph + Comparison Bars */}
          <div style={{ display: 'grid', gap: '1.15rem', minWidth: 0 }}>
            {/* Live KPI Strip */}
            <div
              className="kpi-grid"
              aria-live="polite"
              aria-label="Live simulation KPIs"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 175px), 1fr))' }}
            >
              <div className="kpi-card kpi-card--teal">
                <div className="kpi-label">Drought Resilience Score</div>
                <div className="kpi-value mono">{result.droughtResilienceScore} / 100</div>
                <progress
                  max={100}
                  value={result.droughtResilienceScore}
                  aria-label="Drought Resilience Score out of 100"
                  style={{ width: '100%', height: '8px', marginTop: '0.4rem' }}
                />
              </div>

              <div className="kpi-card kpi-card--emerald">
                <div className="kpi-label">Population Protected</div>
                <div className="kpi-value mono">{result.populationProtected.toLocaleString()}</div>
                <div className="kpi-note">
                  Rural coverage: <strong>{result.ruralCoveragePct.toFixed(1)}%</strong> (vs. 47%
                  base)
                </div>
              </div>

              <div className="kpi-card">
                <div className="kpi-label">Minimum Node Reserve</div>
                <div className="kpi-value mono">{result.minReserveDays.toFixed(2)} days</div>
                <div className="kpi-note">
                  {params.tankSizeM3.toLocaleString()} m³ tank floor across active nodes
                </div>
              </div>

              <div
                className={`kpi-card ${
                  result.centralizedFailureDay !== null ? 'kpi-card--terracotta' : 'kpi-card--amber'
                }`}
              >
                <div className="kpi-label">Centralized vs. DSDN Failure</div>
                <div className="kpi-value mono" style={{ fontSize: '1.18rem' }}>
                  {result.centralizedFailureDay !== null
                    ? `Day ${result.centralizedFailureDay}`
                    : 'Stable'}{' '}
                  /{' '}
                  <span style={{ color: result.distributedFailureDay ? 'var(--terracotta)' : 'var(--emerald)' }}>
                    {result.distributedFailureDay !== null
                      ? `Day ${result.distributedFailureDay}`
                      : 'Zero Fail'}
                  </span>
                </div>
                <div className="kpi-note">First day &gt;20% supply deficit</div>
              </div>

              <div className="kpi-card kpi-card--amber">
                <div className="kpi-label">LCOW &amp; Tanker Trips</div>
                <div className="kpi-value mono">${result.effectiveLcowUsd.toFixed(2)}/m³</div>
                <div className="kpi-note" style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  <Truck size={13} aria-hidden="true" />
                  <span>{result.tankerTripsPerDay.toFixed(1)} mutual-aid trips/day (20 m³)</span>
                </div>
              </div>

              <div className="kpi-card kpi-card--teal">
                <div className="kpi-label">Network CAPEX</div>
                <div className="kpi-value mono">${result.networkCapexMillionUsd.toFixed(2)}M</div>
                <div className="kpi-note">vs. $90M Doraleh &amp; $339M Pipeline</div>
              </div>
            </div>

            {/* Ministerial Verdict Banner */}
            <div
              role="status"
              aria-live="polite"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.65rem',
                padding: '0.9rem 1.05rem',
                borderRadius: 'var(--radius-md)',
                background:
                  result.distributedFailureDay === null ? '#ecfdf5' : 'var(--terracotta-light)',
                border: `1px solid ${
                  result.distributedFailureDay === null ? 'var(--emerald)' : 'var(--terracotta)'
                }`,
                color: 'var(--navy)',
                fontSize: '0.92rem',
              }}
            >
              {result.distributedFailureDay === null ? (
                <CheckCircle2
                  size={18}
                  color="#059669"
                  aria-hidden="true"
                  style={{ flexShrink: 0, marginTop: '0.15rem' }}
                />
              ) : (
                <AlertOctagon
                  size={18}
                  color="#c2410c"
                  aria-hidden="true"
                  style={{ flexShrink: 0, marginTop: '0.15rem' }}
                />
              )}
              <div>
                <strong>Ministerial Verdict:</strong> {result.summaryVerdict}
              </div>
            </div>

            {/* Interactive SVG Hydrograph Chart */}
            <div className="dossier-card" style={{ minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '0.75rem',
                }}
              >
                <div>
                  <h3
                    style={{
                      margin: 0,
                      fontSize: '1.12rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                    }}
                  >
                    <Activity size={17} color="#0e7490" aria-hidden="true" />
                    <span>Daily Supply vs. Drought Decay Hydrograph (m³/day)</span>
                  </h3>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.75rem',
                    fontSize: '0.76rem',
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  <span style={{ color: 'var(--navy)' }}>--- Target Demand</span>
                  <span style={{ color: 'var(--teal-dark)', fontWeight: 700 }}>
                    ━ Distributed DSDN
                  </span>
                  <span style={{ color: 'var(--terracotta)', fontWeight: 700 }}>
                    ━ Centralized (44% NRW + Bottleneck)
                  </span>
                </div>
              </div>

              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                role="img"
                aria-label={`Hydrograph comparing target demand, centralized supply, and distributed DSDN supply across ${totalDays} days`}
                style={{
                  display: 'block',
                  width: '100%',
                  height: 'auto',
                  cursor: 'crosshair',
                  touchAction: 'pan-y',
                }}
                onMouseMove={(e) =>
                  handleChartPointer(e.clientX, e.currentTarget.getBoundingClientRect())
                }
                onClick={(e) =>
                  handleChartPointer(e.clientX, e.currentTarget.getBoundingClientRect())
                }
              >
                {/* Horizontal gridlines + Y labels */}
                {yTicks.map((val) => {
                  const y = yForVal(val);
                  return (
                    <g key={val}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={svgW - padR}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeWidth={1}
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize="11"
                        fontFamily="var(--font-mono)"
                      >
                        {val.toLocaleString()}
                      </text>
                    </g>
                  );
                })}

                {/* Axis lines */}
                <line
                  x1={padL}
                  y1={padT}
                  x2={padL}
                  y2={padT + plotH}
                  stroke="#94a3b8"
                  strokeWidth={1.2}
                />
                <line
                  x1={padL}
                  y1={padT + plotH}
                  x2={svgW - padR}
                  y2={padT + plotH}
                  stroke="#94a3b8"
                  strokeWidth={1.2}
                />

                {/* Distributed area fill */}
                <polygon points={distributedAreaPoints} fill="rgba(14, 116, 144, 0.12)" />

                {/* Centralized Deficit Zone shaded terracotta */}
                <polygon points={deficitAreaPoints} fill="rgba(194, 65, 12, 0.18)" />

                {/* Target Demand Line */}
                <polyline
                  fill="none"
                  stroke="#0b2545"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  points={demandLinePoints}
                />

                {/* Centralized Supply Line */}
                <polyline
                  fill="none"
                  stroke="#c2410c"
                  strokeWidth={2.5}
                  points={centralizedLinePoints}
                />

                {/* Distributed DSDN Supply Line */}
                <polyline
                  fill="none"
                  stroke="#0e7490"
                  strokeWidth={3}
                  points={distributedLinePoints}
                />

                {/* Centralized Failure Day Marker */}
                {centralFailX !== null && (
                  <g>
                    <line
                      x1={centralFailX}
                      y1={padT}
                      x2={centralFailX}
                      y2={padT + plotH}
                      stroke="#b91c1c"
                      strokeWidth={1.5}
                      strokeDasharray="3 3"
                    />
                    <rect
                      x={Math.min(svgW - padR - 134, Math.max(padL + 4, centralFailX + 4))}
                      y={padT + 4}
                      width={130}
                      height={20}
                      rx={4}
                      fill="#b91c1c"
                    />
                    <text
                      x={Math.min(svgW - padR - 69, Math.max(padL + 69, centralFailX + 69))}
                      y={padT + 17.5}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="10.5"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                    >
                      Central Fail: Day {result.centralizedFailureDay}
                    </text>
                  </g>
                )}

                {/* Inspected Day Scrub Line & Dots */}
                {inspectedPoint && (
                  <g>
                    <line
                      x1={inspectedX}
                      y1={padT}
                      x2={inspectedX}
                      y2={padT + plotH}
                      stroke="#0b2545"
                      strokeWidth={1.4}
                    />
                    <circle
                      cx={inspectedX}
                      cy={yForVal(inspectedPoint.distributedSupplyM3)}
                      r={4.5}
                      fill="#0e7490"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                    <circle
                      cx={inspectedX}
                      cy={yForVal(inspectedPoint.centralizedSupplyM3)}
                      r={4.5}
                      fill="#c2410c"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  </g>
                )}

                {/* X-Axis day ticks */}
                {xTickIndices.map((idx) => {
                  const pt = series[idx];
                  if (!pt) return null;
                  return (
                    <text
                      key={pt.day}
                      x={xForDayIdx(idx)}
                      y={padT + plotH + 18}
                      textAnchor="middle"
                      fill="#64748b"
                      fontSize="11"
                      fontFamily="var(--font-mono)"
                    >
                      Day {pt.day}
                    </text>
                  );
                })}

                <text
                  x={padL + plotW / 2}
                  y={svgH - 6}
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="11"
                >
                  Simulation Timeline (Hover chart or scrub slider below to inspect exact day)
                </text>
              </svg>

              {/* Keyboard/Touch Day Inspector Scrub Bar */}
              <div
                style={{
                  marginTop: '0.65rem',
                  paddingTop: '0.65rem',
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'grid',
                  gap: '0.55rem',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <label
                    htmlFor="sim-day-inspector"
                    className="mono"
                    style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--navy)' }}
                  >
                    Inspect Day {activeDayNumber} of {totalDays}:
                  </label>
                  <input
                    id="sim-day-inspector"
                    type="range"
                    min={1}
                    max={totalDays}
                    step={1}
                    value={activeDayNumber}
                    onChange={(e) => setSelectedDay(Number(e.target.value))}
                    style={{ flex: '1 1 200px' }}
                  />
                </div>

                {inspectedPoint && (
                  <div
                    aria-live="polite"
                    className="mono"
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.5rem 1rem',
                      fontSize: '0.78rem',
                      background: 'var(--bg-surface-warm)',
                      padding: '0.55rem 0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span>
                      <strong>Demand:</strong> {inspectedPoint.demandM3.toLocaleString()} m³/d
                    </span>
                    <span style={{ color: 'var(--teal-dark)' }}>
                      <strong>DSDN Supply:</strong>{' '}
                      {inspectedPoint.distributedSupplyM3.toLocaleString()} m³/d
                    </span>
                    <span style={{ color: 'var(--terracotta)' }}>
                      <strong>Centralized:</strong>{' '}
                      {inspectedPoint.centralizedSupplyM3.toLocaleString()} m³/d (Deficit:{' '}
                      {inspectedPoint.centralizedDeficitM3.toLocaleString()} m³/d)
                    </span>
                    <span>
                      <strong>Avg Tank:</strong> {inspectedPoint.avgTankFillPct.toFixed(1)}%
                    </span>
                    <span>
                      <strong>Tanker Aid:</strong> {inspectedPoint.tankerDispatchesM3.toFixed(0)}{' '}
                      m³/d
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Tank Reserve & LCOW Comparison Bars */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))',
                gap: '1rem',
              }}
            >
              {/* Tank Reserve Stability */}
              <div className="dossier-card">
                <h3 style={{ fontSize: '1.05rem', marginBottom: '0.75rem' }}>
                  Day {totalDays} Tank Reserve Stability
                </h3>
                <div style={{ display: 'grid', gap: '0.8rem' }}>
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.84rem',
                        marginBottom: '0.25rem',
                      }}
                    >
                      <label htmlFor="tank-avg-progress">Average Network Tank Fill</label>
                      <span className="mono" style={{ fontWeight: 700 }}>
                        {finalPoint ? finalPoint.avgTankFillPct.toFixed(1) : '0.0'}%
                      </span>
                    </div>
                    <progress
                      id="tank-avg-progress"
                      max={100}
                      value={finalPoint ? finalPoint.avgTankFillPct : 0}
                      style={{ width: '100%', height: '10px' }}
                    />
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.84rem',
                        marginBottom: '0.25rem',
                      }}
                    >
                      <label htmlFor="tank-min-progress">Minimum Node Tank Fill</label>
                      <span className="mono" style={{ fontWeight: 700 }}>
                        {finalPoint ? finalPoint.minTankFillPct.toFixed(1) : '0.0'}%
                      </span>
                    </div>
                    <progress
                      id="tank-min-progress"
                      max={100}
                      value={finalPoint ? finalPoint.minTankFillPct : 0}
                      style={{ width: '100%', height: '10px' }}
                    />
                  </div>

                  <div
                    className="mono"
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary)',
                      background: 'var(--bg-surface-warm)',
                      padding: '0.5rem 0.65rem',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    Total Network Storage:{' '}
                    <strong>
                      {(params.deployedNodes * params.tankSizeM3).toLocaleString()} m³
                    </strong>{' '}
                    ({result.minReserveDays.toFixed(2)} days minimum reserve floor)
                  </div>
                </div>
              </div>

              {/* LCOW Benchmark Comparison */}
              <div className="dossier-card">
                <h3 style={{ fontSize: '1.05rem', marginBottom: '0.75rem' }}>
                  Levelized Cost of Water (LCOW $/m³)
                </h3>
                <div style={{ display: 'grid', gap: '0.7rem' }}>
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.84rem',
                        marginBottom: '0.2rem',
                      }}
                    >
                      <span>
                        <strong>Configured DSDN Network</strong>
                      </span>
                      <span className="mono" style={{ fontWeight: 700, color: 'var(--teal-dark)' }}>
                        ${result.effectiveLcowUsd.toFixed(2)}/m³
                      </span>
                    </div>
                    <progress
                      max={maxLcowChart}
                      value={Math.min(maxLcowChart, result.effectiveLcowUsd)}
                      aria-label={`Configured DSDN LCOW ${result.effectiveLcowUsd.toFixed(2)} dollars per cubic meter`}
                      style={{ width: '100%', height: '10px' }}
                    />
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.84rem',
                        marginBottom: '0.2rem',
                      }}
                    >
                      <span>Ethiopia Pipeline (16% cap.)</span>
                      <span className="mono" style={{ fontWeight: 700, color: 'var(--amber)' }}>
                        {pipelineBenchmark?.displayRange ?? '$4.50–$7.80/m³'}
                      </span>
                    </div>
                    <div
                      style={{
                        height: '10px',
                        borderRadius: '999px',
                        background: 'var(--border-subtle)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.min(100, ((pipelineBenchmark?.lcowMidUsd ?? 6.15) / maxLcowChart) * 100)}%`,
                          height: '100%',
                          background: 'var(--amber)',
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.84rem',
                        marginBottom: '0.2rem',
                      }}
                    >
                      <span>Private Rural Tankers</span>
                      <span className="mono" style={{ fontWeight: 700, color: 'var(--terracotta)' }}>
                        ${(tankerBenchmark?.lcowMidUsd ?? 8.0).toFixed(2)}/m³ ($4–$12)
                      </span>
                    </div>
                    <div
                      style={{
                        height: '10px',
                        borderRadius: '999px',
                        background: 'var(--border-subtle)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.min(100, ((tankerBenchmark?.lcowMidUsd ?? 8.0) / maxLcowChart) * 100)}%`,
                          height: '100%',
                          background: 'var(--terracotta)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
