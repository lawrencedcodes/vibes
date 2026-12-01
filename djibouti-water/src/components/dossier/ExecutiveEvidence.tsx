import { AlertTriangle, CheckCircle2, Droplets, ShieldAlert, Truck, Wrench } from 'lucide-react';
import { CENTRALIZED_PROBLEMS, HARDENING_AUDIT_ROWS } from '../../data/djiboutiData';

export function ExecutiveEvidence() {
  return (
    <section className="dossier-section" aria-labelledby="evidence-heading">
      <div className="dossier-container">
        <header className="section-header">
          <div className="section-kicker">
            <Droplets size={14} aria-hidden="true" />
            <span>01 · Strategic Diagnosis &amp; Engineering Audit</span>
          </div>
          <h2 id="evidence-heading" className="section-title">
            Why Nodes, Not Giants: Structural Crisis &amp; Hardened Remediation
          </h2>
          <p className="section-subtitle">
            With only <strong>185 m³/capita/year</strong> of renewable freshwater—far below the{' '}
            <strong>500 m³ UN absolute scarcity threshold</strong>—Djibouti faces a{' '}
            <strong>77,000 m³/day projected deficit</strong> against <strong>74,000 m³/day</strong>{' '}
            current demand. Centralized megaprojects leave rural and peri-urban settlements exposed to
            grid bottlenecks, 44% pipe losses, and multi-year drought decay.
          </p>
        </header>

        <div className="kpi-grid" style={{ marginBottom: '1.75rem' }}>
          <div className="kpi-card kpi-card--terracotta">
            <div className="kpi-label">Renewable Water Scarcity</div>
            <div className="kpi-value mono">185 m³/yr</div>
            <div className="kpi-note">
              63% below the 500 m³/capita/yr UN absolute water scarcity threshold
            </div>
          </div>

          <div className="kpi-card kpi-card--terracotta">
            <div className="kpi-label">National Supply Gap</div>
            <div className="kpi-value mono">77,000 m³/d</div>
            <div className="kpi-note">
              Projected structural deficit against 74,000 m³/day national demand
            </div>
          </div>

          <div className="kpi-card kpi-card--amber">
            <div className="kpi-label">Ethiopia Pipeline Utilization</div>
            <div className="kpi-value mono">4–21%</div>
            <div className="kpi-note">
              16% baseline throughput on a $339M, 220 km cross-border pipeline
            </div>
          </div>

          <div className="kpi-card kpi-card--teal">
            <div className="kpi-label">Urban NRW &amp; Rural Gap</div>
            <div className="kpi-value mono">44% / 47%</div>
            <div className="kpi-note">
              44% urban Non-Revenue Water loss; only 47% rural access vs. 83% urban
            </div>
          </div>
        </div>

        <h3
          id="centralized-problems-heading"
          style={{ fontSize: '1.25rem', marginBottom: '0.75rem' }}
        >
          Centralized Single-Point Vulnerabilities vs. Distributed Remedies
        </h3>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="centralized-problems-heading"
          className="table-wrapper"
          style={{ marginBottom: '2.25rem' }}
        >
          <table className="dossier-table">
            <caption>
              Table 1.1 — Structural Vulnerabilities of Centralized Infrastructure and Distributed
              DSDN Countermeasures
            </caption>
            <thead>
              <tr>
                <th scope="col">Vulnerability</th>
                <th scope="col">Observed Metric</th>
                <th scope="col">Benchmark</th>
                <th scope="col">System Impact</th>
                <th scope="col">Distributed Remedy</th>
              </tr>
            </thead>
            <tbody>
              {CENTRALIZED_PROBLEMS.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.title}</th>
                  <td data-label="Metric">
                    <span className="status-pill status-pill--fault">{row.metric}</span>
                  </td>
                  <td data-label="Benchmark" className="mono">
                    {row.thresholdOrBenchmark}
                  </td>
                  <td data-label="System Impact">{row.systemImpact}</td>
                  <td data-label="Distributed Remedy">{row.distributedRemedy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            gap: '0.75rem',
            marginBottom: '0.75rem',
          }}
        >
          <div>
            <div className="section-kicker" style={{ marginBottom: '0.25rem' }}>
              <ShieldAlert size={14} aria-hidden="true" />
              <span>Technical Due Diligence · Concept Hardening</span>
            </div>
            <h3 id="hardening-audit-heading" style={{ fontSize: '1.25rem', margin: 0 }}>
              Engineering Hardening Audit (Initial Draft → Ministerial Spec Rev 2.4)
            </h3>
          </div>
          <span className="status-pill status-pill--nominal">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>6 Critical Failure Modes Remediated</span>
          </span>
        </div>

        <p style={{ color: 'var(--text-secondary)', marginTop: 0, marginBottom: '1rem', maxWidth: '78ch' }}>
          Early concept notes proposed 30 kWc solar arrays and single-train RO skids. Independent
          thermodynamic, marine, and institutional stress-testing upgraded every subsystem into a
          45°C-rated, N+1 redundant, zero-aquifer-harm ministerial standard.
        </p>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="hardening-audit-heading"
          className="table-wrapper"
          style={{ marginBottom: '2.25rem' }}
        >
          <table className="dossier-table">
            <caption>
              Table 1.2 — Engineering Hardening Audit: Resolving Energy Under-Sizing, Biofouling,
              Brine Plumes &amp; O&amp;M Leakage
            </caption>
            <thead>
              <tr>
                <th scope="col">Subsystem</th>
                <th scope="col">Initial Draft Concept</th>
                <th scope="col">Hardened Ministerial Spec (Rev 2.4)</th>
                <th scope="col">Engineering Rationale</th>
              </tr>
            </thead>
            <tbody>
              {HARDENING_AUDIT_ROWS.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.subsystem}</th>
                  <td data-label="Initial Draft">{row.initialDraft}</td>
                  <td data-label="Hardened Spec">
                    <strong style={{ color: 'var(--navy)' }}>{row.hardenedSpec}</strong>
                  </td>
                  <td data-label="Rationale">{row.engineeringRationale}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 style={{ fontSize: '1.25rem', marginBottom: '0.85rem' }}>
          Maintenance Networks Beat Long Pipelines
        </h3>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
            gap: '1rem',
          }}
        >
          <article
            className="dossier-card"
            style={{
              borderTop: '4px solid var(--terracotta)',
              background: 'linear-gradient(180deg, #fff7ed 0%, #ffffff 32%)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                marginBottom: '0.65rem',
              }}
            >
              <span className="status-pill status-pill--fault">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>Centralized Single-Point Bet</span>
              </span>
              <span className="mono" style={{ fontWeight: 700, color: 'var(--terracotta)' }}>
                $339M · 220 km
              </span>
            </div>
            <h4 style={{ fontSize: '1.12rem', marginBottom: '0.5rem' }}>
              Cross-Border Pipeline &amp; Mega-Plant Vulnerability
            </h4>
            <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
              Long-distance transmission requires uninterrupted high-voltage pumping across 220 km
              and feeds municipal networks losing <strong>44% to NRW leakage</strong>. When power
              constrained, utilization collapses to <strong>4–21%</strong>.
            </p>
            <ul
              style={{
                margin: 0,
                paddingLeft: '1.15rem',
                color: 'var(--text-secondary)',
                fontSize: '0.88rem',
              }}
            >
              <li>$339M Ethiopia pipeline stranded at 16% baseline flow</li>
              <li>$90M Doraleh plant concentration creates single-corridor risk</li>
              <li>Zero inherent buffer for remote coastal &amp; pastoral settlements</li>
            </ul>
          </article>

          <article
            className="dossier-card"
            style={{
              borderTop: '4px solid var(--teal)',
              background: 'linear-gradient(180deg, #f0f9ff 0%, #ffffff 32%)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                marginBottom: '0.65rem',
              }}
            >
              <span className="status-pill status-pill--teal">
                <Wrench size={13} aria-hidden="true" />
                <span>Distributed Mutual-Aid Architecture</span>
              </span>
              <span className="mono" style={{ fontWeight: 700, color: 'var(--teal-dark)' }}>
                &lt;30 km · &lt;48 hr SLA
              </span>
            </div>
            <h4 style={{ fontSize: '1.12rem', marginBottom: '0.5rem' }}>
              Mobile O&amp;M Fleet + &lt;30 km Tanker Mutual Aid
            </h4>
            <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
              Instead of vulnerable transmission pipes, each node stores{' '}
              <strong>1,000 m³ (5 days reserve)</strong> on-site and sits within{' '}
              <strong>18–30 km</strong> of its nearest neighbor, backed by 2 Mobile O&amp;M Workshop
              Trucks and a pre-staged Central Spare Parts Hub.
            </p>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.5rem',
                fontSize: '0.82rem',
              }}
            >
              <span className="status-pill status-pill--nominal">
                <Truck size={13} aria-hidden="true" />
                <span>4 × 20 m³ Food-Grade Tankers</span>
              </span>
              <span className="status-pill status-pill--nominal">
                <span>20–30 Certified Caretakers</span>
              </span>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
