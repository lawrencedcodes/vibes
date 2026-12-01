import { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  Droplets,
  MapPin,
  Power,
  RefreshCw,
  Sun,
  Truck,
  Wrench,
} from 'lucide-react';
import { DJIBOUTI_NODES } from '../../data/djiboutiData';
import type { DjiboutiNode, NodeStatus, SimulationParams, SimulationResult } from '../../types/model';

interface DjiboutiNetworkMapProps {
  params: SimulationParams;
  result: SimulationResult;
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  onToggleNodeFault: (id: string) => void;
}

interface LabelOffset {
  dx: number;
  dy: number;
  anchor: 'start' | 'end' | 'middle';
}

const NODE_LABEL_OFFSETS: Record<string, LabelOffset> = {
  'khor-angar': { dx: -16, dy: -4, anchor: 'end' },
  obock: { dx: -16, dy: 4, anchor: 'end' },
  tadjourah: { dx: 0, dy: -18, anchor: 'middle' },
  sagallou: { dx: -16, dy: -8, anchor: 'end' },
  'balbala-north': { dx: 18, dy: 4, anchor: 'start' },
  'arta-pk12': { dx: -16, dy: 4, anchor: 'end' },
  loyada: { dx: 18, dy: 8, anchor: 'start' },
  holhol: { dx: 18, dy: 6, anchor: 'start' },
  'ali-sabieh': { dx: -16, dy: 14, anchor: 'end' },
  dikhil: { dx: 0, dy: -18, anchor: 'middle' },
};

function getStatusColor(status: NodeStatus, deployed: boolean): { fill: string; stroke: string; label: string } {
  if (!deployed) {
    return { fill: '#334155', stroke: '#94A3B8', label: 'Undeployed (Planned)' };
  }
  switch (status) {
    case 'nominal':
      return { fill: '#059669', stroke: '#34D399', label: 'Nominal' };
    case 'surge':
      return { fill: '#D97706', stroke: '#FBBF24', label: 'Surge Active (120%)' };
    case 'fault':
      return { fill: '#C2410C', stroke: '#FB923C', label: 'Outage / Faulted' };
    case 'maintenance':
      return { fill: '#0E7490', stroke: '#38BDF8', label: 'Scheduled Maintenance' };
  }
}

