import { Building2, CheckCircle2, Landmark, ShieldCheck } from 'lucide-react';
import { RISK_MATRIX } from '../../data/djiboutiData';

function severityPillClass(severity: 'High' | 'Medium-High' | 'Medium'): string {
  if (severity === 'High') return 'status-pill status-pill--fault';
  if (severity === 'Medium-High') return 'status-pill status-pill--surge';
  return 'status-pill status-pill--teal';
}

export function GovernanceRisks() {
  return (
    <section className="dossier-section" aria-labelledby="governance-heading">
      <div className="dossier-container">
        <header className="section-header">
          <div className="section-kicker">
            <Landmark size={14} aria-hidden="true" />
            <span>06 · Sovereign Governance, Financing &amp; Risk Matrix</span>
          </div>
          <h2 id="governance-heading" className="section-title">
            Institutional Alignment, Blended Climate Finance &amp; Risk Controls
          </h2>
          <p className="section-subtitle">
            Technical resilience requires clear institutional ownership. The DSDN charter aligns{' '}
            <strong>MAEPE-RH</strong>, <strong>ONEAD</strong>, and the{' '}
            <strong>$35M World Bank DJIRESA</strong> program with concessional climate capital from{' '}
            <strong>GCF, AfDB, AFD, and IsDB</strong>.
          </p>
        </header>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
            gap: '1rem',
            marginBottom: '2.25rem',
          }}
        >
          <article className="kpi-card">
            <div className="kpi-label">National Policy Anchor</div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem' }}>MAEPE-RH</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Ministry of Agriculture, Water, Livestock &amp; Fisheries leads coastal/inland site
              concessions, borehole permitting, and Inter-Ministerial Steering oversight.
            </p>
          </article>

          <article className="kpi-card kpi-card--teal">
            <div className="kpi-label">Utility &amp; Technical Operator</div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem' }}>ONEAD</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Operates the Djibouti City Central Spare Parts Warehouse, mobile O&amp;M workshop
              dispatch (&lt;48 hr SLA), WHO potable water QA, and Phase III municipal tie-ins.
            </p>
          </article>

          <article className="kpi-card kpi-card--amber">
            <div className="kpi-label">Urban NRW Synergy</div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem' }}>World Bank DJIRESA ($35M)</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Rehabilitates urban distribution mains to curb 44% NRW leakage while DSDN immediately
              secures peri-urban and rural nodes outside piped reach.
            </p>
          </article>

          <article className="kpi-card kpi-card--emerald">
            <div className="kpi-label">Blended Sovereign Capital</div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem' }}>GCF · AfDB · AFD · IsDB</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Concessional climate adaptation grants cover Phase 1 ($2.3M) and Phase 2 ($7.6M
              cumulative) CAPEX while D-Money kiosk escrow self-funds 100% of ongoing O&amp;M.
            </p>
          </article>
        </div>

        <h3 id="risk-matrix-heading" style={{ fontSize: '1.25rem', marginBottom: '0.75rem' }}>
          Ministerial Risk &amp; Engineered Mitigation Matrix
        </h3>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="risk-matrix-heading"
          className="table-wrapper"
          style={{ marginBottom: '2.25rem' }}
        >
          <table className="dossier-table">
            <caption>
              Table 6.1 — Technical, Environmental, Financial &amp; Institutional Risk Controls
            </caption>
            <thead>
              <tr>
                <th scope="col">Risk Factor</th>
                <th scope="col">Category</th>
                <th scope="col">Severity</th>
                <th scope="col">Trigger Condition</th>
                <th scope="col">Engineered Mitigation</th>
                <th scope="col">Governance Owner</th>
              </tr>
            </thead>
            <tbody>
              {RISK_MATRIX.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.risk}</th>
                  <td data-label="Category">{row.category}</td>
                  <td data-label="Severity">
                    <span className={severityPillClass(row.severity)}>{row.severity}</span>
                  </td>
                  <td data-label="Trigger">{row.triggerCondition}</td>
                  <td data-label="Mitigation">{row.engineeredMitigation}</td>
                  <td data-label="Owner">{row.governanceOwner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <aside
          aria-label="Final Ministerial Decision Summary"
          style={{
            background: 'linear-gradient(135deg, var(--navy) 0%, var(--navy-muted) 100%)',
            color: '#ffffff',
            borderRadius: 'var(--radius-lg)',
            padding: 'clamp(1.35rem, 3vw, 2rem)',
            border: '1px solid var(--teal)',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.75rem',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: '#2dd4bf',
              marginBottom: '0.6rem',
            }}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Final Ministerial Decision Summary · Approval Ready</span>
          </div>

          <h3
            style={{
              color: '#ffffff',
              fontSize: 'clamp(1.35rem, 2.4vw, 1.85rem)',
              marginBottom: '0.75rem',
            }}
          >
            10 distributed nodes at ~$7.6M deliver drought-proof coastal &amp; rural water security
            at &lt;1/10th Doraleh&apos;s CAPEX
          </h3>

          <p
            style={{
              color: '#e2e8f0',
              maxWidth: '78ch',
              marginTop: 0,
              marginBottom: '1.25rem',
              fontSize: '0.98rem',
            }}
          >
            By pairing drought-proof Gulf of Tadjourah solar SWRO (155 kWp PV, 300 kWh high-temp LFP
            BESS, isobaric ERD at 3.0 kWh/m³, N+1 dual 120 m³/d trains) with 1,000 m³ strategic
            ground storage, &lt;30 km mobile mutual aid, and ring-fenced D-Money O&amp;M escrow,
            Djibouti eliminates single-point failure while cutting rural water costs by up to 88%.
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
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.16)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.8rem 1rem',
              }}
            >
              <div
                className="mono"
                style={{ fontSize: '0.72rem', color: '#93c5fd', textTransform: 'uppercase' }}
              >
                Capital Efficiency
              </div>
              <div className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, color: '#2dd4bf' }}>
                $7.6M vs. $90M
              </div>
              <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                8.4% of Doraleh SWRO CAPEX; 2.2% of Ethiopia Pipeline
              </div>
            </div>

            <div
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.16)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.8rem 1rem',
              }}
            >
              <div
                className="mono"
                style={{ fontSize: '0.72rem', color: '#93c5fd', textTransform: 'uppercase' }}
              >
                Immediate Phase 1 Launch
              </div>
              <div className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, color: '#fbbf24' }}>
                3 Pilot Nodes ($2.3M)
              </div>
              <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                Sagallou, Balbala North &amp; Ali Sabieh within 18 months
              </div>
            </div>

            <div
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.16)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.8rem 1rem',
              }}
            >
              <div
                className="mono"
                style={{ fontSize: '0.72rem', color: '#93c5fd', textTransform: 'uppercase' }}
              >
                Long-Term Decarbonization
              </div>
              <div className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, color: '#ffffff' }}>
                Asal Geothermal $1.48/m³
              </div>
              <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                Phase III 359–363°C baseload tie-in &amp; ONEAD integration
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: '1.1rem',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '1rem',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1px solid rgba(255, 255, 255, 0.16)',
              paddingTop: '0.9rem',
              fontSize: '0.84rem',
              color: '#cbd5e1',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Building2 size={15} aria-hidden="true" />
              <span>Joint Charter: MAEPE-RH · ONEAD · Ministry of Environment</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#2dd4bf' }}>
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>Ready for GCF / AfDB / World Bank DJIRESA Co-Financing Appraisal</span>
            </span>
          </div>
        </aside>
      </div>
    </section>
  );
}
