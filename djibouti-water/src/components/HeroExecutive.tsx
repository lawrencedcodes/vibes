import { ArrowDownRight, Compass, ShieldCheck, Sliders } from 'lucide-react';
import type { SimulationParams, SimulationResult } from '../types/model';

interface HeroExecutiveProps {
  params: SimulationParams;
  result: SimulationResult;
}

export function HeroExecutive({ params, result }: HeroExecutiveProps) {
  return (
    <section id="top" className="hero-section" aria-labelledby="hero-heading">
      <div className="dossier-container">
        <div className="hero-grid">
          <div>
            <div className="hero-classification">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>MAEPE-RH / ONEAD · Technical &amp; Financial Feasibility Rev 2.4</span>
            </div>

            <h1 id="hero-heading" className="hero-title">
              Hardened Distributed Solar Desalination for Drought-Proof National Water Security
            </h1>

            <p className="hero-lead">
              With only <strong>185 m³/capita/year</strong> of renewable freshwater—far below the{' '}
              <strong>500 m³ UN absolute scarcity threshold</strong>—Djibouti cannot rely on single-point
              megaprojects. A <strong>10-node, $7.6M</strong> solar-powered desalination and mutual-aid
              network delivers resilient coastal and rural supply at <strong>&lt;1/10th the CAPEX</strong>{' '}
              of Doraleh ($90M) and bypasses the $339M Ethiopia pipeline bottlenecking at 16% capacity.
            </p>

            <div className="hero-actions no-print">
              <a href="#simulator" className="btn-primary">
                <Sliders size={16} aria-hidden="true" />
                <span>Launch Drought Stress-Test</span>
              </a>
              <a href="#blueprints" className="btn-secondary">
                <Compass size={16} aria-hidden="true" />
                <span>Inspect CAD Blueprints &amp; Map</span>
                <ArrowDownRight size={16} aria-hidden="true" />
              </a>
            </div>

            <div className="hero-verdict-strip" role="note" aria-label="Active simulation verdict">
              <div>
                <strong>Active Scenario ({params.droughtDays}d drought, {params.deployedNodes} nodes):</strong>{' '}
                {result.summaryVerdict}
              </div>
            </div>
          </div>

          <aside className="hero-comparison-panel" aria-label="Strategic comparison snapshot">
            <h2>Centralized Megaprojects vs. Distributed Grid</h2>
            <p className="hero-comparison-sub">
              MINISTERIAL BASELINE &amp; LIVE MODEL ({params.deployedNodes} NODES · {params.tankSizeM3} m³ TANKS)
            </p>

            <div className="hero-stat-list">
              <div className="hero-stat-row">
                <span className="hero-stat-row__label">10-Node Network CAPEX vs. Doraleh SWRO</span>
                <span className="hero-stat-row__value hero-stat-row__value--teal">
                  ${result.networkCapexMillionUsd.toFixed(1)}M vs. $90.0M
                </span>
              </div>

              <div className="hero-stat-row">
                <span className="hero-stat-row__label">Ethiopia Cross-Border Pipeline ($339M)</span>
                <span className="hero-stat-row__value hero-stat-row__value--alert">
                  {params.ethiopiaPipelinePct}% Active Capacity
                </span>
              </div>

              <div className="hero-stat-row">
                <span className="hero-stat-row__label">Population Protected / Rural Coverage</span>
                <span className="hero-stat-row__value">
                  {result.populationProtected.toLocaleString()} ({result.ruralCoveragePct.toFixed(0)}%)
                </span>
              </div>

              <div className="hero-stat-row">
                <span className="hero-stat-row__label">Effective Distributed LCOW</span>
                <span className="hero-stat-row__value hero-stat-row__value--amber">
                  ${result.effectiveLcowUsd.toFixed(2)} / m³
                </span>
              </div>

              <div className="hero-stat-row">
                <span className="hero-stat-row__label">Drought Resilience Score ({params.droughtDays}d)</span>
                <span className="hero-stat-row__value hero-stat-row__value--teal">
                  {result.droughtResilienceScore.toFixed(0)} / 100
                </span>
              </div>
            </div>
          </aside>
        </div>

        <div className="kpi-grid" style={{ marginTop: '1.75rem' }} aria-label="Headline national water metrics">
          <div className="kpi-card kpi-card--terracotta">
            <div className="kpi-label">Renewable Water Scarcity</div>
            <div className="kpi-value">185 m³/yr</div>
            <div className="kpi-note">Per capita vs. 500 m³ UN absolute scarcity floor</div>
          </div>

          <div className="kpi-card kpi-card--teal">
            <div className="kpi-label">Total Surge Capacity</div>
            <div className="kpi-value mono">{result.totalSurgeCapacityM3.toLocaleString()} m³/d</div>
            <div className="kpi-note">
              Nominal {result.totalDailyCapacityM3.toLocaleString()} m³/d + {params.surgeRedundancyPct}% N+1 surge
            </div>
          </div>

          <div className="kpi-card kpi-card--emerald">
            <div className="kpi-label">Minimum Node Tank Reserve</div>
            <div className="kpi-value mono">{result.minReserveDays.toFixed(1)} days</div>
            <div className="kpi-note">Buffered by {params.tankSizeM3.toLocaleString()} m³ reflective ground tanks</div>
          </div>

          <div className="kpi-card kpi-card--amber">
            <div className="kpi-label">CO₂ Emissions Avoided</div>
            <div className="kpi-value mono">{result.co2AvoidedTonnesPerYear.toLocaleString()} t/yr</div>
            <div className="kpi-note">155 kWp bifacial PV + 300 kWh LFP BESS per coastal node</div>
          </div>
        </div>
      </div>
    </section>
  );
}