export function DjiboutiNetworkMap({
  params,
  result,
  selectedNodeId,
  onSelectNode,
  onToggleNodeFault,
}: DjiboutiNetworkMapProps) {
  const nodeById = useMemo(() => {
    const map = new Map<string, DjiboutiNode>();
    for (const node of DJIBOUTI_NODES) {
      map.set(node.id, node);
    }
    return map;
  }, []);

  const selectedNode = nodeById.get(selectedNodeId) ?? DJIBOUTI_NODES[0];
  const selectedState = result.nodeStates[selectedNode.id];
  const isExplicitlyFaulted = params.faultedNodeIds.includes(selectedNode.id);
  const isCurrentlyFaulted = selectedState?.status === 'fault' || isExplicitlyFaulted;
  const selectedNeighbor = nodeById.get(selectedNode.nearestNeighborId);

  // Deduplicated <30 km mutual-aid corridor pairs
  const mutualAidPairs = useMemo(() => {
    const seen = new Set<string>();
    const pairs: Array<{ a: DjiboutiNode; b: DjiboutiNode; km: number }> = [];
    for (const node of DJIBOUTI_NODES) {
      const neighbor = nodeById.get(node.nearestNeighborId);
      if (!neighbor) continue;
      const key = [node.id, neighbor.id].sort().join('::');
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ a: node, b: neighbor, km: node.distanceToNeighborKm });
    }
    return pairs;
  }, [nodeById]);

  // Active tanker dispatch routes from simulation nodeStates
  const activeTankerRoutes = useMemo(() => {
    const routes: Array<{ from: DjiboutiNode; to: DjiboutiNode }> = [];
    for (const node of DJIBOUTI_NODES) {
      const state = result.nodeStates[node.id];
      if (!state?.receivingTankerFrom) continue;
      const supplier = nodeById.get(state.receivingTankerFrom);
      if (supplier) {
        routes.push({ from: supplier, to: node });
      }
    }
    return routes;
  }, [nodeById, result.nodeStates]);

  const effectiveTankReserveDays = selectedState
    ? selectedState.tankReserveDays
    : Number((params.tankSizeM3 / selectedNode.nominalCapacityM3).toFixed(1));

  const effectiveLcowDisplay =
    params.geothermalPhase2 && selectedNode.tier === 'coastal-swro'
      ? 1.48
      : selectedNode.lcowUsd;

  return (
    <div className="network-map-wrapper">
      <style>{`
        .map-split-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 1.25rem;
          align-items: start;
        }
        @media (min-width: 1024px) {
          .map-split-layout {
            grid-template-columns: minmax(0, 1.55fr) minmax(310px, 1fr);
          }
        }
      `}</style>

      <div className="map-split-layout">
        {/* Strategic Infrastructure SVG Map Stage */}
        <div className="blueprint-stage" style={{ minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              marginBottom: '0.6rem',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.74rem',
              color: '#BAE6FD',
              letterSpacing: '0.04em',
            }}
          >
            <span>REPUBLIC OF DJIBOUTI · STRATEGIC WATER &amp; ENERGY INFRASTRUCTURE</span>
            <span style={{ color: '#2DD4BF' }}>
              {Math.min(params.deployedNodes, 10)}/10 CORE NODES ACTIVE
              {params.deployedNodes > 10 ? ` (+${params.deployedNodes - 10} PHASE III EXPANSION)` : ''}
            </span>
          </div>

          <div className="blueprint-frame">
            <svg
              viewBox="0 0 800 520"
              role="img"
              aria-label="Strategic Infrastructure Map of the Republic of Djibouti showing 10 distributed desalination nodes, mutual-aid corridors, Lake Assal geothermal rift, and the 220 km Ethiopia pipeline"
              style={{
                width: '100%',
                height: 'auto',
                display: 'block',
                borderRadius: '0.375rem',
                backgroundColor: '#071426',
              }}
            >
              <defs>
                <pattern id="mapGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path
                    d="M 40 0 L 0 0 0 40"
                    fill="none"
                    stroke="rgba(56, 189, 248, 0.08)"
                    strokeWidth="0.75"
                  />
                </pattern>
                <radialGradient id="gulfGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#0E7490" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#071426" stopOpacity="0" />
                </radialGradient>
                <marker
                  id="tankerArrow"
                  markerWidth="8"
                  markerHeight="8"
                  refX="6"
                  refY="4"
                  orient="auto"
                >
                  <path d="M 0 1 L 7 4 L 0 7 Z" fill="#FBBF24" />
                </marker>
              </defs>

              {/* Sea Backdrop + Subtle Coordinate Grid */}
              <rect x="0" y="0" width="800" height="520" fill="#071B30" />
              <rect x="0" y="0" width="800" height="520" fill="url(#mapGrid)" />
              <ellipse cx="470" cy="265" rx="190" ry="95" fill="url(#gulfGlow)" />

              {/* Neighboring Territories (Subtle Context) */}
              {/* Eritrea North */}
              <path
                d="M 0 0 L 615 0 L 588 62 L 515 72 L 435 86 L 345 96 L 270 108 L 235 130 L 0 130 Z"
                fill="rgba(15, 23, 42, 0.55)"
              />
              {/* Ethiopia West & South */}
              <path
                d="M 0 130 L 235 130 L 195 195 L 158 250 L 135 315 L 162 355 L 230 410 L 290 428 L 355 442 L 385 466 L 430 476 L 430 520 L 0 520 Z"
                fill="rgba(15, 23, 42, 0.55)"
              />
              {/* Somalia Southeast */}
              <path
                d="M 430 476 L 465 458 L 515 415 L 550 372 L 645 430 L 720 520 L 430 520 Z"
                fill="rgba(15, 23, 42, 0.55)"
              />
              {/* Yemen / Arabian Peninsula Corner across Bab-el-Mandeb */}
              <path
                d="M 675 0 L 800 0 L 800 102 C 745 95, 705 62, 675 0 Z"
                fill="#0D1F38"
                stroke="#1E3A5F"
                strokeWidth="1.2"
              />
              <text x="744" y="42" fill="#64748B" fontSize="10" fontFamily="ui-monospace, monospace" textAnchor="middle">
                YEMEN
              </text>

              {/* Republic of Djibouti Sovereign Landmass */}
              <path
                d="M 588 62 L 594 82 L 582 110 L 570 144 L 552 174 L 505 195 L 445 218 L 386 244 L 342 260 L 324 272 L 345 290 L 395 305 L 425 316 L 468 302 L 482 314 L 478 330 L 495 336 L 550 372 L 515 415 L 465 458 L 430 476 L 385 466 L 355 442 L 290 428 L 230 410 L 162 355 L 135 315 L 158 250 L 195 195 L 235 130 L 270 108 L 345 96 L 435 86 L 515 72 Z"
                fill="#102744"
                stroke="#38BDF8"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />

              {/* International Dashed Borders */}
              <path
                d="M 235 130 L 270 108 L 345 96 L 435 86 L 515 72 L 588 62"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeDasharray="6 4"
              />
              <path
                d="M 235 130 L 195 195 L 158 250 L 135 315 L 162 355 L 230 410 L 290 428 L 355 442 L 385 466 L 430 476 L 465 458 L 515 415 L 550 372"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeDasharray="6 4"
              />

              {/* Geographic Labels */}
              <text x="395" y="54" fill="#64748B" fontSize="10.5" fontFamily="ui-monospace, monospace" letterSpacing="2" textAnchor="middle">
                ERITREA
              </text>
              <text x="95" y="275" fill="#64748B" fontSize="11" fontFamily="ui-monospace, monospace" letterSpacing="2.5" textAnchor="middle">
                ETHIOPIA
              </text>
              <text x="595" y="458" fill="#64748B" fontSize="10.5" fontFamily="ui-monospace, monospace" letterSpacing="2" textAnchor="middle">
                SOMALIA
              </text>
              <text x="678" y="132" fill="#7DD3FC" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                BAB-EL-MANDEB
              </text>
              <text x="678" y="145" fill="#38BDF8" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle" opacity="0.8">
                STRAIT · RED SEA
              </text>
              <text x="675" y="275" fill="#38BDF8" fontSize="9.5" fontFamily="ui-monospace, monospace" textAnchor="middle" opacity="0.8">
                GULF OF ADEN
              </text>
              <text x="415" y="274" fill="#7DD3FC" fontSize="9" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                GULF OF TADJOURAH
              </text>

              {/* Lake Abbe (SW Border Feature) */}
              <ellipse cx="164" cy="346" rx="14" ry="8" fill="#0E7490" fillOpacity="0.45" stroke="#38BDF8" strokeWidth="0.9" />
              <text x="164" y="366" fill="#94A3B8" fontSize="7.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                Lake Abbe
              </text>

              {/* Lake Assal Geothermal Rift (359-363°C Marker) */}
              <g>
                <ellipse
                  cx="296"
                  cy="266"
                  rx="16"
                  ry="10"
                  fill={params.geothermalPhase2 ? 'rgba(244, 63, 94, 0.38)' : 'rgba(56, 189, 248, 0.25)'}
                  stroke={params.geothermalPhase2 ? '#FB7185' : '#38BDF8'}
                  strokeWidth="1.4"
                />
                <circle
                  cx="296"
                  cy="266"
                  r="3.5"
                  fill={params.geothermalPhase2 ? '#FB7185' : '#FBBF24'}
                />
                <text
                  x="296"
                  y="246"
                  fill={params.geothermalPhase2 ? '#FECDD3' : '#FDE68A'}
                  fontSize="8.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  LAKE ASSAL RIFT
                </text>
                <text
                  x="296"
                  y="290"
                  fill={params.geothermalPhase2 ? '#FB7185' : '#FBBF24'}
                  fontSize="8"
                  fontFamily="ui-monospace, monospace"
                  textAnchor="middle"
                >
                  359–363°C {params.geothermalPhase2 ? '(ACTIVE)' : '(PHASE II)'}
                </text>
              </g>

              {/* 220 km Ethiopia Pipeline (Alert-Red Dashed Contrast) */}
              <g>
                <path
                  d="M 65 492 Q 190 456 270 432 Q 355 408 418 368 L 465 325"
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="2.8"
                  strokeDasharray="8 5"
                  opacity="0.9"
                />
                <rect
                  x="62"
                  y="462"
                  width="194"
                  height="38"
                  rx="4"
                  fill="rgba(127, 29, 29, 0.88)"
                  stroke="#F87171"
                  strokeWidth="1"
                />
                <text x="159" y="478" fill="#FECACA" fontSize="8.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  220 km ETHIOPIA PIPELINE ($339M)
                </text>
                <text x="159" y="492" fill="#FCA5A5" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  CURRENT: {params.ethiopiaPipelinePct}% CAP (4–21% HIST.)
                </text>
              </g>

              {/* <30 km Mutual-Aid Corridor Arcs */}
              {mutualAidPairs.map(({ a, b }) => {
                const midX = (a.mapX + b.mapX) / 2;
                const midY = (a.mapY + b.mapY) / 2 - 14;
                const aDeployed = result.nodeStates[a.id]?.deployed ?? true;
                const bDeployed = result.nodeStates[b.id]?.deployed ?? true;
                const activeCorridor = aDeployed && bDeployed;

                return (
                  <path
                    key={`${a.id}-${b.id}`}
                    d={`M ${a.mapX} ${a.mapY} Q ${midX} ${midY} ${b.mapX} ${b.mapY}`}
                    fill="none"
                    stroke={activeCorridor ? '#2DD4BF' : '#475569'}
                    strokeWidth={activeCorridor ? '1.6' : '1'}
                    strokeDasharray="4 4"
                    opacity={activeCorridor ? 0.65 : 0.35}
                  />
                );
              })}

              {/* Animated Tanker Dispatch Lines for Faulted Nodes */}
              {activeTankerRoutes.map(({ from, to }) => {
                const midX = (from.mapX + to.mapX) / 2;
                const midY = (from.mapY + to.mapY) / 2 - 18;
                return (
                  <g key={`tanker-${from.id}-${to.id}`}>
                    <path
                      d={`M ${from.mapX} ${from.mapY} Q ${midX} ${midY} ${to.mapX} ${to.mapY}`}
                      fill="none"
                      stroke="#FBBF24"
                      strokeWidth="3"
                      className="animated-flow-line"
                      markerEnd="url(#tankerArrow)"
                    />
                    <rect
                      x={midX - 34}
                      y={midY - 12}
                      width="68"
                      height="15"
                      rx="3"
                      fill="#78350F"
                      stroke="#FBBF24"
                      strokeWidth="0.9"
                    />
                    <text
                      x={midX}
                      y={midY - 1.5}
                      fill="#FEF3C7"
                      fontSize="7.5"
                      fontFamily="ui-monospace, monospace"
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      20m³ TANKER
                    </text>
                  </g>
                );
              })}

              {/* Djibouti City Central Spare Parts & Mobile O&M Hub */}
              <g transform="translate(488, 308)">
                <rect
                  x="-7"
                  y="-7"
                  width="14"
                  height="14"
                  rx="2.5"
                  fill="#0B2545"
                  stroke="#F8FAFC"
                  strokeWidth="1.5"
                />
                <circle cx="0" cy="0" r="2.5" fill="#38BDF8" />
                <text
                  x="13"
                  y="-4"
                  fill="#F8FAFC"
                  fontSize="8.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                >
                  DJIBOUTI CITY HUB
                </text>
                <text
                  x="13"
                  y="7"
                  fill="#7DD3FC"
                  fontSize="7.5"
                  fontFamily="ui-monospace, monospace"
                >
                  SPARES &amp; MOBILE O&amp;M (&lt;48h)
                </text>
              </g>

              {/* Plot All 10 DJIBOUTI_NODES */}
              {DJIBOUTI_NODES.map((node, index) => {
                const state = result.nodeStates[node.id];
                const deployed = state ? state.deployed : index < params.deployedNodes;
                const status: NodeStatus = state ? state.status : 'nominal';
                const tankFillPct = state ? Math.max(0, Math.min(100, state.tankFillPct)) : 85;
                const { fill, stroke } = getStatusColor(status, deployed);
                const isSelected = node.id === selectedNode.id;
                const labelPos = NODE_LABEL_OFFSETS[node.id] ?? { dx: 16, dy: 4, anchor: 'start' as const };
                const shortName = node.name
                  .replace(' Coastal Baseline', '')
                  .replace(' Peri-Urban', '')
                  .replace(' Relay Hub', '')
                  .replace(' Bay Node', '')
                  .replace(' Maritime Node', '')
                  .replace(' Corridor', '')
                  .replace(' Brackish Relay', '')
                  .replace(' North', '')
                  .replace(' Border Coast', '')
                  .replace(' Transit Relay', '');

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.mapX}, ${node.mapY})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.name}, ${deployed ? status : 'undeployed'}, tank ${Math.round(tankFillPct)} percent`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectNode(node.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectNode(node.id);
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    {/* Surge Pulsing Ring */}
                    {deployed && status === 'surge' && (
                      <circle
                        r="16"
                        fill="none"
                        stroke="#FBBF24"
                        strokeWidth="2.2"
                        className="node-surge-ring"
                      />
                    )}

                    {/* Fault Alert Halo */}
                    {deployed && status === 'fault' && (
                      <circle
                        r="16"
                        fill="rgba(234, 88, 12, 0.25)"
                        stroke="#FB923C"
                        strokeWidth="1.6"
                        strokeDasharray="3 2"
                      />
                    )}

                    {/* Selection Halo */}
                    {isSelected && (
                      <circle
                        r="19"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                        strokeDasharray="4 2"
                      />
                    )}

                    {/* Node Marker (Circle for Coastal SWRO, Diamond/Square for Inland BWRO) */}
                    {node.tier === 'coastal-swro' ? (
                      <circle
                        r="9.5"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth="2"
                        opacity={deployed ? 1 : 0.65}
                      />
                    ) : (
                      <rect
                        x="-8"
                        y="-8"
                        width="16"
                        height="16"
                        rx="3"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth="2"
                        opacity={deployed ? 1 : 0.65}
                      />
                    )}

                    {/* Mini Tank Fill Level Bar next to node */}
                    {deployed && (
                      <g transform="translate(12, -10)">
                        <rect
                          x="0"
                          y="0"
                          width="5"
                          height="20"
                          rx="1.5"
                          fill="#091526"
                          stroke="#64748B"
                          strokeWidth="0.8"
                        />
                        <rect
                          x="0.8"
                          y={20 - (tankFillPct / 100) * 18.4 - 0.8}
                          width="3.4"
                          height={(tankFillPct / 100) * 18.4}
                          rx="1"
                          fill={
                            tankFillPct < 35
                              ? '#FB923C'
                              : tankFillPct < 65
                                ? '#FBBF24'
                                : '#2DD4BF'
                          }
                        />
                      </g>
                    )}

                    {/* Node Label */}
                    <text
                      x={labelPos.dx}
                      y={labelPos.dy}
                      fill={deployed ? '#F8FAFC' : '#94A3B8'}
                      fontSize="9.5"
                      fontFamily="ui-monospace, monospace"
                      fontWeight={isSelected ? '700' : '600'}
                      textAnchor={labelPos.anchor}
                      style={{ paintOrder: 'stroke', stroke: '#071426', strokeWidth: 3 }}
                    >
                      {shortName}
                    </text>
                  </g>
                );
              })}

              {/* Map Legend */}
              <g transform="translate(18, 16)">
                <rect
                  x="0"
                  y="0"
                  width="224"
                  height="98"
                  rx="6"
                  fill="rgba(7, 20, 38, 0.9)"
                  stroke="#23436E"
                  strokeWidth="1"
                />
                <text x="12" y="18" fill="#BAE6FD" fontSize="8.5" fontFamily="ui-monospace, monospace" fontWeight="700">
                  NETWORK LEGEND · &lt;30 km CORRIDORS
                </text>
                <circle cx="18" cy="34" r="5" fill="#059669" stroke="#34D399" strokeWidth="1.2" />
                <text x="30" y="37" fill="#E2E8F0" fontSize="8.5" fontFamily="ui-monospace, monospace">
                  Tier-1 SWRO (Nominal)
                </text>
                <rect x="13" y="46" width="10" height="10" rx="2" fill="#059669" stroke="#34D399" strokeWidth="1.2" />
                <text x="30" y="54" fill="#E2E8F0" fontSize="8.5" fontFamily="ui-monospace, monospace">
                  Tier-2 Inland BWRO
                </text>
                <circle cx="18" cy="70" r="5" fill="#D97706" stroke="#FBBF24" strokeWidth="1.2" />
                <text x="30" y="73" fill="#FDE68A" fontSize="8.5" fontFamily="ui-monospace, monospace">
                  Surge (120%) + Tanker Aid
                </text>
                <circle cx="18" cy="86" r="5" fill="#C2410C" stroke="#FB923C" strokeWidth="1.2" />
                <text x="30" y="89" fill="#FED7AA" fontSize="8.5" fontFamily="ui-monospace, monospace">
                  Faulted / Undeployed (Gray)
                </text>
              </g>
            </svg>
          </div>
        </div>

        {/* Live Selected-Node Inspection Card */}
        <aside
          aria-live="polite"
          className="dossier-card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
          }}
        >
          {/* Quick Node Selector Dropdown / Pills */}
          <div>
            <label
              htmlFor="network-node-select"
              style={{
                display: 'block',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.72rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: 'var(--teal)',
                marginBottom: '0.35rem',
              }}
            >
              Inspect Regional Node (Click Map or Select)
            </label>
            <select
              id="network-node-select"
              value={selectedNode.id}
              onChange={(e) => onSelectNode(e.target.value)}
              style={{
                width: '100%',
                padding: '0.5rem 0.65rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border)',
                backgroundColor: '#FFFFFF',
                color: 'var(--navy)',
                fontWeight: 600,
                fontSize: '0.9rem',
              }}
            >
              {DJIBOUTI_NODES.map((n, idx) => {
                const st = result.nodeStates[n.id];
                const isDep = st ? st.deployed : idx < params.deployedNodes;
                return (
                  <option key={n.id} value={n.id}>
                    {idx + 1}. {n.name} ({n.region}) {!isDep ? '— Undeployed' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Node Header & Status Pill */}
          <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '0.85rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.45rem' }}>
              <span className="status-pill status-pill--teal">
                {selectedNode.tier === 'coastal-swro' ? 'Tier-1 Coastal SWRO' : 'Tier-2 Inland BWRO'}
              </span>
              {selectedState && !selectedState.deployed ? (
                <span className="status-pill" style={{ backgroundColor: '#E2E8F0', color: '#475569' }}>
                  Undeployed (Phase {selectedNode.phase})
                </span>
              ) : isCurrentlyFaulted ? (
                <span className="status-pill status-pill--fault">
                  <AlertTriangle size={13} aria-hidden="true" /> Node Outage / Faulted
                </span>
              ) : selectedState?.status === 'surge' ? (
                <span className="status-pill status-pill--surge">
                  <Activity size={13} aria-hidden="true" /> Surge Mode (120%)
                </span>
              ) : (
                <span className="status-pill status-pill--nominal">
                  <CheckCircle2 size={13} aria-hidden="true" /> Nominal Operation
                </span>
              )}
            </div>

            <h3 style={{ margin: '0 0 0.25rem 0', fontSize: '1.25rem', color: 'var(--navy)' }}>
              {selectedNode.name}
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              <MapPin size={14} aria-hidden="true" style={{ color: 'var(--teal)' }} />
              <span>
                Region: <strong>{selectedNode.region}</strong> · Phase {selectedNode.phase} · Serves{' '}
                <strong>{selectedNode.populationServed.toLocaleString()}</strong> residents
              </span>
            </div>
          </div>

          {/* Telemetry Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.65rem' }}>
            <div style={{ padding: '0.65rem', backgroundColor: 'var(--bg-surface-warm)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
              <div className="kpi-label" style={{ marginBottom: '0.2rem' }}>Live Output</div>
              <div className="mono" style={{ fontSize: '1.05rem', fontWeight: 700, color: isCurrentlyFaulted ? 'var(--terracotta)' : 'var(--navy)' }}>
                {selectedState ? `${Math.round(selectedState.activeOutputM3)} m³/d` : `${selectedNode.nominalCapacityM3} m³/d`}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Surge cap: {Math.round(selectedNode.nominalCapacityM3 * (1 + params.surgeRedundancyPct / 100))} m³/d
              </div>
            </div>

            <div style={{ padding: '0.65rem', backgroundColor: 'var(--bg-surface-warm)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
              <div className="kpi-label" style={{ marginBottom: '0.2rem' }}>Tank Reserve</div>
              <div className="mono" style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--teal-dark)' }}>
                {effectiveTankReserveDays.toFixed(1)} days
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {selectedState ? `${Math.round(selectedState.tankFillPct)}%` : '100%'} of {params.tankSizeM3.toLocaleString()} m³
              </div>
            </div>

            <div style={{ padding: '0.65rem', backgroundColor: 'var(--bg-surface-warm)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
              <div className="kpi-label" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', marginBottom: '0.2rem' }}>
                <Sun size={12} aria-hidden="true" /> PV + BESS
              </div>
              <div className="mono" style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)' }}>
                {selectedNode.pvCapacityKwp} kWp / {selectedNode.bessKwh} kWh
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {selectedNode.specificEnergyKwhM3.toFixed(1)} kWh/m³ SEC
              </div>
            </div>

            <div style={{ padding: '0.65rem', backgroundColor: 'var(--bg-surface-warm)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
              <div className="kpi-label" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', marginBottom: '0.2rem' }}>
                <Droplets size={12} aria-hidden="true" /> Node LCOW
              </div>
              <div className="mono" style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--emerald)' }}>
                ${effectiveLcowDisplay.toFixed(2)}/m³
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {selectedNode.salinityPpm.toLocaleString()} ppm feed
              </div>
            </div>
          </div>

          {/* Mutual-Aid Neighbor Link */}
          <div
            style={{
              padding: '0.75rem',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: selectedState?.receivingTankerFrom
                ? '#FFFBEB'
                : selectedState?.supplyingTankerTo
                  ? '#ECFDF5'
                  : '#F0F9FF',
              border: `1px solid ${
                selectedState?.receivingTankerFrom
                  ? '#FCD34D'
                  : selectedState?.supplyingTankerTo
                    ? '#6EE7B7'
                    : '#BAE6FD'
              }`,
              fontSize: '0.84rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.25rem' }}>
              <Truck size={15} aria-hidden="true" style={{ color: 'var(--teal)' }} />
              <span>&lt;30 km Mutual-Aid Corridor Link</span>
            </div>
            <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Paired with <strong>{selectedNeighbor?.name ?? selectedNode.nearestNeighborId}</strong> (
              <span className="mono">{selectedNode.distanceToNeighborKm} km</span>).
              {selectedState?.receivingTankerFrom && (
                <span style={{ display: 'block', marginTop: '0.3rem', color: '#B45309', fontWeight: 600 }}>
                  Active Dispatch: Receiving 20 m³ tanker shuttles from{' '}
                  {nodeById.get(selectedState.receivingTankerFrom)?.name ?? selectedState.receivingTankerFrom}.
                </span>
              )}
              {selectedState?.supplyingTankerTo && (
                <span style={{ display: 'block', marginTop: '0.3rem', color: '#065F46', fontWeight: 600 }}>
                  Surge Support: Supplying tanker mutual aid to{' '}
                  {nodeById.get(selectedState.supplyingTankerTo)?.name ?? selectedState.supplyingTankerTo}.
                </span>
              )}
            </p>
          </div>

          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {selectedNode.notes}
          </p>

          {/* Outage / Restore Action Button */}
          <button
            type="button"
            onClick={() => onToggleNodeFault(selectedNode.id)}
            className={isCurrentlyFaulted ? 'btn-primary' : 'btn-secondary'}
            style={{
              width: '100%',
              borderColor: isCurrentlyFaulted ? 'var(--emerald)' : 'var(--terracotta)',
              backgroundColor: isCurrentlyFaulted ? 'var(--emerald)' : '#FFF7ED',
              color: isCurrentlyFaulted ? '#FFFFFF' : '#9A3412',
            }}
          >
            {isCurrentlyFaulted ? (
              <>
                <RefreshCw size={16} aria-hidden="true" />
                <span>Restore Node</span>
              </>
            ) : (
              <>
                <Power size={16} aria-hidden="true" />
                <span>Simulate Node Outage</span>
              </>
            )}
          </button>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.76rem',
              color: 'var(--text-muted)',
              paddingTop: '0.35rem',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <Wrench size={13} aria-hidden="true" /> Mobile O&amp;M SLA &lt;48h
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <BatteryCharging size={13} aria-hidden="true" /> CAPEX ${(selectedNode.capexUsd / 1000).toFixed(0)}k
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
