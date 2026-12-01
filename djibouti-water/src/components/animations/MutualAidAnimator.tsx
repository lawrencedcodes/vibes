import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  ShieldCheck,
  Truck,
  Wrench,
} from 'lucide-react';
import type { SimulationParams, SimulationResult } from '../../types/model';

interface MutualAidAnimatorProps {
  params: SimulationParams;
  result: SimulationResult;
  onTriggerOutageDemo: () => void;
  reducedMotion?: boolean;
}

interface RecoveryStage {
  stage: 1 | 2 | 3 | 4;
  timeOffset: string;
  title: string;
  shortTitle: string;
  sagallouStatus: 'FAULT / ISOLATED' | 'NOMINAL (RESTORED)';
  sagallouOutputM3d: number;
  tadjourahLoadPct: number;
  tadjourahOutputM3d: number;
  tankFillPct: number;
  summary: string;
  actionBadge: string;
}

const RECOVERY_STAGES: RecoveryStage[] = [
  {
    stage: 1,
    timeOffset: 'T + 0 min',
    title: 'Telemetry Anomaly & Isolation',
    shortTitle: 'Telemetry Alert',
    sagallouStatus: 'FAULT / ISOLATED',
    sagallouOutputM3d: 0,
    tadjourahLoadPct: 100,
    tadjourahOutputM3d: 200,
    tankFillPct: 88,
    actionBadge: 'SCADA DP Alert -> Djibouti City Hub',
    summary:
      'Differential pressure sensor detects membrane fouling on Node A (Sagallou). Skid isolates automatically while its ground storage tank covers 100% of community demand with zero outage.',
  },
  {
    stage: 2,
    timeOffset: 'T + 2 hrs',
    title: 'Neighbor Surge & Tanker Dispatch',
    shortTitle: 'Neighbor Surge',
    sagallouStatus: 'FAULT / ISOLATED',
    sagallouOutputM3d: 0,
    tadjourahLoadPct: 120,
    tadjourahOutputM3d: 240,
    tankFillPct: 78,
    actionBadge: '20 m³ Tanker on <30 km Corridor',
    summary:
      'Adjacent Node B (Tadjourah, 28 km away) ramps N+1 trains to 120% (240 m³/day). A 20 m³ food-grade shuttle tanker runs along the coastal road, holding Sagallou tank above 75%.',
  },
  {
    stage: 3,
    timeOffset: 'T + 14 hrs',
    title: 'Mobile O&M Truck Intercept',
    shortTitle: 'Mobile O&M Intercept',
    sagallouStatus: 'FAULT / ISOLATED',
    sagallouOutputM3d: 0,
    tadjourahLoadPct: 120,
    tadjourahOutputM3d: 240,
    tankFillPct: 74,
    actionBadge: 'Pre-Staged Spares (<48 hr SLA)',
    summary:
      'Central Spare Parts Warehouse (Djibouti City) dispatches Mobile Workshop Truck carrying pre-staged RO membrane module & HP pump spares well inside the <48 hr SLA.',
  },
  {
    stage: 4,
    timeOffset: 'T + 36 hrs',
    title: 'Hot-Swap & Baseline Restored',
    shortTitle: 'Baseline Restored',
    sagallouStatus: 'NOMINAL (RESTORED)',
    sagallouOutputM3d: 200,
    tadjourahLoadPct: 100,
    tadjourahOutputM3d: 200,
    tankFillPct: 92,
    actionBadge: '100% Nominal · Floor ≥ 70% Held',
    summary:
      'Local caretaker and mobile technician hot-swap the modular skid cartridge. Sagallou returns to 100% nominal (200 m³/d); tank never dropped below 70% during the entire incident.',
  },
];

