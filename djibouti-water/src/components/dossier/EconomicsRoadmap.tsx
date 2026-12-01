import { CalendarClock, Coins, Lock, Smartphone, TrendingDown } from 'lucide-react';
import {
  CAPEX_BREAKDOWN_COASTAL,
  CAPEX_BREAKDOWN_NETWORK,
  ROADMAP_PHASES,
} from '../../data/djiboutiData';
import type { SimulationParams, SimulationResult } from '../../types/model';

interface EconomicsRoadmapProps {
  params: SimulationParams;
  result: SimulationResult;
}

export function EconomicsRoadmap({ params, result }: EconomicsRoadmapProps) {
  const coastalCapexTotal = CAPEX_BREAKDOWN_COASTAL.reduce((sum, item) => sum + item.costUsd, 0);
  const networkCapexTotal = CAPEX_BREAKDOWN_NETWORK.reduce((sum, item) => sum + item.totalUsd, 0);
  const doralehSavingsM = Math.max(0, 90 - result.networkCapexMillionUsd);
  const doralehSharePct = (result.networkCapexMillionUsd / 90) * 100;

  return (
    <section className="dossier-section" aria-labelledby="economics-heading">
      <div className="dossier-container">
        <header className="section-header">
          <div className="section-kicker">
            <Coins size={14} aria-hidden="true" />
            <span>05 · Capital Economics, Escrow &amp; National Rollout</span>
          </div>
          <h2 id="economics-heading" className="section-title">
            Capital Efficiency, Ring-Fenced O&amp;M Escrow &amp; 60-Month Roadmap
          </h2>
          <p className="section-subtitle">
            Deploying 10 hardened desalination nodes plus a central spare-parts hub, 2 mobile
            workshop trucks, and 4 mutual-aid tankers requires <strong>$7.60M total CAPEX</strong>
            —less than one-tenth of Doraleh ($90M) and 2.2% of the Ethiopia pipeline ($339M).
          </p>
        </header>

        {/* Live configuration economics callout */}
        <aside
          aria-label="Live configuration capital and unit economics"
          className="dossier-card"
          style={{
            marginBottom: '2rem',
            borderLeft: '4px solid var(--teal)',
            background: 'linear-gradient(90deg, #f0f9ff 0%, #ffffff 35%)',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.75rem',
              marginBottom: '1rem',
            }}
          >
            <div>
              <div className="section-kicker" style={{ marginBottom: '0.2rem' }}>
                <TrendingDown size={14} aria-hidden="true" />
                <span>Live Simulator Configuration Telemetry</span>
              </div>
              <h3 style={{ margin: 0, fontSize: '1.15rem' }}>
                {params.deployedNodes} Active Nodes · {params.tankSizeM3.toLocaleString()} m³ Tanks ·{' '}
                {params.geothermalPhase2
                  ? 'Phase II Asal Geothermal Hybrid Active'
                  : '100% Solar PV + LFP BESS Baseline'}
              </h3>
            </div>
            <span className="status-pill status-pill--teal mono">
              {doralehSharePct.toFixed(1)}% of Doraleh CAPEX (${doralehSavingsM.toFixed(2)}M saved)
            </span>
          </div>

          <div className="kpi-grid">
            <div className="kpi-card kpi-card--teal">
              <div className="kpi-label">Configured Network CAPEX</div>
              <div className="kpi-value mono">${result.networkCapexMillionUsd.toFixed(2)}M</div>
              <div className="kpi-note">vs. $90.0M Doraleh SWRO &amp; $339.0M Ethiopia Pipeline</div>
            </div>

            <div className="kpi-card kpi-card--amber">
              <div className="kpi-label">Weighted Effective LCOW</div>
              <div className="kpi-value mono">${result.effectiveLcowUsd.toFixed(2)}/m³</div>
              <div className="kpi-note">
                {params.geothermalPhase2
                  ? 'Geothermal baseload active ($1.48/m³ coastal target)'
                  : 'Coastal $2.08/m³ & Inland BWRO $1.18/m³ blend'}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Annual Network O&amp;M</div>
              <div className="kpi-value mono">${result.annualOpexMillionUsd.toFixed(2)}M/yr</div>
              <div className="kpi-note">Self-funded via prepaid D-Money kiosk escrow</div>
            </div>

            <div className="kpi-card kpi-card--emerald">
              <div className="kpi-label">CO₂ Emissions Avoided</div>
              <div className="kpi-value mono">
                {result.co2AvoidedTonnesPerYear.toLocaleString()} t/yr
              </div>
              <div className="kpi-note">Displacing diesel generators &amp; long-haul tankers</div>
            </div>
          </div>
        </aside>

        {/* Single-Node Coastal CAPEX Table */}
        <h3 id="capex-coastal-heading" style={{ fontSize: '1.25rem', marginBottom: '0.75rem' }}>
          Single-Node Tier-1 Coastal Solar SWRO CAPEX ($635,000 Hardened Baseline)
        </h3>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="capex-coastal-heading"
          className="table-wrapper"
          style={{ marginBottom: '2.25rem' }}
        >
          <table className="dossier-table">
            <caption>
              Table 5.1 — Itemized Capital Expenditure for 1 Hardened Coastal Node (200 m³/d
              Nominal / 240 m³/d Surge, 1,000 m³ Tank)
            </caption>
            <thead>
              <tr>
                <th scope="col">Subsystem Component</th>
                <th scope="col">Hardened Engineering Specification</th>
                <th scope="col">Cost (USD)</th>
                <th scope="col">CAPEX Share</th>
              </tr>
            </thead>
            <tbody>
              {CAPEX_BREAKDOWN_COASTAL.map((item) => (
                <tr key={item.id}>
                  <th scope="row">{item.component}</th>
                  <td data-label="Specification">{item.specification}</td>
                  <td data-label="Cost (USD)" className="mono">
                    ${item.costUsd.toLocaleString()}
                  </td>
                  <td data-label="Share" className="mono">
                    {item.sharePct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: 'var(--bg-surface-alt)', fontWeight: 700 }}>
                <th scope="row" style={{ color: 'var(--navy)' }}>
                  Total Single Coastal Node CAPEX
                </th>
                <td data-label="Specification" style={{ color: 'var(--text-secondary)' }}>
                  Turnkey ISO-containerized, N+1 redundant, 45°C-rated
                </td>
                <td data-label="Cost (USD)" className="mono" style={{ color: 'var(--navy)' }}>
                  ${coastalCapexTotal.toLocaleString()}
                </td>
                <td data-label="Share" className="mono" style={{ color: 'var(--navy)' }}>
                  100.0%
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* 10-Node National Network CAPEX Table */}
        <h3 id="capex-network-heading" style={{ fontSize: '1.25rem', marginBottom: '0.75rem' }}>
          10-Node National Mutual-Aid Network CAPEX ($7.60M vs. $90M Doraleh)
        </h3>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="capex-network-heading"
          className="table-wrapper"
          style={{ marginBottom: '2.25rem' }}
        >
          <table className="dossier-table">
            <caption>
              Table 5.2 — Complete 10-Node National Infrastructure &amp; Mobile Maintenance Network
              Investment
            </caption>
            <thead>
              <tr>
                <th scope="col">Network Asset Category</th>
                <th scope="col">Quantity</th>
                <th scope="col">Unit Cost</th>
                <th scope="col">Total CAPEX</th>
                <th scope="col">Deployment Scope</th>
              </tr>
            </thead>
            <tbody>
              {CAPEX_BREAKDOWN_NETWORK.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.category}</th>
                  <td data-label="Quantity" className="mono">
                    {row.quantity}
                  </td>
                  <td data-label="Unit Cost" className="mono">
                    ${row.unitCostUsd.toLocaleString()}
                  </td>
                  <td data-label="Total CAPEX" className="mono" style={{ fontWeight: 700 }}>
                    ${row.totalUsd.toLocaleString()}
                  </td>
                  <td data-label="Scope">{row.notes}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: 'var(--bg-surface-alt)', fontWeight: 700 }}>
                <th scope="row" style={{ color: 'var(--navy)' }}>
                  Complete 10-Node National Program
                </th>
                <td data-label="Quantity" className="mono">
                  10 Nodes + Hub + Fleet
                </td>
                <td data-label="Unit Cost" className="mono">
                  —
                </td>
                <td data-label="Total CAPEX" className="mono" style={{ color: 'var(--teal-dark)' }}>
                  ${(networkCapexTotal / 1_000_000).toFixed(2)}M (${networkCapexTotal.toLocaleString()})
                </td>
                <td data-label="Scope">
                  &lt;1/10th Doraleh ($90M) · 39,000+ residents protected
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Smart Prepaid Kiosk & Ring-Fenced O&M Escrow */}
        <article
          className="dossier-card"
          style={{
            marginBottom: '2.25rem',
            borderTop: '4px solid var(--amber)',
            background: 'linear-gradient(180deg, #fffbeb 0%, #ffffff 30%)',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.75rem',
              marginBottom: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Smartphone size={20} color="#d97706" aria-hidden="true" />
              <h3 style={{ margin: 0, fontSize: '1.22rem' }}>
                Smart Prepaid Kiosk &amp; Ring-Fenced O&amp;M Escrow Architecture
              </h3>
            </div>
            <span className="status-pill status-pill--surge mono">
              <Lock size={13} aria-hidden="true" />
              <span>$0.90–$1.40/m³ vs. $4–$12/m³ Tankers</span>
            </span>
          </div>

          <p style={{ margin: '0 0 1rem', color: 'var(--text-secondary)', maxWidth: '78ch' }}>
            Rural desalination fails when cash collections evaporate before membrane replacement.
            Every DSDN node integrates an automated <strong>D-Money mobile prepaid kiosk</strong>{' '}
            delivering WHO-grade remineralized water at <strong>$0.90–$1.40/m³</strong>—cutting
            household water bills by <strong>75–88%</strong> compared to informal diesel tankers
            ($4–$12/m³) while routing 100% of tariffs directly into an audited ring-fenced O&amp;M
            escrow.
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
              gap: '0.85rem',
            }}
          >
            <div
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-warm)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div className="mono" style={{ fontWeight: 700, color: 'var(--navy)' }}>
                35% · Caretaker Stipends
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                Direct monthly salary for 20–30 certified local operators performing daily SDI,
                chlorine, and solar checks.
              </div>
            </div>

            <div
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-warm)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div className="mono" style={{ fontWeight: 700, color: 'var(--teal-dark)' }}>
                35% · Membrane &amp; BESS Reserve
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                Dedicated sinking fund for 5–7 year RO element swaps, antiscalant, calcite media, and
                10-year LFP cell refresh.
              </div>
            </div>

            <div
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-warm)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div className="mono" style={{ fontWeight: 700, color: 'var(--amber)' }}>
                20% · Mobile O&amp;M SLA Pool
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                Funds Central Spare Parts Warehouse replenishment and &lt;48 hr Mobile Workshop Truck
                emergency dispatches.
              </div>
            </div>

            <div
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-warm)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div className="mono" style={{ fontWeight: 700, color: 'var(--emerald)' }}>
                10% · Mutual-Aid Tanker Fund
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                Covers 20 m³ food-grade tanker dispatch fuel during inland drought deficits or N+1
                scheduled train overhauls.
              </div>
            </div>
          </div>
        </article>

        {/* 3-Phase 60-Month Roadmap */}
        <div style={{ marginBottom: '0.9rem' }}>
          <div className="section-kicker" style={{ marginBottom: '0.2rem' }}>
            <CalendarClock size={14} aria-hidden="true" />
            <span>Sovereign Implementation Schedule</span>
          </div>
          <h3 style={{ fontSize: '1.25rem', margin: 0 }}>
            3-Phase, 60-Month National Rollout Roadmap
          </h3>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
            gap: '1rem',
          }}
        >
          {ROADMAP_PHASES.map((phase) => {
            const borderTopColor =
              phase.phase === 1
                ? 'var(--teal)'
                : phase.phase === 2
                  ? 'var(--navy)'
                  : 'var(--amber)';

            return (
              <article
                key={phase.phase}
                className="dossier-card"
                style={{
                  borderTop: `4px solid ${borderTopColor}`,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '0.5rem',
                    }}
                  >
                    <span className="status-pill status-pill--teal mono">{phase.timeframe}</span>
                    <span className="mono" style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--navy)' }}>
                      {phase.capexLabel}
                    </span>
                  </div>

                  <h4 style={{ fontSize: '1.1rem', marginBottom: '0.35rem' }}>{phase.title}</h4>
                  <div
                    className="mono"
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--teal-dark)',
                      marginBottom: '0.65rem',
                      fontWeight: 600,
                    }}
                  >
                    {phase.nodeCountLabel}
                  </div>

                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: '1.15rem',
                      color: 'var(--text-secondary)',
                      fontSize: '0.88rem',
                      display: 'grid',
                      gap: '0.35rem',
                    }}
                  >
                    {phase.objectives.map((obj, idx) => (
                      <li key={idx}>{obj}</li>
                    ))}
                  </ul>
                </div>

                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: '0.65rem',
                    fontSize: '0.84rem',
                    color: 'var(--navy)',
                  }}
                >
                  <strong>Gate Deliverable:</strong> {phase.deliverables}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
