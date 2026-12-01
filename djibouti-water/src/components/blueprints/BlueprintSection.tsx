import { Compass, Map } from 'lucide-react';
import type { SimulationParams, SimulationResult } from '../../types/model';
import { NodeBlueprintCAD } from './NodeBlueprintCAD';
import { DjiboutiNetworkMap } from './DjiboutiNetworkMap';

export function BlueprintSection(props: {
  params: SimulationParams;
  result: SimulationResult;
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  onToggleNodeFault: (id: string) => void;
}) {
  const { params, result, selectedNodeId, onSelectNode, onToggleNodeFault } = props;

  return (
    <section className="dossier-section" aria-labelledby="blueprints-heading">
      <div className="dossier-container">
        <header className="section-header">
          <div className="section-kicker">
            <Compass size={14} aria-hidden="true" />
            <span>Section 02 · Hardened Engineering Blueprints &amp; National Topology</span>
          </div>
          <h2 id="blueprints-heading" className="section-title">
            Modular CAD Site Plans &amp; Strategic Republic of Djibouti Map
          </h2>
          <p className="section-subtitle">
            Every node standardizes around containerized N+1 trains, Isobaric Energy Recovery Devices (3.0 kWh/m³),
            and autonomous {params.tankSizeM3.toLocaleString()} m³ storage tanks linked across &lt;30 km mutual-aid corridors.
          </p>
        </header>

        {/* Part A: Architectural & Engineering CAD Drafting Board */}
        <div style={{ marginBottom: '2.75rem' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: '0.5rem',
              marginBottom: '0.85rem',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--navy)' }}>
              A. Architectural &amp; Hydraulic CAD Drafting Board
            </h3>
            <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              REV 2.4 · 8 INTERACTIVE SUBSYSTEM PINS PER SHEET
            </span>
          </div>
          <NodeBlueprintCAD params={params} />
        </div>

        {/* Part B: National Strategic Infrastructure Map */}
        <div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: '0.5rem',
              marginBottom: '0.85rem',
            }}
          >
            <h3
              style={{
                margin: 0,
                fontSize: '1.25rem',
                color: 'var(--navy)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
              }}
            >
              <Map size={18} aria-hidden="true" style={{ color: 'var(--teal)' }} />
              <span>B. Republic of Djibouti National Network &amp; Mutual-Aid Corridors</span>
            </h3>
            <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              CLICK ANY NODE TO INSPECT OR SIMULATE OUTAGE RECOVERY
            </span>
          </div>
          <DjiboutiNetworkMap
            params={params}
            result={result}
            selectedNodeId={selectedNodeId}
            onSelectNode={onSelectNode}
            onToggleNodeFault={onToggleNodeFault}
          />
        </div>
      </div>
    </section>
  );
}