export function MutualAidAnimator({
  params,
  result,
  onTriggerOutageDemo,
  reducedMotion = false,
}: MutualAidAnimatorProps) {
  const [activeStageIdx, setActiveStageIdx] = useState<number>(0);
  const [isAutoCycling, setIsAutoCycling] = useState<boolean>(() => !reducedMotion);
  const [animTick, setAnimTick] = useState<number>(0);

  useEffect(() => {
    if (reducedMotion) {
      setIsAutoCycling(false);
    }
  }, [reducedMotion]);

  // Auto-cycle stages every 4.2s when active
  useEffect(() => {
    if (!isAutoCycling) return;
    const cycleId = window.setInterval(() => {
      setActiveStageIdx((prev) => (prev + 1) % RECOVERY_STAGES.length);
    }, 4200);
    return () => window.clearInterval(cycleId);
  }, [isAutoCycling]);

  // Smooth vehicle & telemetry animation frame
  useEffect(() => {
    if (reducedMotion) return;
    const tickId = window.setInterval(() => {
      setAnimTick((t) => (t + 4) % 10000);
    }, 60);
    return () => window.clearInterval(tickId);
  }, [reducedMotion]);

  const stage = RECOVERY_STAGES[activeStageIdx];
  const tankDaysBuffer = (params.tankSizeM3 / 200).toFixed(1);
  const tankStoredM3 = Math.round((stage.tankFillPct / 100) * params.tankSizeM3);

  const sagallouSimState = result.nodeStates['sagallou'];
  const liveOutageActive =
    params.simultaneousOutages > 0 ||
    params.faultedNodeIds.length > 0 ||
    sagallouSimState?.status === 'fault';

  // Vehicle progress interpolation along SVG paths
  const travelFrac = reducedMotion ? 0.52 : (animTick % 160) / 160;
  // Tanker travels from Tadjourah (535, 145) -> Sagallou (165, 175)
  const tankerX = 535 - travelFrac * 355;
  const tankerY = 145 + travelFrac * 30 - Math.sin(travelFrac * Math.PI) * 26;
  // Mobile O&M truck travels from Djibouti City (770, 290) -> Sagallou (165, 200)
  const omFrac = reducedMotion ? 0.6 : (animTick % 200) / 200;
  const omTruckX = 770 - omFrac * 585;
  const omTruckY = 290 - omFrac * 88 + Math.sin(omFrac * Math.PI) * 38;
  const dashOffset = reducedMotion ? 0 : -(animTick * 1.3);

  return (
    <article
      className="dossier-card"
      style={{
        background: '#FFFFFF',
        border: '1px solid #CBD5E1',
        borderRadius: '12px',
        padding: '1.25rem',
        boxShadow: '0 4px 20px rgba(11, 37, 69, 0.06)',
      }}
      aria-labelledby="mutual-aid-heading"
    >
      {/* Header + Trigger Outage Demo CTA */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '1rem',
          marginBottom: '1rem',
        }}
      >
        <div>
          <span
            style={{
              display: 'inline-block',
              fontSize: '0.72rem',
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#C2410C',
              marginBottom: '0.25rem',
            }}
          >
            4-Stage Maintenance &amp; Mutual-Aid Recovery Protocol
          </span>
          <h3
            id="mutual-aid-heading"
            style={{
              margin: 0,
              fontFamily: 'Georgia, Newsreader, serif',
              fontSize: '1.35rem',
              color: '#0B2545',
            }}
          >
            Zero-Day-Zero Outage Recovery Animator
          </h3>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setIsAutoCycling((c) => !c)}
            aria-pressed={isAutoCycling}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.5rem 0.85rem',
              borderRadius: '6px',
              border: '1px solid #0B2545',
              background: isAutoCycling ? '#0B2545' : '#FFFFFF',
              color: isAutoCycling ? '#FFFFFF' : '#0B2545',
              fontWeight: 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            {isAutoCycling ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            {isAutoCycling ? 'Pause Cycle' : 'Auto-Cycle'}
          </button>

          <button
            type="button"
            onClick={() => {
              onTriggerOutageDemo();
              setActiveStageIdx(1);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.5rem 0.95rem',
              borderRadius: '6px',
              border: '1px solid #9A3412',
              background: liveOutageActive ? '#059669' : '#C2410C',
              color: '#FFFFFF',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            <AlertTriangle size={15} aria-hidden="true" />
            Trigger Live Network Outage Demo
          </button>
        </div>
      </div>

      {/* Live Network Outage Integration Banner */}
      {liveOutageActive && (
        <div
          aria-live="polite"
          style={{
            marginBottom: '0.9rem',
            padding: '0.55rem 0.85rem',
            borderRadius: '8px',
            background: '#FFF7ED',
            border: '1px solid #FDBA74',
            color: '#9A3412',
            fontSize: '0.82rem',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: '0.5rem',
          }}
        >
          <span>
            <strong>Live Simulator Outage Active:</strong>{' '}
            {sagallouSimState?.status === 'fault'
              ? `Sagallou is FAULTED (Tank: ${Math.round(sagallouSimState.tankFillPct)}%, Receiving mutual-aid from ${sagallouSimState.receivingTankerFrom ?? 'neighbor'})`
              : `${params.simultaneousOutages + params.faultedNodeIds.length} node outage(s) active in National Simulator`}
          </span>
          <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700 }}>
            {result.tankerTripsPerDay} tanker trips/day · Min Reserve {result.minReserveDays.toFixed(1)}d
          </span>
        </div>
      )}

      {/* 4-Stage Stepper Controls */}
      <div
        role="tablist"
        aria-label="Mutual-aid recovery stages"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: '0.55rem',
          marginBottom: '1rem',
        }}
      >
        {RECOVERY_STAGES.map((s, idx) => {
          const active = idx === activeStageIdx;
          return (
            <button
              key={s.stage}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setIsAutoCycling(false);
                setActiveStageIdx(idx);
              }}
              style={{
                textAlign: 'left',
                padding: '0.65rem 0.75rem',
                borderRadius: '8px',
                border: active ? '2px solid #0E7490' : '1px solid #CBD5E1',
                background: active ? '#ECFEFF' : '#F8FAFC',
                color: '#0B2545',
                cursor: 'pointer',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.73rem',
                  fontFamily: 'JetBrains Mono, monospace',
                  fontWeight: 700,
                  color: active ? '#0E7490' : '#64748B',
                  marginBottom: '0.2rem',
                }}
              >
                <span>STAGE {s.stage}</span>
                <span>{s.timeOffset}</span>
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{s.shortTitle}</div>
            </button>
          );
        })}
      </div>

      {/* Main Layout: Corridor Animation SVG + Live Tank Reserve Gauge */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '1rem',
          alignItems: 'stretch',
        }}
      >
        {/* Left/Main SVG Corridor Stage */}
        <div
          style={{
            flex: '2 1 480px',
            minWidth: 0,
            maxWidth: '100%',
            backgroundColor: '#0B192C',
            backgroundImage:
              'linear-gradient(rgba(56, 189, 248, 0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(56, 189, 248, 0.06) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
            borderRadius: '10px',
            border: '1px solid #1E3A5F',
            padding: '0.75rem',
            overflow: 'hidden',
          }}
        >
          <svg
            viewBox="0 0 880 350"
            style={{ width: '100%', height: 'auto', display: 'block' }}
            role="img"
            aria-label={`Stage ${stage.stage}: ${stage.title} at ${stage.timeOffset}`}
          >
            {/* Stage Banner */}
            <text x="20" y="24" fill="#94A3B8" fontSize="11" fontFamily="JetBrains Mono, monospace">
              GULF OF TADJOURAH COASTAL CORRIDOR · MOBILE O&amp;M MUTUAL-AID NETWORK
            </text>
            <rect x="612" y="8" width="250" height="24" rx="4" fill="#0F2942" stroke="#2DD4BF" strokeOpacity="0.5" />
            <text
              x="737"
              y="24"
              textAnchor="middle"
              fill="#2DD4BF"
              fontSize="10.5"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              {stage.timeOffset} · {stage.actionBadge}
            </text>

            {/* Gulf Coastline & Highway Corridors */}
            <path
              d="M 15 110 Q 250 75 560 95 T 865 130 L 865 40 L 15 40 Z"
              fill="#0C4A6E"
              fillOpacity="0.32"
            />
            <text x="340" y="72" fill="#38BDF8" fillOpacity="0.7" fontSize="10" fontFamily="JetBrains Mono, monospace">
              GULF OF TADJOURAH
            </text>

            {/* Coastal Mutual-Aid Road: Tadjourah (535,145) <-> Sagallou (165,175) */}
            <path
              d="M 535 145 Q 350 115 165 175"
              fill="none"
              stroke="#334155"
              strokeWidth="10"
              strokeLinecap="round"
            />
            <path
              d="M 535 145 Q 350 115 165 175"
              fill="none"
              stroke={stage.stage === 2 || stage.stage === 3 ? '#2DD4BF' : '#64748B'}
              strokeWidth="2.5"
              strokeDasharray="8 8"
              strokeDashoffset={stage.stage === 2 || stage.stage === 3 ? dashOffset : 0}
            />
            <text x="348" y="122" textAnchor="middle" fill="#CBD5E1" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              &lt;30 km COASTAL CORRIDOR (28 km)
            </text>

            {/* Highway Corridor: Djibouti City Hub (770,290) -> Sagallou (165,200) */}
            <path
              d="M 770 290 Q 470 335 165 200"
              fill="none"
              stroke="#1E293B"
              strokeWidth="8"
              strokeLinecap="round"
            />
            <path
              d="M 770 290 Q 470 335 165 200"
              fill="none"
              stroke={stage.stage === 3 ? '#F59E0B' : '#475569'}
              strokeWidth="2"
              strokeDasharray="6 6"
              strokeDashoffset={stage.stage === 3 ? dashOffset : 0}
            />

            {/* Stage 1 SCADA Telemetry Alert Arc */}
            {stage.stage === 1 && (
              <g>
                <path
                  d="M 185 165 Q 480 185 755 268"
                  fill="none"
                  stroke="#FB7185"
                  strokeWidth="2.5"
                  strokeDasharray="4 8"
                  strokeDashoffset={dashOffset}
                />
                <rect x="370" y="196" width="228" height="22" rx="4" fill="#881337" stroke="#FB7185" />
                <text x="484" y="211" textAnchor="middle" fill="#FFE4E6" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  TELEMETRY: HIGH DP / FOULING ALERT
                </text>
              </g>
            )}

            {/* NODE A: SAGALLOU */}
            <g transform="translate(80, 145)">
              <rect
                width="165"
                height="95"
                rx="10"
                fill="#102A43"
                stroke={stage.stage === 4 ? '#10B981' : '#FB7185'}
                strokeWidth="2.5"
              />
              <text x="82" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                NODE A · SAGALLOU
              </text>
              <rect
                x="16"
                y="31"
                width="133"
                height="20"
                rx="4"
                fill={stage.stage === 4 ? '#064E3B' : '#7F1D1D'}
              />
              <text
                x="82"
                y="45"
                textAnchor="middle"
                fill={stage.stage === 4 ? '#6EE7B7' : '#FECACA'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {stage.sagallouStatus}
              </text>
              <text x="82" y="69" textAnchor="middle" fill="#CBD5E1" fontSize="10" fontFamily="JetBrains Mono, monospace">
                Skid: {stage.sagallouOutputM3d} m³/d
              </text>
              <text x="82" y="84" textAnchor="middle" fill="#2DD4BF" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                Tank: {stage.tankFillPct}% ({tankStoredM3} m³)
              </text>
            </g>

            {/* NODE B: TADJOURAH (28 km) */}
            <g transform="translate(465, 102)">
              <rect
                width="175"
                height="90"
                rx="10"
                fill="#102A43"
                stroke={stage.tadjourahLoadPct > 100 ? '#F59E0B' : '#2DD4BF'}
                strokeWidth="2.2"
              />
              <text x="87" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                NODE B · TADJOURAH
              </text>
              <rect
                x="18"
                y="31"
                width="139"
                height="20"
                rx="4"
                fill={stage.tadjourahLoadPct > 100 ? '#78350F' : '#064E3B'}
              />
              <text
                x="87"
                y="45"
                textAnchor="middle"
                fill={stage.tadjourahLoadPct > 100 ? '#FDE68A' : '#6EE7B7'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                N+1 OUTPUT: {stage.tadjourahLoadPct}% ({stage.tadjourahOutputM3d} m³/d)
              </text>
              <text x="87" y="70" textAnchor="middle" fill="#CBD5E1" fontSize="10" fontFamily="JetBrains Mono, monospace">
                28 km East · Tanker Bay
              </text>
            </g>

            {/* DJIBOUTI CITY CENTRAL HUB & SPARES WAREHOUSE */}
            <g transform="translate(675, 240)">
              <rect width="185" height="84" rx="10" fill="#102A43" stroke="#38BDF8" strokeWidth="1.8" />
              <text x="92" y="22" textAnchor="middle" fill="#38BDF8" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                DJIBOUTI CITY HUB
              </text>
              <text x="92" y="42" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontFamily="JetBrains Mono, monospace">
                Central Spares Warehouse
              </text>
              <text x="92" y="60" textAnchor="middle" fill="#FBBF24" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                Mobile O&amp;M Fleet (&lt;48h SLA)
              </text>
            </g>

            {/* Animated 20 m³ Food-Grade Tanker (Stages 2 & 3) */}
            {(stage.stage === 2 || stage.stage === 3) && (
              <g transform={`translate(${tankerX - 28}, ${tankerY - 16})`}>
                <rect x="0" y="2" width="44" height="18" rx="5" fill="#2DD4BF" stroke="#FFFFFF" strokeWidth="1.4" />
                <rect x="-13" y="6" width="12" height="14" rx="2" fill="#E2E8F0" />
                <circle cx="-6" cy="22" r="4" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.2" />
                <circle cx="11" cy="22" r="4" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.2" />
                <circle cx="33" cy="22" r="4" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.2" />
                <text x="22" y="14" textAnchor="middle" fill="#0B2545" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  20m³
                </text>
              </g>
            )}

            {/* Animated Mobile O&M Workshop Truck (Stage 3) */}
            {stage.stage === 3 && (
              <g transform={`translate(${omTruckX - 30}, ${omTruckY - 18})`}>
                <rect x="0" y="0" width="56" height="22" rx="4" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.4" />
                <circle cx="12" cy="24" r="4.5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.2" />
                <circle cx="44" cy="24" r="4.5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.2" />
                <text x="28" y="14" textAnchor="middle" fill="#0B2545" fontSize="8.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  O&amp;M VAN
                </text>
              </g>
            )}

            {/* Stage 4 Hot-Swap Restored Badge at Sagallou */}
            {stage.stage === 4 && (
              <g transform="translate(92, 92)">
                <rect width="142" height="28" rx="6" fill="#064E3B" stroke="#10B981" strokeWidth="1.5" />
                <text x="71" y="18" textAnchor="middle" fill="#6EE7B7" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  ✓ HOT-SWAP COMPLETE
                </text>
              </g>
            )}
          </svg>
        </div>

        {/* Right Column: Live Animated Tank Reserve Gauge */}
        <div
          style={{
            flex: '1 1 260px',
            minWidth: 0,
            maxWidth: '100%',
            background: '#F8FAFC',
            border: '1px solid #CBD5E1',
            borderRadius: '10px',
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '0.75rem',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '0.74rem',
                fontWeight: 700,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: '#0E7490',
                marginBottom: '0.2rem',
              }}
            >
              Sagallou Tank Reserve Gauge
            </div>
            <div style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, fontSize: '1.05rem', color: '#0B2545' }}>
              {params.tankSizeM3.toLocaleString()} m³ = {tankDaysBuffer} Days Buffer
            </div>
          </div>

          {/* Cylindrical Tank Gauge SVG */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <svg viewBox="0 0 110 175" style={{ width: '96px', height: '150px', flexShrink: 0 }} aria-hidden="true">
              <rect x="14" y="10" width="76" height="150" rx="10" fill="#E2E8F0" stroke="#64748B" strokeWidth="2" />
              {/* Fill Level */}
              <rect
                x="17"
                y={157 - (stage.tankFillPct / 100) * 144}
                width="70"
                height={(stage.tankFillPct / 100) * 144}
                rx="6"
                fill={stage.stage === 4 ? '#059669' : '#0E7490'}
                style={{
                  transition: reducedMotion ? 'none' : 'y 450ms ease, height 450ms ease',
                }}
              />
              {/* 70% Incident Floor Line */}
              <line x1="8" y1={157 - 0.7 * 144} x2="96" y2={157 - 0.7 * 144} stroke="#C2410C" strokeWidth="2" strokeDasharray="4 3" />
              <text x="52" y={157 - 0.7 * 144 - 4} textAnchor="middle" fill="#C2410C" fontSize="8.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                70% FLOOR
              </text>
              <text x="52" y="105" textAnchor="middle" fill="#FFFFFF" fontSize="16" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {stage.tankFillPct}%
              </text>
            </svg>

            <div style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.45 }}>
              <div style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, color: '#0B2545', marginBottom: '0.25rem' }}>
                {tankStoredM3.toLocaleString()} m³ stored
              </div>
              <p style={{ margin: 0 }}>
                Minimum across full 36-hr repair: <strong style={{ color: '#059669' }}>74%</strong> (never falls below 70%).
              </p>
            </div>
          </div>

          <div
            style={{
              padding: '0.6rem 0.75rem',
              borderRadius: '8px',
              background: '#ECFEFF',
              border: '1px solid #A5F3FC',
              fontSize: '0.79rem',
              color: '#0B2545',
              lineHeight: 1.4,
            }}
          >
            <ShieldCheck size={14} color="#0E7490" style={{ verticalAlign: 'text-bottom', marginRight: '0.3rem' }} aria-hidden="true" />
            <strong>Why Mobile O&amp;M Wins:</strong> A 1,000 m³ tank + &lt;30 km mutual-aid tankers eliminates the need for a <strong>$17.5M stadium tank</strong> or <strong>$339M pipeline</strong>.
          </div>
        </div>
      </div>

      {/* Stage Narrative Footer + Prev/Next */}
      <div
        aria-live="polite"
        style={{
          marginTop: '1rem',
          padding: '0.8rem 1rem',
          borderRadius: '8px',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ flex: '1 1 360px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: '#0B2545', marginBottom: '0.2rem' }}>
            {stage.stage === 4 ? (
              <CheckCircle2 size={17} color="#059669" aria-hidden="true" />
            ) : stage.stage === 3 ? (
              <Wrench size={17} color="#D97706" aria-hidden="true" />
            ) : stage.stage === 2 ? (
              <Truck size={17} color="#0E7490" aria-hidden="true" />
            ) : (
              <AlertTriangle size={17} color="#C2410C" aria-hidden="true" />
            )}
            <span>
              Stage {stage.stage} ({stage.timeOffset}): {stage.title}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: '0.86rem', color: '#334155', lineHeight: 1.45 }}>{stage.summary}</p>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem' }}>
          <button
            type="button"
            aria-label="Previous recovery stage"
            onClick={() => {
              setIsAutoCycling(false);
              setActiveStageIdx((i) => (i - 1 + RECOVERY_STAGES.length) % RECOVERY_STAGES.length);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.2rem',
              padding: '0.45rem 0.7rem',
              borderRadius: '6px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#0B2545',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
            }}
          >
            <ChevronLeft size={15} aria-hidden="true" /> Prev
          </button>
          <button
            type="button"
            aria-label="Next recovery stage"
            onClick={() => {
              setIsAutoCycling(false);
              setActiveStageIdx((i) => (i + 1) % RECOVERY_STAGES.length);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.2rem',
              padding: '0.45rem 0.7rem',
              borderRadius: '6px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#0B2545',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
            }}
          >
            Next <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
