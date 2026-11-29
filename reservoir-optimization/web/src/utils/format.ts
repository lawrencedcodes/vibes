import type {
  RegimeBand,
  ReservoirMetadata,
  ScenarioKey,
  SolverType,
} from '../types';

export const SCENARIO_KEYS: ScenarioKey[] = [
  'mega_drought',
  'whiplash',
  'normal',
];

export const SCENARIO_SHORT_LABELS: Record<ScenarioKey, string> = {
  normal: 'Normal',
  mega_drought: 'Mega-Drought',
  whiplash: 'Whiplash',
};

export function fmtNum(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtSigned(value: number, decimals = 1, unit = ''): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  const suffix = unit ? ` ${unit}` : '';
  return `${sign}${fmtNum(value, decimals)}${suffix}`;
}

export function fmtSci(value: number): string {
  if (value === 0) return '0.0e0';
  return value.toExponential(2);
}

export function solverLabel(solver: SolverType): string {
  switch (solver) {
    case 'nsga2':
      return 'NSGA-II (pymoo)';
    case 'de_sa':
      return 'MO-DE/SA (Swarm)';
    case 'static_rule':
      return 'Static Rule';
  }
}

export function solverShortLabel(solver: SolverType): string {
  switch (solver) {
    case 'nsga2':
      return 'NSGA-II';
    case 'de_sa':
      return 'MO-DE/SA';
    case 'static_rule':
      return 'Baseline';
  }
}

export function getActiveRegimeBand(
  monthIndex: number,
  bands: RegimeBand[]
): RegimeBand | null {
  for (const b of bands) {
    if (monthIndex >= b.start_month && monthIndex <= b.end_month) {
      return b;
    }
  }
  return null;
}

export interface ReservoirFillPhysics {
  fillFraction: number;
  storageBcm: number;
  surfaceAreaKm2: number;
  headM: number;
  annualEvapMm: number;
  annualEvapBcm: number;
  evapIntensityPctPerYr: number;
  evapMcmPerStoredBcmYr: number;
  areaPerStoredBcmKm2: number;
}

/**
 * Computes exact nonlinear storage-area-head-evaporation physics directly from
 * simulation_data.json metadata.reservoirs parameters at any given fill fraction.
 */
export function computeReservoirPhysicsAtFill(
  r: ReservoirMetadata,
  fillFraction: number
): ReservoirFillPhysics {
  const f = Math.max(0.01, Math.min(1, fillFraction));
  const storageBcm = f * r.capacity_bcm;
  const surfaceAreaKm2 = r.area_coeff_km2 * Math.pow(f, r.area_exp);
  const headM = r.head_base_m + r.head_coeff_m * Math.pow(f, r.head_exp);
  const annualEvapMm = r.e_mm.reduce((acc, v) => acc + v, 0);
  // 1 km^2 * 1 mm = 1e6 m^2 * 1e-3 m = 1e3 m^3 = 1e-6 BCM
  const annualEvapBcm = surfaceAreaKm2 * annualEvapMm * 1e-6;
  const evapIntensityPctPerYr = (annualEvapBcm / storageBcm) * 100;
  const evapMcmPerStoredBcmYr = (annualEvapBcm / storageBcm) * 1000;
  const areaPerStoredBcmKm2 = surfaceAreaKm2 / storageBcm;

  return {
    fillFraction: f,
    storageBcm,
    surfaceAreaKm2,
    headM,
    annualEvapMm,
    annualEvapBcm,
    evapIntensityPctPerYr,
    evapMcmPerStoredBcmYr,
    areaPerStoredBcmKm2,
  };
}

/**
 * Interpolate a smooth continuous color scale from emerald/cyan (low evap)
 * through amber to rose (high evap) for the Pareto scatter plot.
 */
export function evapColorScale(value: number, min: number, max: number): string {
  const span = Math.max(1e-6, max - min);
  const t = Math.max(0, Math.min(1, (value - min) / span));
  // 3-stop perceptual gradient: #10b981 (emerald) -> #06b6d4 (cyan) -> #f59e0b (amber) -> #f43f5e (rose)
  const stops: [number, [number, number, number]][] = [
    [0.0, [16, 185, 129]],
    [0.35, [6, 182, 212]],
    [0.7, [245, 158, 11]],
    [1.0, [244, 63, 94]],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t <= t1) {
      const local = (t - t0) / (t1 - t0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * local);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * local);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * local);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return 'rgb(244, 63, 94)';
}
