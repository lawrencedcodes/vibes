export type NodeTier = 'coastal-swro' | 'inland-bwro';
export type NodeStatus = 'nominal' | 'surge' | 'fault' | 'maintenance';

export interface DjiboutiNode {
  id: string;
  name: string;
  region: string;
  tier: NodeTier;
  nominalCapacityM3: number;
  surgeCapacityM3: number;
  tankCapacityM3: number;
  pvCapacityKwp: number;
  bessKwh: number;
  populationServed: number;
  salinityPpm: number;
  specificEnergyKwhM3: number;
  capexUsd: number;
  lcowUsd: number;
  nearestNeighborId: string;
  distanceToNeighborKm: number;
  mapX: number; // SVG viewBox 0..800
  mapY: number; // SVG viewBox 0..520
  phase: 1 | 2 | 3;
  notes: string;
}

export interface SimulationParams {
  droughtDays: number;          // 0..180 (default 45)
  ethiopiaPipelinePct: number;  // 0..100 (default 16)
  deployedNodes: number;        // 3..15 (default 10)
  surgeRedundancyPct: number;   // 0..30 (default 20)
  tankSizeM3: 500 | 1000 | 1500; // default 1000
  simultaneousOutages: 0 | 1 | 2; // default 0
  faultedNodeIds: string[];     // optional explicit node IDs toggled offline on map
  geothermalPhase2: boolean;    // default false
}

export interface DailyPoint {
  day: number;
  demandM3: number;
  centralizedSupplyM3: number;
  distributedSupplyM3: number;
  centralizedDeficitM3: number;
  distributedDeficitM3: number;
  avgTankFillPct: number;
  minTankFillPct: number;
  tankerDispatchesM3: number;
}

export interface NodeSimState {
  nodeId: string;
  deployed: boolean;
  status: NodeStatus;
  activeOutputM3: number;
  tankFillPct: number;
  tankReserveDays: number;
  receivingTankerFrom?: string;
  supplyingTankerTo?: string;
}

export interface SimulationResult {
  dailySeries: DailyPoint[];
  nodeStates: Record<string, NodeSimState>;
  totalDailyCapacityM3: number;
  totalSurgeCapacityM3: number;
  populationProtected: number;
  ruralCoveragePct: number;
  minReserveDays: number;
  droughtResilienceScore: number; // 0..100
  centralizedFailureDay: number | null;
  distributedFailureDay: number | null;
  effectiveLcowUsd: number;
  networkCapexMillionUsd: number;
  annualOpexMillionUsd: number;
  tankerTripsPerDay: number;
  co2AvoidedTonnesPerYear: number;
  summaryVerdict: string;
}
