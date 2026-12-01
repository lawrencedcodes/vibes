import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Droplets,
  Flame,
  Gauge,
  Pause,
  Play,
  Sun,
  Truck,
  Waves,
} from 'lucide-react';
import type { SimulationParams, SimulationResult } from '../../types/model';

export type ProcessMode = 'swro' | 'bwro' | 'geothermal';

interface NodeProcessAnimatorProps {
  params: SimulationParams;
  result: SimulationResult;
  reducedMotion?: boolean;
}

interface TelemetrySnapshot {
  solarFactor: number;
  pvOutputKw: number;
  pvMaxKw: number;
  bessKwh: number;
  bessMaxKwh: number;
  bessPct: number;
  roOutputM3d: number;
  demandM3d: number;
  tankFillPct: number;
  tankVolumeM3: number;
  brineM3d: number;
  secKwhM3: number;
  lcowUsd: number;
  boreholeYieldPct: number;
  tankerTopUpM3d: number;
  geothermalKw: number;
  phaseLabel: string;
  energyStorageNote: string;
}

function formatClock(minuteOfDay: number): string {
  const clamped = ((Math.round(minuteOfDay) % 1440) + 1440) % 1440;
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Computes solar irradiance factor (0..1) from 06:00 (360) to 18:00 (1080),
 * peaking smoothly at 12:30 (750).
 */
function getSolarFactor(minuteOfDay: number): number {
  if (minuteOfDay <= 360 || minuteOfDay >= 1080) return 0;
  const u = (minuteOfDay - 360) / 720;
  // Exponent calibrated so peak occurs at u = 390 / 720 (12:30)
  const peakExponent = Math.log(0.5) / Math.log(390 / 720);
  const shifted = Math.pow(u, peakExponent);
  return Math.max(0, Math.sin(shifted * Math.PI));
}

/**
 * Diurnal village demand multiplier (avg = 1.0 over 24h) with morning & evening peaks.
 */
function getDemandMultiplier(minuteOfDay: number): number {
  const h = minuteOfDay / 60;
  const morning = 0.45 * Math.exp(-Math.pow((h - 8.2) / 2.2, 2));
  const evening = 0.42 * Math.exp(-Math.pow((h - 18.5) / 2.4, 2));
  const baseline = 0.62;
  // Average of baseline + morning + evening over 24h is ~0.855, normalize cleanly
  return (baseline + morning + evening) / 0.855;
}

/**
 * Deterministic 24-hour coupled hydraulic + thermodynamic simulation so scrubbing
 * to any HH:MM yields a consistent steady-state tank level and BESS SOC.
 */
function computeNodeTelemetry(
  mode: ProcessMode,
  minuteOfDay: number,
  params: SimulationParams
): TelemetrySnapshot {
  const stepMin = 15;
  const stepsPerDay = 96;
  const targetStep = Math.min(stepsPerDay - 1, Math.max(0, Math.floor(minuteOfDay / stepMin)));

  const pvMaxKw = mode === 'bwro' ? 55 : 155;
  const bessMaxKwh = mode === 'bwro' ? 100 : 300;
  const nominalM3d = mode === 'bwro' ? 160 : 200;
  const surgeMult = 1 + params.surgeRedundancyPct / 100;
  const maxRoM3d = mode === 'bwro' ? Math.round(160 * surgeMult) : Math.round(200 * surgeMult);
  const secKwhM3 = mode === 'bwro' ? 1.2 : 3.0;

  // Drought effect for inland brackish borehole when droughtDays > 60
  const droughtPenalty =
    mode === 'bwro' && params.droughtDays > 60
      ? Math.min(0.35, ((params.droughtDays - 60) / 120) * 0.35)
      : 0;
  const boreholeYieldPct = Math.round((1 - droughtPenalty) * 100);

  let tankM3 = params.tankSizeM3 * 0.72;
  let bessKwh = bessMaxKwh * 0.48;

  let snapshot: TelemetrySnapshot | null = null;

  // Run 2 full diurnal cycles so 23:45 wraps smoothly into 00:00
  for (let cycle = 0; cycle < 2; cycle++) {
    for (let s = 0; s < stepsPerDay; s++) {
      const m = s * stepMin;
      const solarFactor = getSolarFactor(m);
      const pvKw = pvMaxKw * solarFactor;
      const demandM3d = nominalM3d * getDemandMultiplier(m);
      const demandStepM3 = (demandM3d / 24) * (stepMin / 60);

      let roM3d = 0;
      let tankerTopUpM3d = 0;
      let geothermalKw = 0;

      if (mode === 'geothermal') {
        geothermalKw = 140;
        const totalBusKw = geothermalKw + pvKw;
        // Steady 24/7 RO output near nominal-to-surge
        roM3d = Math.min(maxRoM3d, 220 + solarFactor * 20);
        const roKw = (roM3d / 24) * secKwhM3 + 6;
        const netKw = totalBusKw - roKw;
        bessKwh = Math.min(bessMaxKwh, Math.max(bessMaxKwh * 0.82, bessKwh + netKw * (stepMin / 60) * 0.25));
      } else if (mode === 'bwro') {
        const availableYieldM3d = maxRoM3d * (boreholeYieldPct / 100);
        if (solarFactor > 0.1) {
          roM3d = Math.min(availableYieldM3d, availableYieldM3d * (0.55 + 0.45 * solarFactor));
        } else if (bessKwh > bessMaxKwh * 0.32) {
          roM3d = availableYieldM3d * 0.28;
        }
        if (params.droughtDays > 60) {
          tankerTopUpM3d = Math.max(20, Math.round(nominalM3d * droughtPenalty + 12));
        }
        const roKw = (roM3d / 24) * secKwhM3 + 3.2;
        const netKw = pvKw - roKw;
        bessKwh = Math.min(bessMaxKwh, Math.max(bessMaxKwh * 0.2, bessKwh + netKw * (stepMin / 60)));
      } else {
        // Mode A: Tier-1 Coastal SWRO — "Water Storage as Energy Storage"
        if (solarFactor > 0.15) {
          // Ramp up strongly during solar window to charge the ground tank
          roM3d = nominalM3d * (0.78 + 0.42 * solarFactor);
          roM3d = Math.min(maxRoM3d, roM3d);
        } else if (bessKwh > bessMaxKwh * 0.4 && tankM3 < params.tankSizeM3 * 0.55) {
          roM3d = nominalM3d * 0.35;
        } else {
          // Overnight: RO rests / low-energy flush; tank feeds demand cleanly
          roM3d = 0;
        }
        const controlsAndFlushKw = 4.5;
        const roKw = (roM3d / 24) * secKwhM3 + controlsAndFlushKw;
        const netKw = pvKw - roKw;
        bessKwh = Math.min(bessMaxKwh, Math.max(bessMaxKwh * 0.18, bessKwh + netKw * (stepMin / 60)));
      }

      const prodStepM3 = ((roM3d + tankerTopUpM3d) / 24) * (stepMin / 60);
      tankM3 = Math.min(params.tankSizeM3, Math.max(params.tankSizeM3 * 0.35, tankM3 + prodStepM3 - demandStepM3));

      if (cycle === 1 && s === targetStep) {
        const tankFillPct = Math.round((tankM3 / params.tankSizeM3) * 100);
        const bessPct = Math.round((bessKwh / bessMaxKwh) * 100);
        const recoveryRatio = mode === 'bwro' ? 0.78 : 0.45;
        const brineM3d = roM3d > 0 ? Math.round(roM3d * ((1 - recoveryRatio) / recoveryRatio)) : 0;

        let phaseLabel = 'Overnight Tank Gravity Supply';
        let energyStorageNote =
          'Solar offline: community draws cleanly from stored tank water while LFP BESS runs SCADA, UV, and membrane flush.';

        if (mode === 'geothermal') {
          phaseLabel = '24/7 Geothermal Baseload Operation';
          energyStorageNote =
            'Asal 359–363°C binary turbine delivers uninterrupted power day and night, eliminating solar intermittency and dropping LCOW to $1.48/m³.';
        } else if (mode === 'bwro' && params.droughtDays > 60) {
          phaseLabel =
            solarFactor > 0.15
              ? 'Solar BWRO + Coastal Mutual-Aid Tanker'
              : 'Overnight Tank Draw + Tanker Top-Up';
          energyStorageNote = `Drought at ${params.droughtDays}d lowers borehole yield to ${boreholeYieldPct}%. Coastal 20 m³ tankers bridge the deficit into the reception manifold.`;
        } else if (solarFactor >= 0.65) {
          phaseLabel = 'Midday Solar Peak — Tank Banking Surplus';
          energyStorageNote = `High PV (${pvKw.toFixed(0)} kW) drives ${Math.round(roM3d)} m³/d output, banking surplus water in the ${params.tankSizeM3.toLocaleString()} m³ tank instead of oversized batteries.`;
        } else if (solarFactor > 0.12) {
          phaseLabel = 'Solar Ramp — Balanced RO & BESS Charge';
          energyStorageNote = `PV powers RO trains while topping up the ${bessMaxKwh} kWh high-temp LFP BESS for overnight telemetry & controls.`;
        }

        snapshot = {
          solarFactor,
          pvOutputKw: Math.round(pvKw * 10) / 10,
          pvMaxKw,
          bessKwh: Math.round(bessKwh),
          bessMaxKwh,
          bessPct,
          roOutputM3d: Math.round(roM3d),
          demandM3d: Math.round(demandM3d),
          tankFillPct,
          tankVolumeM3: Math.round(tankM3),
          brineM3d,
          secKwhM3,
          lcowUsd: mode === 'geothermal' ? 1.48 : mode === 'bwro' ? 1.18 : 2.08,
          boreholeYieldPct,
          tankerTopUpM3d,
          geothermalKw,
          phaseLabel,
          energyStorageNote,
        };
      }
    }
  }

  return snapshot!;
}

const MODES: Array<{ id: ProcessMode; title: string; subtitle: string; badge: string }> = [
  {
    id: 'swro',
    title: 'Mode A · Tier-1 Coastal SWRO',
    subtitle: '200–240 m³/day · Subsurface Beachwell + Isobaric ERD',
    badge: '3.0 kWh/m³',
  },
  {
    id: 'bwro',
    title: 'Mode B · Tier-2 Inland BWRO',
    subtitle: '160 m³/day · 3,800 ppm Borehole + Halophyte Pond',
    badge: '1.2 kWh/m³',
  },
  {
    id: 'geothermal',
    title: 'Mode C · Phase II Asal Geothermal',
    subtitle: '359–363°C Binary Steam Loop · 24/7 Hybrid Baseload',
    badge: '$1.48/m³',
  },
];

export function NodeProcessAnimator({
  params,
  result,
  reducedMotion = false,
}: NodeProcessAnimatorProps) {
  const [mode, setMode] = useState<ProcessMode>('swro');
  const [minuteOfDay, setMinuteOfDay] = useState<number>(750); // Start at 12:30 Solar Peak
  const [isPlaying, setIsPlaying] = useState<boolean>(() => !reducedMotion);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [animTick, setAnimTick] = useState<number>(0);

  // Respect prefers-reduced-motion dynamically
  useEffect(() => {
    if (reducedMotion) {
      setIsPlaying(false);
    }
  }, [reducedMotion]);

  // Continuous animation loop when playing
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = 80;
    const id = window.setInterval(() => {
      setAnimTick((t) => (t + (speed === 2 ? 9 : 5)) % 10000);
      setMinuteOfDay((m) => (m + (speed === 2 ? 10 : 5)) % 1440);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, speed]);

  const snap = useMemo(
    () => computeNodeTelemetry(mode, minuteOfDay, params),
    [mode, minuteOfDay, params]
  );

  // Sun arc coordinates: 06:00 (360) -> left (x=115, y=82), 12:30 (750) -> top (x=285, y=24), 18:00 (1080) -> right (x=455, y=82)
  const sunProgress =
    minuteOfDay >= 360 && minuteOfDay <= 1080 ? (minuteOfDay - 360) / 720 : null;
  const sunX = sunProgress !== null ? 115 + sunProgress * 340 : 285;
  const sunY =
    sunProgress !== null ? 82 - Math.sin(sunProgress * Math.PI) * 58 : 88;

  const isRoRunning = snap.roOutputM3d > 5;
  const flowDashOffset = isPlaying && !reducedMotion ? -(animTick * 1.4) : 0;
  const turbineAngle =
    isPlaying && !reducedMotion && (isRoRunning || mode === 'geothermal')
      ? (animTick * (mode === 'geothermal' ? 7 : 5)) % 360
      : 0;
  const tankerPhase = (animTick % 240) / 240; // 0..1 loop for coastal tanker in drought mode
  const tankerX = reducedMotion ? 595 : 485 + tankerPhase * 118;

  // Water tank visual geometry (x=660..750, y=195..350 -> height 155)
  const tankInnerHeight = 136;
  const waterHeight = Math.round((snap.tankFillPct / 100) * tankInnerHeight);
  const waterTopY = 342 - waterHeight;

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
      aria-labelledby="node-process-heading"
    >
      {/* Header & Mode Selector */}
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
              color: '#0E7490',
              marginBottom: '0.25rem',
            }}
          >
            Interactive Thermodynamic &amp; Hydraulic Cutaway
          </span>
          <h3
            id="node-process-heading"
            style={{
              margin: 0,
              fontFamily: 'Georgia, Newsreader, serif',
              fontSize: '1.35rem',
              color: '#0B2545',
            }}
          >
            Live Node Process Simulator
          </h3>
        </div>

        {/* Live Simulator Context Pill */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.5rem',
            alignItems: 'center',
            fontSize: '0.78rem',
            fontFamily: 'JetBrains Mono, ui-monospace, monospace',
          }}
        >
          <span
            style={{
              padding: '0.3rem 0.6rem',
              borderRadius: '6px',
              background: '#F1F5F9',
              color: '#0B2545',
              border: '1px solid #CBD5E1',
            }}
          >
            Tank: {params.tankSizeM3.toLocaleString()} m³
          </span>
          <span
            style={{
              padding: '0.3rem 0.6rem',
              borderRadius: '6px',
              background: params.droughtDays > 60 ? '#FFF7ED' : '#F1F5F9',
              color: params.droughtDays > 60 ? '#C2410C' : '#0B2545',
              border: `1px solid ${params.droughtDays > 60 ? '#FDBA74' : '#CBD5E1'}`,
            }}
          >
            Drought: {params.droughtDays}d
          </span>
          <span
            style={{
              padding: '0.3rem 0.6rem',
              borderRadius: '6px',
              background: params.geothermalPhase2 ? '#ECFDF5' : '#F1F5F9',
              color: params.geothermalPhase2 ? '#059669' : '#475569',
              border: `1px solid ${params.geothermalPhase2 ? '#6EE7B7' : '#CBD5E1'}`,
            }}
          >
            Geothermal II: {params.geothermalPhase2 ? 'ON' : 'OFF'}
          </span>
        </div>
      </div>

      {/* 3 Node Mode Tabs */}
      <div
        role="tablist"
        aria-label="Desalination node process modes"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '0.65rem',
          marginBottom: '1rem',
        }}
      >
        {MODES.map((m) => {
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMode(m.id)}
              style={{
                textAlign: 'left',
                padding: '0.7rem 0.85rem',
                borderRadius: '8px',
                border: active ? '2px solid #0E7490' : '1px solid #CBD5E1',
                background: active ? '#ECFEFF' : '#F8FAFC',
                color: '#0B2545',
                cursor: 'pointer',
                transition: reducedMotion ? 'none' : 'border-color 150ms ease, background 150ms ease',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '0.2rem',
                }}
              >
                <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{m.title}</span>
                <span
                  style={{
                    fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    padding: '0.15rem 0.45rem',
                    borderRadius: '999px',
                    background: active ? '#0E7490' : '#E2E8F0',
                    color: active ? '#FFFFFF' : '#0B2545',
                  }}
                >
                  {m.badge}
                </span>
              </div>
              <div style={{ fontSize: '0.76rem', color: '#475569' }}>{m.subtitle}</div>
            </button>
          );
        })}
      </div>

      {/* Playback & 24-Hour Solar Cycle Scrubber */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '0.75rem 1.15rem',
          padding: '0.75rem 0.9rem',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          borderRadius: '8px',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-pressed={isPlaying}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.45rem 0.85rem',
              borderRadius: '6px',
              border: '1px solid #0B2545',
              background: isPlaying ? '#0B2545' : '#FFFFFF',
              color: isPlaying ? '#FFFFFF' : '#0B2545',
              fontWeight: 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            {isPlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>

          <button
            type="button"
            onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
            aria-label={`Simulation speed ${speed}x`}
            style={{
              padding: '0.45rem 0.7rem',
              borderRadius: '6px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#0B2545',
              fontFamily: 'JetBrains Mono, ui-monospace, monospace',
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: 'pointer',
            }}
          >
            {speed}×
          </button>
        </div>

        <div style={{ flex: '1 1 260px', minWidth: '210px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.25rem',
              fontSize: '0.8rem',
            }}
          >
            <label htmlFor="solar-cycle-scrubber" style={{ fontWeight: 600, color: '#0B2545' }}>
              24-Hour Solar &amp; Load Cycle
            </label>
            <span
              style={{
                fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                fontWeight: 700,
                color: '#0E7490',
              }}
            >
              {formatClock(minuteOfDay)} EAT
            </span>
          </div>
          <input
            id="solar-cycle-scrubber"
            type="range"
            min={0}
            max={1439}
            step={15}
            value={minuteOfDay}
            onChange={(e) => {
              setIsPlaying(false);
              setMinuteOfDay(Number(e.target.value));
            }}
            style={{ width: '100%' }}
          />
        </div>

        {/* Quick Time Jump Presets */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
          {[
            { label: '02:00', min: 120 },
            { label: '07:30', min: 450 },
            { label: '12:30', min: 750 },
            { label: '19:30', min: 1170 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setMinuteOfDay(preset.min);
              }}
              style={{
                padding: '0.3rem 0.55rem',
                borderRadius: '5px',
                border: '1px solid #CBD5E1',
                background: Math.abs(minuteOfDay - preset.min) < 20 ? '#0E7490' : '#FFFFFF',
                color: Math.abs(minuteOfDay - preset.min) < 20 ? '#FFFFFF' : '#334155',
                fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                fontSize: '0.74rem',
                cursor: 'pointer',
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {reducedMotion && (
        <div
          style={{
            marginBottom: '0.85rem',
            padding: '0.45rem 0.75rem',
            borderRadius: '6px',
            background: '#FEF3C7',
            border: '1px solid #F59E0B',
            color: '#92400E',
            fontSize: '0.78rem',
          }}
        >
          Reduced-motion preference detected: continuous motion is paused. Use the 24-hour scrubber or time buttons to inspect any hour.
        </div>
      )}

      {/* Blueprint Slate SVG Cutaway Stage */}
      <div
        className="blueprint-stage"
        style={{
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
          viewBox="0 0 920 450"
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={`${MODES.find((m) => m.id === mode)?.title} hydraulic and thermodynamic flow cutaway at ${formatClock(minuteOfDay)}`}
        >
          <defs>
            <linearGradient id="seaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0C4A6E" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#082F49" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient id="permeateTankGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#0D9488" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient id="geoGlowGrad" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#E11D48" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#FB7185" stopOpacity="0.08" />
            </linearGradient>
          </defs>

          {/* Top Title & Phase Bar */}
          <text
            x="22"
            y="26"
            fill="#94A3B8"
            fontSize="11"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            letterSpacing="1.2"
          >
            {mode === 'swro'
              ? 'TIER-1 COASTAL SWRO · 155 kWp PV + 300 kWh LFP BESS + ISOBARIC ERD'
              : mode === 'bwro'
                ? 'TIER-2 INLAND BWRO · 55 kWp PV + 100 kWh BESS + HALOPHYTE POND'
                : 'PHASE II ASAL GEOTHERMAL HYBRID · 359–363°C STEAM BINARY TURBINE'}
          </text>

          <rect x="615" y="10" width="283" height="24" rx="4" fill="#0F2942" stroke="#38BDF8" strokeOpacity="0.4" />
          <text
            x="756"
            y="26"
            textAnchor="middle"
            fill="#2DD4BF"
            fontSize="11"
            fontWeight="700"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            {snap.phaseLabel.toUpperCase()}
          </text>

          {/* SKY SUN ARC (06:00 - 18:00, Peak 12:30) */}
          <path
            d="M 115 82 Q 285 -34 455 82"
            fill="none"
            stroke="#F59E0B"
            strokeOpacity="0.35"
            strokeWidth="2"
            strokeDasharray="4 4"
          />
          <line x1="95" y1="82" x2="475" y2="82" stroke="#334155" strokeWidth="1" />
          <text x="95" y="96" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
            06:00
          </text>
          <text x="270" y="96" fill="#FBBF24" fontSize="10" fontFamily="JetBrains Mono, monospace">
            12:30 PEAK
          </text>
          <text x="445" y="96" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
            18:00
          </text>

          {sunProgress !== null ? (
            <g>
              <circle cx={sunX} cy={sunY} r="18" fill="#F59E0B" fillOpacity="0.22" />
              <circle cx={sunX} cy={sunY} r="10" fill="#FBBF24" stroke="#FEF3C7" strokeWidth="1.5" />
            </g>
          ) : (
            <g>
              <circle cx="285" cy="48" r="10" fill="#CBD5E1" fillOpacity="0.85" />
              <circle cx="290" cy="45" r="8" fill="#0B192C" />
              <text x="304" y="52" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
                NIGHT · SOLAR 0 kW
              </text>
            </g>
          )}

          {/* SOLAR PV CANOPY + LFP BESS BLOCK */}
          <g transform="translate(505, 46)">
            <rect width="175" height="62" rx="6" fill="#102A43" stroke="#F59E0B" strokeOpacity="0.7" />
            <text x="12" y="19" fill="#FBBF24" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              BIFACIAL PV ARRAY ({snap.pvMaxKw} kWp)
            </text>
            <text x="12" y="39" fill="#FFFFFF" fontSize="16" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {snap.pvOutputKw.toFixed(1)} kW
            </text>
            <rect x="12" y="47" width="150" height="6" rx="3" fill="#1E293B" />
            <rect
              x="12"
              y="47"
              width={Math.round((snap.pvOutputKw / snap.pvMaxKw) * 150)}
              height="6"
              rx="3"
              fill="#F59E0B"
            />
          </g>

          <g transform="translate(700, 46)">
            <rect width="198" height="62" rx="6" fill="#102A43" stroke="#2DD4BF" strokeOpacity="0.7" />
            <text x="12" y="19" fill="#2DD4BF" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              LFP BESS ({snap.bessMaxKwh} kWh)
            </text>
            <text x="12" y="39" fill="#FFFFFF" fontSize="16" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {snap.bessKwh} kWh ({snap.bessPct}%)
            </text>
            <rect x="12" y="47" width="174" height="6" rx="3" fill="#1E293B" />
            <rect
              x="12"
              y="47"
              width={Math.round((snap.bessPct / 100) * 174)}
              height="6"
              rx="3"
              fill={snap.bessPct > 30 ? '#2DD4BF' : '#F59E0B'}
            />
          </g>

          {/* DC Power Bus from PV/BESS down to Process Skid */}
          <path
            d="M 592 108 L 592 135 L 430 135 L 430 175"
            fill="none"
            stroke={snap.pvOutputKw > 5 || mode === 'geothermal' ? '#FBBF24' : '#475569'}
            strokeWidth="2.5"
            strokeDasharray="6 6"
            strokeDashoffset={snap.pvOutputKw > 5 ? flowDashOffset : 0}
          />
          <path
            d="M 795 108 L 795 135 L 592 135"
            fill="none"
            stroke="#2DD4BF"
            strokeOpacity="0.6"
            strokeWidth="2"
            strokeDasharray="4 6"
          />

          {/* ================= MODE A: COASTAL SWRO ================= */}
          {mode === 'swro' && (
            <g>
              {/* Ocean & Subsurface Beachwell */}
              <path d="M 18 220 Q 110 212 185 235 L 185 430 L 18 430 Z" fill="url(#seaGrad)" />
              <line x1="18" y1="220" x2="185" y2="235" stroke="#38BDF8" strokeWidth="2" />
              <text x="28" y="206" fill="#38BDF8" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                GULF OF TADJOURAH (40,000 ppm)
              </text>

              {/* Beachwell Intake Shaft */}
              <rect x="150" y="255" width="38" height="80" rx="4" fill="#0F2942" stroke="#38BDF8" strokeWidth="1.5" />
              <text x="169" y="294" textAnchor="middle" fill="#BAE6FD" fontSize="9" fontFamily="JetBrains Mono, monospace">
                BEACH
              </text>
              <text x="169" y="307" textAnchor="middle" fill="#BAE6FD" fontSize="9" fontFamily="JetBrains Mono, monospace">
                WELL
              </text>
              <text x="169" y="320" textAnchor="middle" fill="#38BDF8" fontSize="8" fontFamily="JetBrains Mono, monospace">
                SDI&lt;3
              </text>

              {/* Seawater Intake Conduit (#38BDF8) */}
              <path
                d="M 188 282 C 225 282, 225 235, 255 235"
                fill="none"
                stroke="#0284C7"
                strokeOpacity="0.35"
                strokeWidth="9"
              />
              <path
                d="M 188 282 C 225 282, 225 235, 255 235"
                fill="none"
                stroke="#38BDF8"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray="2 22"
                strokeDashoffset={isRoRunning ? flowDashOffset : 0}
              />

              {/* UF Pretreatment Box */}
              <rect x="255" y="195" width="90" height="76" rx="6" fill="#102A43" stroke="#38BDF8" strokeWidth="1.5" />
              <text x="300" y="218" textAnchor="middle" fill="#38BDF8" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                UF FILTER
              </text>
              <text x="300" y="236" textAnchor="middle" fill="#E2E8F0" fontSize="10" fontFamily="JetBrains Mono, monospace">
                0.02 µm
              </text>
              <text x="300" y="255" textAnchor="middle" fill="#94A3B8" fontSize="9" fontFamily="JetBrains Mono, monospace">
                Backwash Auto
              </text>

              {/* UF -> HP Pump + Isobaric ERD */}
              <path d="M 345 233 L 385 233" fill="none" stroke="#38BDF8" strokeWidth="4" strokeDasharray="2 16" strokeDashoffset={isRoRunning ? flowDashOffset : 0} />

              {/* HP Pump + Spinning Isobaric ERD Turbine */}
              <rect x="385" y="175" width="112" height="118" rx="8" fill="#0F2942" stroke="#F59E0B" strokeWidth="1.8" />
              <text x="441" y="194" textAnchor="middle" fill="#FBBF24" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                HP PUMP + ERD
              </text>
              <g transform={`translate(441, 232) rotate(${turbineAngle})`}>
                <circle r="21" fill="#1E293B" stroke="#38BDF8" strokeWidth="2" />
                <line x1="-17" y1="0" x2="17" y2="0" stroke="#FBBF24" strokeWidth="2.5" />
                <line x1="0" y1="-17" x2="0" y2="17" stroke="#FBBF24" strokeWidth="2.5" />
                <line x1="-12" y1="-12" x2="12" y2="12" stroke="#38BDF8" strokeWidth="2" />
                <line x1="-12" y1="12" x2="12" y2="-12" stroke="#38BDF8" strokeWidth="2" />
                <circle r="5" fill="#FBBF24" />
              </g>
              <rect x="398" y="264" width="86" height="20" rx="4" fill="#064E3B" stroke="#10B981" />
              <text x="441" y="278" textAnchor="middle" fill="#6EE7B7" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                3.0 kWh/m³
              </text>

              {/* High pressure feed to RO Membrane Vessel */}
              <path d="M 497 224 L 532 224" fill="none" stroke="#38BDF8" strokeWidth="4" strokeDasharray="2 14" strokeDashoffset={isRoRunning ? flowDashOffset : 0} />

              {/* RO Membrane Pressure Vessel */}
              <rect x="532" y="182" width="102" height="86" rx="10" fill="#102A43" stroke="#2DD4BF" strokeWidth="1.8" />
              <text x="583" y="203" textAnchor="middle" fill="#2DD4BF" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                SWRO VESSELS
              </text>
              <line x1="544" y1="214" x2="622" y2="214" stroke="#38BDF8" strokeDasharray="4 3" />
              <line x1="544" y1="228" x2="622" y2="228" stroke="#2DD4BF" strokeDasharray="4 3" />
              <text x="583" y="247" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {snap.roOutputM3d} m³/d
              </text>
              <text x="583" y="261" textAnchor="middle" fill="#94A3B8" fontSize="9" fontFamily="JetBrains Mono, monospace">
                2×120 m³/d N+1
              </text>

              {/* Pure Permeate (#2DD4BF) -> Ground Tank */}
              <path
                d="M 634 216 C 655 216, 655 216, 675 216"
                fill="none"
                stroke="#0D9488"
                strokeOpacity="0.35"
                strokeWidth="8"
              />
              <path
                d="M 634 216 C 655 216, 655 216, 675 216"
                fill="none"
                stroke="#2DD4BF"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray="2 16"
                strokeDashoffset={isRoRunning ? flowDashOffset : 0}
              />

              {/* Concentrated Brine (#F59E0B) -> ERD Energy Recovery -> Venturi Diffuser */}
              <path
                d="M 583 268 C 583 340, 441 340, 441 293"
                fill="none"
                stroke="#F59E0B"
                strokeOpacity="0.35"
                strokeWidth="6"
              />
              <path
                d="M 583 268 C 583 340, 441 340, 441 293"
                fill="none"
                stroke="#F59E0B"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray="2 18"
                strokeDashoffset={isRoRunning ? flowDashOffset : 0}
              />
              <path
                d="M 416 293 C 416 385, 220 385, 110 385"
                fill="none"
                stroke="#F59E0B"
                strokeOpacity="0.3"
                strokeWidth="7"
              />
              <path
                d="M 416 293 C 416 385, 220 385, 110 385"
                fill="none"
                stroke="#F59E0B"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray="2 20"
                strokeDashoffset={isRoRunning ? flowDashOffset : 0}
              />
              {/* Venturi Diffuser Nozzles in deep water */}
              <circle cx="108" cy="385" r="7" fill="#F59E0B" fillOpacity="0.8" />
              <circle cx="92" cy="376" r="4" fill="#F59E0B" fillOpacity="0.55" />
              <circle cx="88" cy="393" r="4" fill="#F59E0B" fillOpacity="0.55" />
              <text x="115" y="410" fill="#FBBF24" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                VENTURI BRINE DIFFUSER (-18m, &lt;1.5 psu · {snap.brineM3d} m³/d)
              </text>
            </g>
          )}

          {/* ================= MODE B: INLAND BWRO ================= */}
          {mode === 'bwro' && (
            <g>
              {/* Subsurface Brackish Aquifer */}
              <rect x="20" y="340" width="230" height="82" rx="6" fill="#0F2942" stroke="#38BDF8" strokeOpacity="0.45" />
              <text x="34" y="362" fill="#38BDF8" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                BRACKISH AQUIFER (3,800 ppm TDS)
              </text>
              {/* Water table drops visually when drought > 60 */}
              <rect
                x="30"
                y={params.droughtDays > 60 ? 386 : 372}
                width="210"
                height={params.droughtDays > 60 ? 28 : 42}
                rx="3"
                fill="#0284C7"
                fillOpacity="0.55"
              />
              <text x="34" y="405" fill="#E0F2FE" fontSize="10" fontFamily="JetBrains Mono, monospace">
                Borehole Yield: {snap.boreholeYieldPct}% {params.droughtDays > 60 ? '(DROUGHT TAPER)' : '(NOMINAL)'}
              </text>

              {/* Borehole Vertical Pipe */}
              <path
                d="M 135 375 L 135 235 L 270 235"
                fill="none"
                stroke="#38BDF8"
                strokeOpacity="0.3"
                strokeWidth="8"
              />
              <path
                d="M 135 375 L 135 235 L 270 235"
                fill="none"
                stroke="#38BDF8"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="2 18"
                strokeDashoffset={isRoRunning ? flowDashOffset : 0}
              />

              {/* Low-Pressure BWRO Container */}
              <rect x="270" y="185" width="175" height="96" rx="8" fill="#102A43" stroke="#2DD4BF" strokeWidth="1.8" />
              <text x="357" y="207" textAnchor="middle" fill="#2DD4BF" fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                LOW-PRESSURE BWRO
              </text>
              <text x="357" y="229" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {snap.roOutputM3d} m³/d
              </text>
              <rect x="310" y="243" width="94" height="22" rx="4" fill="#064E3B" stroke="#10B981" />
              <text x="357" y="258" textAnchor="middle" fill="#6EE7B7" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                1.2 kWh/m³
              </text>

              {/* Permeate Conduit to Tank */}
              <path d="M 445 218 L 675 218" fill="none" stroke="#0D9488" strokeOpacity="0.35" strokeWidth="8" />
              <path
                d="M 445 218 L 675 218"
                fill="none"
                stroke="#2DD4BF"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="2 18"
                strokeDashoffset={isRoRunning ? flowDashOffset : 0}
              />

              {/* Brine Reject -> Lined Solar Evaporation / Halophyte Forage Pond */}
              <path
                d="M 357 281 L 357 355 L 430 355"
                fill="none"
                stroke="#F59E0B"
                strokeOpacity="0.35"
                strokeWidth="6"
              />
              <path
                d="M 357 281 L 357 355 L 430 355"
                fill="none"
                stroke="#F59E0B"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray="2 16"
                strokeDashoffset={isRoRunning ? flowDashOffset : 0}
              />
              <rect x="430" y="330" width="215" height="86" rx="8" fill="#1E293B" stroke="#F59E0B" strokeWidth="1.6" />
              <rect x="442" y="358" width="191" height="32" rx="4" fill="#78350F" fillOpacity="0.7" />
              <text x="537" y="349" textAnchor="middle" fill="#FBBF24" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                LINED EVAP / HALOPHYTE POND
              </text>
              <text x="537" y="378" textAnchor="middle" fill="#86EFAC" fontSize="10" fontFamily="JetBrains Mono, monospace">
                Salicornia Forage · Zero Aquifer Leak
              </text>
              <text x="537" y="405" textAnchor="middle" fill="#CBD5E1" fontSize="9" fontFamily="JetBrains Mono, monospace">
                Brine Concentrate: {snap.brineM3d} m³/d
              </text>

              {/* Coastal Mutual-Aid Tanker Reception Manifold (when droughtDays > 60) */}
              <line x1="470" y1="305" x2="675" y2="305" stroke="#475569" strokeWidth="2" strokeDasharray="5 4" />
              {params.droughtDays > 60 ? (
                <g>
                  <path
                    d="M 555 292 L 675 292"
                    fill="none"
                    stroke="#2DD4BF"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray="2 14"
                    strokeDashoffset={flowDashOffset}
                  />
                  {/* Animated 20 m³ Food-Grade Tanker */}
                  <g transform={`translate(${tankerX}, 268)`}>
                    <rect x="0" y="6" width="46" height="20" rx="5" fill="#2DD4BF" stroke="#FFFFFF" strokeWidth="1.2" />
                    <rect x="47" y="11" width="16" height="15" rx="2" fill="#E2E8F0" />
                    <circle cx="12" cy="28" r="4.5" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.5" />
                    <circle cx="36" cy="28" r="4.5" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.5" />
                    <circle cx="55" cy="28" r="4.5" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.5" />
                    <text x="23" y="19" textAnchor="middle" fill="#0B2545" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                      20m³
                    </text>
                  </g>
                  <rect x="466" y="236" width="194" height="22" rx="4" fill="#7C2D12" stroke="#FB923C" />
                  <text x="563" y="250" textAnchor="middle" fill="#FED7AA" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                    COASTAL TANKER TOP-UP: +{snap.tankerTopUpM3d} m³/d
                  </text>
                </g>
              ) : (
                <text x="565" y="294" textAnchor="middle" fill="#64748B" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                  Tanker Reception Manifold (Standby · Drought ≤ 60d)
                </text>
              )}
            </g>
          )}

          {/* ================= MODE C: ASAL GEOTHERMAL HYBRID ================= */}
          {mode === 'geothermal' && (
            <g>
              {/* Deep Asal Rift Thermal Reservoir */}
              <rect x="20" y="340" width="295" height="84" rx="8" fill="url(#geoGlowGrad)" stroke="#FB7185" strokeWidth="1.6" />
              <text x="167" y="365" textAnchor="middle" fill="#FECDD3" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                LAKE ASSAL RIFT RESERVOIR (359–363°C)
              </text>
              <text x="167" y="385" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                Superheated Geothermal Brine &amp; Steam
              </text>
              <text x="167" y="405" textAnchor="middle" fill="#FDA4AF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                Zero Solar Intermittency · 24/7 Firm Baseload
              </text>

              {/* Rising Steam Particles (#FB7185) */}
              <path
                d="M 110 340 L 110 245 L 220 245"
                fill="none"
                stroke="#FB7185"
                strokeOpacity="0.35"
                strokeWidth="8"
              />
              <path
                d="M 110 340 L 110 245 L 220 245"
                fill="none"
                stroke="#FB7185"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray="3 18"
                strokeDashoffset={flowDashOffset}
              />

              {/* Spinning Binary Organic Rankine Turbine */}
              <rect x="220" y="180" width="142" height="122" rx="8" fill="#102A43" stroke="#FB7185" strokeWidth="1.8" />
              <text x="291" y="200" textAnchor="middle" fill="#FDA4AF" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                BINARY TURBINE
              </text>
              <g transform={`translate(291, 240) rotate(${turbineAngle})`}>
                <circle r="24" fill="#1E293B" stroke="#FB7185" strokeWidth="2.2" />
                <line x1="-20" y1="0" x2="20" y2="0" stroke="#FECDD3" strokeWidth="2.5" />
                <line x1="0" y1="-20" x2="0" y2="20" stroke="#FECDD3" strokeWidth="2.5" />
                <line x1="-14" y1="-14" x2="14" y2="14" stroke="#FB7185" strokeWidth="2" />
                <line x1="-14" y1="14" x2="14" y2="-14" stroke="#FB7185" strokeWidth="2" />
                <circle r="5.5" fill="#FB7185" />
              </g>
              <text x="291" y="286" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {snap.geothermalKw} kW 24/7 FIRM
              </text>

              {/* Steady 24/7 Green Power Bus -> RO Desalination Train */}
              <path
                d="M 362 238 L 432 238"
                fill="none"
                stroke="#10B981"
                strokeWidth="5"
                strokeDasharray="6 6"
                strokeDashoffset={flowDashOffset}
              />
              <rect x="432" y="182" width="175" height="114" rx="8" fill="#102A43" stroke="#2DD4BF" strokeWidth="1.8" />
              <text x="519" y="203" textAnchor="middle" fill="#2DD4BF" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                HYBRID RO BASELOAD
              </text>
              <text x="519" y="229" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {snap.roOutputM3d} m³/d (24h)
              </text>
              <rect x="454" y="245" width="130" height="24" rx="4" fill="#064E3B" stroke="#10B981" />
              <text x="519" y="261" textAnchor="middle" fill="#6EE7B7" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                LCOW: $1.48 / m³
              </text>
              <text x="519" y="284" textAnchor="middle" fill="#94A3B8" fontSize="9" fontFamily="JetBrains Mono, monospace">
                vs $2.08/m³ Solar-Only
              </text>

              {/* Permeate Conduit to Tank */}
              <path d="M 607 224 L 675 224" fill="none" stroke="#2DD4BF" strokeWidth="4.5" strokeDasharray="2 16" strokeDashoffset={flowDashOffset} />

              {/* Simulator State Banner */}
              <rect
                x="355"
                y="344"
                width="290"
                height="48"
                rx="6"
                fill={params.geothermalPhase2 ? '#064E3B' : '#1E293B'}
                stroke={params.geothermalPhase2 ? '#10B981' : '#64748B'}
              />
              <text x="500" y="365" textAnchor="middle" fill={params.geothermalPhase2 ? '#6EE7B7' : '#CBD5E1'} fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {params.geothermalPhase2
                  ? '✓ ENABLED IN NATIONAL SIMULATOR'
                  : '○ STANDBY IN NATIONAL SIMULATOR'}
              </text>
              <text x="500" y="382" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                National Effective LCOW: ${result.effectiveLcowUsd.toFixed(2)}/m³
              </text>
            </g>
          )}

          {/* ================= SHARED GROUND STORAGE TANK & COMMUNITY DRAW ================= */}
          <g>
            {/* Tank Shell */}
            <rect x="675" y="190" width="92" height="160" rx="6" fill="#0F2942" stroke="#94A3B8" strokeWidth="2" />
            {/* Animated Water Level */}
            <rect
              x="679"
              y={waterTopY}
              width="84"
              height={waterHeight}
              rx="3"
              fill="url(#permeateTankGrad)"
            />
            <line x1="679" y1={waterTopY} x2="763" y2={waterTopY} stroke="#99F6E4" strokeWidth="2" />
            <text x="721" y="176" textAnchor="middle" fill="#E2E8F0" fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {params.tankSizeM3.toLocaleString()} m³ TANK
            </text>
            <text x="721" y="268" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {snap.tankFillPct}%
            </text>
            <text x="721" y="286" textAnchor="middle" fill="#CCFBF1" fontSize="10" fontFamily="JetBrains Mono, monospace">
              {snap.tankVolumeM3} m³
            </text>

            {/* Tank -> Community Kiosk Draw */}
            <path d="M 767 312 L 822 312" fill="none" stroke="#0D9488" strokeOpacity="0.35" strokeWidth="7" />
            <path
              d="M 767 312 L 822 312"
              fill="none"
              stroke="#2DD4BF"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="2 14"
              strokeDashoffset={flowDashOffset}
            />
            <rect x="822" y="268" width="84" height="82" rx="6" fill="#102A43" stroke="#2DD4BF" strokeOpacity="0.7" />
            <text x="864" y="292" textAnchor="middle" fill="#2DD4BF" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              COMMUNITY
            </text>
            <text x="864" y="307" textAnchor="middle" fill="#2DD4BF" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              KIOSK DRAW
            </text>
            <text x="864" y="330" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {snap.demandM3d} m³/d
            </text>
          </g>
        </svg>
      </div>

      {/* Live Telemetry & "Water Storage as Energy Storage" Banner */}
      <div
        aria-live="polite"
        style={{
          marginTop: '1rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
          gap: '0.65rem',
        }}
      >
        <div style={{ padding: '0.65rem 0.8rem', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.74rem', color: '#475569' }}>
            <Sun size={14} color="#D97706" aria-hidden="true" /> Solar PV Output
          </div>
          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, fontSize: '1.08rem', color: '#0B2545' }}>
            {snap.pvOutputKw.toFixed(1)} / {snap.pvMaxKw} kW
          </div>
        </div>

        <div style={{ padding: '0.65rem 0.8rem', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.74rem', color: '#475569' }}>
            <BatteryCharging size={14} color="#0E7490" aria-hidden="true" /> LFP BESS SOC
          </div>
          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, fontSize: '1.08rem', color: '#0B2545' }}>
            {snap.bessKwh} / {snap.bessMaxKwh} kWh ({snap.bessPct}%)
          </div>
        </div>

        <div style={{ padding: '0.65rem 0.8rem', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.74rem', color: '#475569' }}>
            <Droplets size={14} color="#059669" aria-hidden="true" /> RO / Tank Level
          </div>
          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, fontSize: '1.08rem', color: '#0B2545' }}>
            {snap.roOutputM3d} m³/d · {snap.tankFillPct}%
          </div>
        </div>

        <div style={{ padding: '0.65rem 0.8rem', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.74rem', color: '#475569' }}>
            {mode === 'geothermal' ? (
              <Flame size={14} color="#E11D48" aria-hidden="true" />
            ) : mode === 'bwro' && params.droughtDays > 60 ? (
              <Truck size={14} color="#C2410C" aria-hidden="true" />
            ) : (
              <Gauge size={14} color="#0E7490" aria-hidden="true" />
            )}
            {mode === 'bwro' && params.droughtDays > 60 ? 'Tanker Top-Up' : 'Specific Energy / LCOW'}
          </div>
          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, fontSize: '1.08rem', color: '#0B2545' }}>
            {mode === 'bwro' && params.droughtDays > 60
              ? `+${snap.tankerTopUpM3d} m³/d`
              : `${snap.secKwhM3.toFixed(1)} kWh/m³ · $${snap.lcowUsd.toFixed(2)}`}
          </div>
        </div>
      </div>

      {/* Engineering Insight Callout */}
      <div
        style={{
          marginTop: '0.85rem',
          padding: '0.75rem 0.95rem',
          borderRadius: '8px',
          background: '#F0FDFA',
          borderLeft: '4px solid #0E7490',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.65rem',
        }}
      >
        <div style={{ marginTop: '2px', flexShrink: 0 }}>
          {mode === 'swro' ? (
            <Waves size={18} color="#0E7490" aria-hidden="true" />
          ) : (
            <Activity size={18} color="#0E7490" aria-hidden="true" />
          )}
        </div>
        <div style={{ fontSize: '0.86rem', color: '#0B2545', lineHeight: 1.45 }}>
          <strong>Water Storage as Energy Storage:</strong> {snap.energyStorageNote}
        </div>
      </div>
    </article>
  );
}
