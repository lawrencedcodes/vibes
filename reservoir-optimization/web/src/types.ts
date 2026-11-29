export type ScenarioKey = 'normal' | 'mega_drought' | 'whiplash';

export type FeaturedKey =
  | 'baseline'
  | 'cooperative_balanced'
  | 'energy_first'
  | 'drought_shield';

export type SolverType = 'static_rule' | 'nsga2' | 'de_sa';

export type DashboardView = 'cascade' | 'compare' | 'pareto' | 'math';

export interface ReservoirMetadata {
  index: number;
  id: string;
  name: string;
  capacity_bcm: number;
  dead_pool_bcm: number;
  init_storage_bcm: number;
  max_power_mw: number;
  eta: number;
  max_turb_q_m3s: number;
  max_release_bcm_mo: number;
  min_release_bcm_mo: number;
  head_base_m: number;
  head_coeff_m: number;
  head_exp: number;
  area_coeff_km2: number;
  area_exp: number;
  e_mm: number[];
}

export interface RegimeBand {
  label: string;
  type: 'drought' | 'flood';
  start_month: number;
  end_month: number;
}

export interface StressWindow extends RegimeBand {
  annual_mean_bcm: number;
  normal_window_mean_bcm: number;
  pct_change_vs_normal: number;
}

export interface ScenarioMeta {
  name: string;
  description: string;
  annual_mean_bcm: number;
  drought_mean_bcm: number;
  annual_min_bcm: number;
  annual_max_bcm: number;
  annual_cv_pct: number;
  regime_bands: RegimeBand[];
  stress_windows: StressWindow[];
}

export interface SolverStats {
  nsga2_evals: number;
  nsga2_runtime_sec: number;
  nsga2_pareto_count: number;
  de_sa_evals: number;
  de_sa_runtime_sec: number;
  de_sa_pareto_count: number;
  merged_pareto_total: number;
  merged_from_nsga2: number;
  merged_from_de_sa: number;
  exported_pareto_count: number;
  max_mass_balance_error_bcm: number;
  total_constraint_violations: number;
}

export interface SimulationMetadata {
  generated_at: string;
  horizon_months: number;
  start_ym: string;
  end_ym: string;
  months_labels: string[];
  reservoirs: ReservoirMetadata[];
  midstream_demand_monthly: number[];
  downstream_demand_monthly: number[];
  scenarios: Record<ScenarioKey, ScenarioMeta>;
  solver_stats: SolverStats;
}

export interface PolicyMeanMetrics {
  total_twh: number;
  irrigation_deficit_pct: number;
  total_evap_bcm: number;
  dead_pool_months: number;
}

export interface PolicyScenarioSummary {
  total_twh: number;
  twh_by_reservoir: [number, number, number];
  total_irrigation_deficit_bcm: number;
  irrigation_deficit_bcm: number;
  irrigation_deficit_pct: number;
  total_evap_bcm: number;
  evap_by_reservoir: [number, number, number];
  evap_saved_vs_baseline_bcm: number;
  dead_pool_months: number;
  dead_pool_reservoir_months: number;
  dead_pool_by_reservoir: [number, number, number];
  terminal_storage_bcm: number;
  terminal_storage_by_reservoir: [number, number, number];
  peak_monthly_deficit_pct: number;
  midstream_deficit_pct: number;
  total_midstream_deficit_bcm: number;
  max_mass_error_bcm: number;
  violations: number;
}

export interface PolicyScenarioTimeseries {
  storage_bcm: [number[], number[], number[]];
  release_bcm: [number[], number[], number[]];
  spill_bcm: [number[], number[], number[]];
  evap_bcm: [number[], number[], number[]];
  power_mw: [number[], number[], number[]];
  energy_twh: [number[], number[], number[]];
  dead_pool_flag: [number[], number[], number[]];
  offtake_bcm: number[];
  irrigation_delivered_bcm: number[];
  irrigation_deficit_bcm: number[];
}

export interface PolicyScenarioResult {
  summary: PolicyScenarioSummary;
  timeseries: PolicyScenarioTimeseries;
}

export interface PolicyRecord {
  id: string;
  name: string;
  role: 'baseline' | 'featured' | 'pareto';
  featured_key: FeaturedKey | null;
  solver: SolverType;
  is_pareto: boolean;
  strictly_dominates_baseline_md: boolean;
  mean_metrics: PolicyMeanMetrics;
  scenarios: Record<ScenarioKey, PolicyScenarioResult>;
}

export interface SimulationData {
  metadata: SimulationMetadata;
  scenarios_inflows: Record<ScenarioKey, [number[], number[], number[]]>;
  policies: PolicyRecord[];
}
