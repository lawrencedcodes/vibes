import type { DjiboutiNode, SimulationParams } from '../types/model';

export interface ScenarioPreset {
  id: string;
  label: string;
  description: string;
  params: SimulationParams;
}

export interface CentralizedProblem {
  id: string;
  title: string;
  metric: string;
  thresholdOrBenchmark: string;
  systemImpact: string;
  distributedRemedy: string;
}

export interface HardeningAuditRow {
  id: string;
  subsystem: string;
  initialDraft: string;
  hardenedSpec: string;
  engineeringRationale: string;
}

export interface CapexLineItem {
  id: string;
  component: string;
  specification: string;
  costUsd: number;
  sharePct: number;
}

export interface NetworkCapexItem {
  id: string;
  category: string;
  quantity: string;
  unitCostUsd: number;
  totalUsd: number;
  notes: string;
}

export interface LcowBenchmark {
  id: string;
  source: string;
  lcowMinUsd: number;
  lcowMaxUsd: number;
  lcowMidUsd: number;
  displayRange: string;
  reliabilityNote: string;
  isDsdn: boolean;
}

export interface RoadmapPhase {
  phase: 1 | 2 | 3;
  title: string;
  timeframe: string;
  nodeCountLabel: string;
  capexLabel: string;
  objectives: string[];
  deliverables: string;
}

export interface RiskMatrixRow {
  id: string;
  risk: string;
  category: string;
  severity: 'High' | 'Medium-High' | 'Medium';
  triggerCondition: string;
  engineeredMitigation: string;
  governanceOwner: string;
}

export const DEFAULT_SIM_PARAMS: SimulationParams = {
  droughtDays: 45,
  ethiopiaPipelinePct: 16,
  deployedNodes: 10,
  surgeRedundancyPct: 20,
  tankSizeM3: 1000,
  simultaneousOutages: 0,
  faultedNodeIds: [],
  geothermalPhase2: false,
};

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'normal-dry',
    label: 'Normal Dry Season (14d)',
    description:
      'Typical seasonal dry spell with baseline 16% Ethiopia pipeline utilization and full 10-node coastal-inland readiness.',
    params: {
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 14,
      ethiopiaPipelinePct: 16,
      deployedNodes: 10,
      surgeRedundancyPct: 20,
      tankSizeM3: 1000,
      simultaneousOutages: 0,
      faultedNodeIds: [],
      geothermalPhase2: false,
    },
  },
  {
    id: 'severe-el-nino',
    label: 'Severe El Niño (60d)',
    description:
      '60-day El Niño rainfall failure degrading inland aquifers while a coastal train undergoes scheduled maintenance outage.',
    params: {
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 60,
      ethiopiaPipelinePct: 12,
      deployedNodes: 10,
      surgeRedundancyPct: 20,
      tankSizeM3: 1000,
      simultaneousOutages: 1,
      faultedNodeIds: [],
      geothermalPhase2: false,
    },
  },
  {
    id: 'mega-drought',
    label: 'Historic Mega-Drought (120d)',
    description:
      '120-day prolonged Horn of Africa drought severely depleting centralized wells and stressing inland brackish reserves.',
    params: {
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 120,
      ethiopiaPipelinePct: 8,
      deployedNodes: 10,
      surgeRedundancyPct: 25,
      tankSizeM3: 1000,
      simultaneousOutages: 1,
      faultedNodeIds: [],
      geothermalPhase2: false,
    },
  },
  {
    id: 'pipeline-failure-90d',
    label: 'Ethiopia Pipeline Failure + 90d Drought',
    description:
      'Cross-border pipeline bottleneck drops to 4% during a 90-day drought with 2 concurrent node faults testing N+1 surge and tanker mutual aid.',
    params: {
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 90,
      ethiopiaPipelinePct: 4,
      deployedNodes: 10,
      surgeRedundancyPct: 20,
      tankSizeM3: 1000,
      simultaneousOutages: 2,
      faultedNodeIds: [],
      geothermalPhase2: false,
    },
  },
];

export const DJIBOUTI_NODES: DjiboutiNode[] = [
  {
    id: 'sagallou',
    name: 'Sagallou Coastal Baseline',
    region: 'Tadjourah',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 4200,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'tadjourah',
    distanceToNeighborKm: 28,
    mapX: 390,
    mapY: 235,
    phase: 1,
    notes:
      'Phase 1 Gulf of Tadjourah coastal pilot with subsurface beachwell intake, dual 120 m³/d N+1 SWRO skids, and Venturi brine outfall.',
  },
  {
    id: 'balbala-north',
    name: 'Balbala North Peri-Urban',
    region: 'Djibouti City',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 4800,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'arta-pk12',
    distanceToNeighborKm: 18,
    mapX: 465,
    mapY: 325,
    phase: 1,
    notes:
      'Phase 1 peri-urban pressure relief node eliminating 44% municipal NRW transmission losses for outer Balbala settlements.',
  },
  {
    id: 'ali-sabieh',
    name: 'Ali Sabieh Relay Hub',
    region: 'Ali Sabieh',
    tier: 'inland-bwro',
    nominalCapacityM3: 160,
    surgeCapacityM3: 192,
    tankCapacityM3: 1000,
    pvCapacityKwp: 55,
    bessKwh: 100,
    populationServed: 3500,
    salinityPpm: 3800,
    specificEnergyKwhM3: 1.2,
    capexUsd: 350000,
    lcowUsd: 1.18,
    nearestNeighborId: 'holhol',
    distanceToNeighborKm: 26,
    mapX: 365,
    mapY: 425,
    phase: 1,
    notes:
      'Phase 1 inland brackish RO hub with lined evaporation and halophyte forage pond plus tanker reception manifold for drought mutual aid.',
  },
  {
    id: 'tadjourah',
    name: 'Tadjourah Bay Node',
    region: 'Tadjourah',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 4400,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'sagallou',
    distanceToNeighborKm: 28,
    mapX: 445,
    mapY: 210,
    phase: 2,
    notes:
      'Northern gulf anchor paired with Sagallou across a 28 km mutual-aid tanker corridor, securing port and coastal village demand.',
  },
  {
    id: 'obock',
    name: 'Obock Maritime Node',
    region: 'Obock',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 4100,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'khor-angar',
    distanceToNeighborKm: 29,
    mapX: 545,
    mapY: 165,
    phase: 2,
    notes:
      'Bab-el-Mandeb coastal node replacing diesel-hauled water in Obock with autonomous solar SWRO and 1,000 m³ strategic reserve.',
  },
  {
    id: 'arta-pk12',
    name: 'Arta / PK12 Corridor',
    region: 'Arta',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 4000,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'balbala-north',
    distanceToNeighborKm: 18,
    mapX: 425,
    mapY: 345,
    phase: 2,
    notes:
      'Strategic southern gulf corridor node bridging Djibouti City logistics and inland highway corridors via 18 km Balbala link.',
  },
  {
    id: 'dikhil',
    name: 'Dikhil Brackish Relay',
    region: 'Dikhil',
    tier: 'inland-bwro',
    nominalCapacityM3: 160,
    surgeCapacityM3: 192,
    tankCapacityM3: 1000,
    pvCapacityKwp: 55,
    bessKwh: 100,
    populationServed: 3400,
    salinityPpm: 4500,
    specificEnergyKwhM3: 1.2,
    capexUsd: 350000,
    lcowUsd: 1.18,
    nearestNeighborId: 'ali-sabieh',
    distanceToNeighborKm: 30,
    mapX: 255,
    mapY: 385,
    phase: 2,
    notes:
      'Western agricultural basin brackish RO relay protecting pastoralist communities against prolonged aquifer drawdown.',
  },
  {
    id: 'khor-angar',
    name: 'Khor Angar North',
    region: 'Obock',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 3600,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'obock',
    distanceToNeighborKm: 29,
    mapX: 575,
    mapY: 105,
    phase: 2,
    notes:
      'Northern coastal frontier node eliminating informal $8–12/m³ water trucking along the Obock-Eritrea littoral.',
  },
  {
    id: 'loyada',
    name: 'Loyada Border Coast',
    region: 'Arta/South',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 3800,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'balbala-north',
    distanceToNeighborKm: 21,
    mapX: 530,
    mapY: 355,
    phase: 2,
    notes:
      'Southeastern coastal node safeguarding Loyada border communities and providing 21 km mutual-aid surge to Djibouti South.',
  },
  {
    id: 'holhol',
    name: 'Holhol Transit Relay',
    region: 'Ali Sabieh',
    tier: 'inland-bwro',
    nominalCapacityM3: 160,
    surgeCapacityM3: 192,
    tankCapacityM3: 1000,
    pvCapacityKwp: 55,
    bessKwh: 100,
    populationServed: 3200,
    salinityPpm: 3200,
    specificEnergyKwhM3: 1.2,
    capexUsd: 350000,
    lcowUsd: 1.18,
    nearestNeighborId: 'ali-sabieh',
    distanceToNeighborKm: 26,
    mapX: 420,
    mapY: 395,
    phase: 2,
    notes:
      'Inland rail and refugee-hosting corridor relay operating at 1.2 kWh/m³ low-pressure BWRO with solar evaporation brine containment.',
  },
];

export const CENTRALIZED_PROBLEMS: CentralizedProblem[] = [
  {
    id: 'pipeline-bottleneck',
    title: 'Ethiopia Cross-Border Pipeline Bottleneck',
    metric: '4–21% Capacity ($339M CAPEX)',
    thresholdOrBenchmark: '103,000 m³/d nominal vs ~16,500 m³/d actual',
    systemImpact:
      'Single-point 220 km transmission vulnerability under-utilized due to grid energy constraints and regional pressure losses.',
    distributedRemedy:
      'Autonomous solar-powered coastal & inland nodes produce water directly at demand centers with zero cross-border pumping.',
  },
  {
    id: 'urban-nrw',
    title: 'Urban Non-Revenue Water (NRW) Leakage',
    metric: '44% Water Loss',
    thresholdOrBenchmark: '<15% international municipal benchmark',
    systemImpact:
      'Nearly half of centralized treated water leaks out of aging urban mains before reaching peripheral households.',
    distributedRemedy:
      'Point-of-use containerized skids paired with 1,000 m³ local tanks and prepaid D-Money kiosks cut distribution loss below 5%.',
  },
  {
    id: 'rural-urban-gap',
    title: 'Rural–Urban Coverage Disparity',
    metric: '47% Rural vs 83% Urban',
    thresholdOrBenchmark: '100% SDG 6.1 Universal Access',
    systemImpact:
      'Rural communities outside Djibouti City rely on depleting shallow wells or $4–$12/m³ informal private water tankers.',
    distributedRemedy:
      '7 coastal SWRO + 3 inland BWRO nodes serve 39,000+ priority residents directly and stabilize rural pricing at $0.90–$1.40/m³.',
  },
  {
    id: 'absolute-scarcity',
    title: 'Extreme Renewable Water Scarcity',
    metric: '185 m³/yr per capita',
    thresholdOrBenchmark: '500 m³/yr UN Absolute Scarcity Threshold',
    systemImpact:
      '74,000 m³/day national demand faces a projected 77,000 m³/day structural deficit as inland aquifers salinize under drought.',
    distributedRemedy:
      'Drought-proof Gulf of Tadjourah seawater intake provides infinite feedstock decoupled from rainfall and inland aquifer decline.',
  },
];

export const HARDENING_AUDIT_ROWS: HardeningAuditRow[] = [
  {
    id: 'pv-erd-bess',
    subsystem: 'Solar PV, ERD & Thermal Storage',
    initialDraft: '30 kWc PV array without energy recovery or high-temp battery sizing',
    hardenedSpec:
      '155 kWp bifacial PV + Isobaric ERD (3.0 kWh/m³) + 300 kWh High-Temp LFP BESS',
    engineeringRationale:
      'Prevents 3–5× energy under-sizing; handles 45°C Red Sea thermal derating and achieves 600 kWh/day demand cleanly.',
  },
  {
    id: 'n-plus-1-skids',
    subsystem: 'Desalination Train Redundancy',
    initialDraft: 'Single 200 m³/d RO skid (100% single point of failure)',
    hardenedSpec:
      'N+1 Dual 120 m³/d containerized SWRO skids (200 m³/d nominal, 240 m³/d surge)',
    engineeringRationale:
      'Allows hot-swap membrane CIP or pump repair on one train while sustaining 60%–120% community output.',
  },
  {
    id: 'beachwell-intake',
    subsystem: 'Marine Intake & Pretreatment',
    initialDraft: 'Open surface sea suction prone to algal blooms & silt fouling',
    hardenedSpec:
      'Subsurface coastal beachwell intake (SDI < 3) + automated UF ultrafiltration',
    engineeringRationale:
      'Natural sand-bed filtration cuts chemical coagulant dosing by >60% and extends RO membrane life to 5–7 years.',
  },
  {
    id: 'brine-management',
    subsystem: 'Brine Dispersion & Zero Aquifer Harm',
    initialDraft: 'Unbuffered shore discharge or inland brine trenching',
    hardenedSpec:
      'Coastal multi-port Venturi diffuser (<1.5 psu delta at 20m) & inland lined evaporation / halophyte ponds',
    engineeringRationale:
      'Protects Red Sea coral reefs from hypersaline plumes and prevents permanent salinization of inland brackish aquifers.',
  },
  {
    id: 'remineralization',
    subsystem: 'Post-Treatment & Potable Safety',
    initialDraft: 'Raw RO permeate without mineral balancing or residual disinfection',
    hardenedSpec:
      'Calcite/dolomite remineralization + UV disinfection + 0.3 mg/L free chlorine residual',
    engineeringRationale:
      'Eliminates pipe corrosion, restores WHO-compliant taste/electrolytes, and secures 5-day tank storage against biofilm.',
  },
  {
    id: 'kiosk-escrow',
    subsystem: 'Revenue Ring-Fencing & O&M Sustainability',
    initialDraft: 'Manual cash collection vulnerable to municipal diversion',
    hardenedSpec:
      'Smart D-Money prepaid water kiosk ($0.90–$1.40/m³) into ring-fenced O&M escrow',
    engineeringRationale:
      'Guarantees dedicated liquidity for local caretakers, membrane replacements, and mobile maintenance SLA (<48 hr).',
  },
];

export const CAPEX_BREAKDOWN_COASTAL: CapexLineItem[] = [
  {
    id: 'solar-bess',
    component: 'Bifacial Solar PV (155 kWp) + High-Temp LFP BESS (300 kWh)',
    specification: '155 kWp elevated canopy array + 300 kWh thermally managed LFP shelter',
    costUsd: 165000,
    sharePct: 26.0,
  },
  {
    id: 'swro-erd',
    component: '2×120 m³/d SWRO Skids + Isobaric ERD + Pretreatment/Remineralization',
    specification: 'Dual N+1 ISO containers, PX isobaric ERD (3.0 kWh/m³), UF, calcite & UV/Cl₂',
    costUsd: 245000,
    sharePct: 38.6,
  },
  {
    id: 'intake-outfall',
    component: 'Subsurface Beachwell Intake + Venturi Brine Diffuser',
    specification: 'Dual HDPE coastal wells (SDI < 3) + 18m deep multi-port Venturi outfall',
    costUsd: 85000,
    sharePct: 13.4,
  },
  {
    id: 'storage-tank',
    component: '1,000 m³ Reflective Ground Storage Tank',
    specification: 'Epoxy-coated bolted steel tank with solar-reflective roof (5-day reserve)',
    costUsd: 80000,
    sharePct: 12.6,
  },
  {
    id: 'civil-kiosk',
    component: 'Civil Works, Telemetry, Tanker Bay & Smart Kiosk',
    specification: 'Pad foundations, IoT SCADA telemetry, mutual-aid loading bay, D-Money kiosk',
    costUsd: 60000,
    sharePct: 9.4,
  },
];

export const CAPEX_BREAKDOWN_NETWORK: NetworkCapexItem[] = [
  {
    id: 'coastal-nodes',
    category: 'Tier-1 Coastal Solar SWRO Nodes (200 m³/d)',
    quantity: '7 Nodes',
    unitCostUsd: 635000,
    totalUsd: 4445000,
    notes: 'Sagallou, Balbala North, Tadjourah, Obock, Arta/PK12, Khor Angar, Loyada',
  },
  {
    id: 'inland-nodes',
    category: 'Tier-2 Inland Solar BWRO Relays (160 m³/d)',
    quantity: '3 Nodes',
    unitCostUsd: 350000,
    totalUsd: 1050000,
    notes: 'Ali Sabieh, Dikhil, Holhol — includes lined evaporation & halophyte ponds',
  },
  {
    id: 'spare-hub',
    category: 'Djibouti City Central Spare Parts & Membrane Hub',
    quantity: '1 Facility',
    unitCostUsd: 750000,
    totalUsd: 750000,
    notes: 'Pre-staged SWRO/BWRO elements, high-pressure pumps, ERD cartridges, SCADA server',
  },
  {
    id: 'om-trucks',
    category: 'Mobile O&M Workshop Trucks (<48 hr SLA)',
    quantity: '2 Units',
    unitCostUsd: 325000,
    totalUsd: 650000,
    notes: 'Equipped for hot-swap train maintenance across <30 km coastal/inland corridors',
  },
  {
    id: 'tanker-fleet',
    category: 'Food-Grade Mutual-Aid Water Tankers (20 m³) & Contingency',
    quantity: '4 Tankers + Engineering',
    unitCostUsd: 176250,
    totalUsd: 705000,
    notes: 'Dedicated mutual-aid fleet + EPC commissioning & caretaker training (~$7.60M total)',
  },
];

export const LCOW_BENCHMARKS: LcowBenchmark[] = [
  {
    id: 'inland-bwro',
    source: 'DSDN Tier-2 Inland Solar BWRO',
    lcowMinUsd: 1.05,
    lcowMaxUsd: 1.32,
    lcowMidUsd: 1.18,
    displayRange: '$1.18/m³',
    reliabilityNote: 'Low-pressure 1.2 kWh/m³ brackish treatment powered by 55 kWp PV.',
    isDsdn: true,
  },
  {
    id: 'geothermal-hybrid',
    source: 'Phase II Asal Geothermal Hybrid (359–363°C)',
    lcowMinUsd: 1.35,
    lcowMaxUsd: 1.60,
    lcowMidUsd: 1.48,
    displayRange: '$1.48/m³',
    reliabilityNote: '24/7 geothermal baseload eliminates BESS cycling and scales throughput.',
    isDsdn: true,
  },
  {
    id: 'coastal-swro',
    source: 'DSDN Tier-1 Coastal Solar SWRO',
    lcowMinUsd: 1.92,
    lcowMaxUsd: 2.25,
    lcowMidUsd: 2.08,
    displayRange: '$2.08/m³',
    reliabilityNote: 'Drought-proof seawater feed with isobaric ERD and 20-year lifecycle.',
    isDsdn: true,
  },
  {
    id: 'ethiopia-pipeline',
    source: 'Ethiopia Pipeline at 16% Utilization',
    lcowMinUsd: 4.50,
    lcowMaxUsd: 7.80,
    lcowMidUsd: 6.15,
    displayRange: '$4.50–$7.80/m³',
    reliabilityNote: '$339M CAPEX amortized across low 4–21% delivered flow + 44% NRW.',
    isDsdn: false,
  },
  {
    id: 'informal-tankers',
    source: 'Informal Rural Water Tankers',
    lcowMinUsd: 4.00,
    lcowMaxUsd: 12.00,
    lcowMidUsd: 8.00,
    displayRange: '$4.00–$12.00/m³',
    reliabilityNote: 'Diesel-exposed emergency hauling during droughts with unverified quality.',
    isDsdn: false,
  },
];

export const ROADMAP_PHASES: RoadmapPhase[] = [
  {
    phase: 1,
    title: 'Phase 1: Hardened Coastal & Inland Pilot',
    timeframe: 'Months 0 – 18',
    nodeCountLabel: '3 Priority Nodes (Sagallou, Balbala North, Ali Sabieh)',
    capexLabel: '$2.3M (Pilot + Telemetry Core)',
    objectives: [
      'Validate subsurface beachwell SDI < 3 performance and 45°C high-temp LFP BESS thermal stability.',
      'Commission Smart D-Money prepaid water kiosks and ring-fenced O&M escrow accounts.',
      'Certify initial cohort of 10 regional node caretakers with ONEAD & MAEPE-RH.',
    ],
    deliverables: '6-month continuous drought-resilience telemetry audit & bankable Phase 2 dossier.',
  },
  {
    phase: 2,
    title: 'Phase 2: 10-Node National Mutual-Aid Network',
    timeframe: 'Months 18 – 36',
    nodeCountLabel: '10 Nodes National Grid (7 Coastal SWRO + 3 Inland BWRO)',
    capexLabel: '$7.6M Cumulative Network',
    objectives: [
      'Deploy remaining 7 nodes across Tadjourah, Obock, Arta/PK12, Dikhil, Khor Angar, Loyada, and Holhol.',
      'Stand up Djibouti City Central Spare Parts Warehouse and 2 Mobile O&M Workshop Trucks (<48 hr SLA).',
      'Train 20–30 certified local operators and commission 4 food-grade 20 m³ mutual-aid tankers.',
    ],
    deliverables: '39,000+ residents protected at <1/10th Doraleh CAPEX with <30 km node mutual aid.',
  },
  {
    phase: 3,
    title: 'Phase 3: Municipal Integration & Asal Geothermal Hybrid',
    timeframe: 'Months 36 – 60',
    nodeCountLabel: '15+ Nodes + Asal Geothermal Tie-In',
    capexLabel: 'Blended GCF / AfDB / World Bank Scale-Up',
    objectives: [
      'Connect coastal nodes to Lake Assal 359–363°C geothermal baseload power, reducing LCOW to $1.48/m³.',
      'Integrate pressurized node loops into rehabilitated ONEAD municipal zones (DJIRESA alignment).',
      'Establish Horn of Africa regional modular desalination manufacturing & training hub in Djibouti.',
    ],
    deliverables: '24/7 decarbonized national water backbone with zero cross-border single points of failure.',
  },
];

export const RISK_MATRIX: RiskMatrixRow[] = [
  {
    id: 'membrane-fouling',
    risk: 'RO Membrane Biofouling & Scaling',
    category: 'Hydraulic / Process',
    severity: 'High',
    triggerCondition: 'Turbidity spikes, algal blooms, or missed CIP cleaning cycles',
    engineeredMitigation:
      'Subsurface beachwell intake (SDI < 3), automated UF pretreatment, automatic permeate flush on shutdown, and pre-staged membrane spares at Central Hub.',
    governanceOwner: 'ONEAD Technical Directorate + Mobile O&M Team',
  },
  {
    id: 'thermal-derating',
    risk: 'Solar Intermittency & 45°C Thermal Derating',
    category: 'Energy / Climate',
    severity: 'High',
    triggerCondition: 'Summer ambient >45°C reducing PV/inverter efficiency and battery lifespan',
    engineeredMitigation:
      '155 kWp bifacial canopy with convective airflow, thermally insulated LFP BESS shelter, and "Water Storage as Energy Storage" 1,000 m³ tanks.',
    governanceOwner: 'MAEPE-RH / Node Caretakers',
  },
  {
    id: 'maintenance-vacuum',
    risk: 'Rural Maintenance Vacuum & Spare Parts Stockout',
    category: 'Operations',
    severity: 'High',
    triggerCondition: 'Remote pump or ERD failure without local parts or technician dispatch',
    engineeredMitigation:
      '20–30 certified local caretakers, Djibouti City Central Warehouse, <48 hr Mobile O&M Truck SLA, and automated IoT differential-pressure alerts.',
    governanceOwner: 'Ring-Fenced Escrow Operator & ONEAD',
  },
  {
    id: 'brine-impact',
    risk: 'Marine Hypersalinity or Inland Aquifer Salinization',
    category: 'Environmental',
    severity: 'Medium-High',
    triggerCondition: 'Concentrated RO reject discharged near shallow coral or unlined inland soil',
    engineeredMitigation:
      '18m-deep coastal multi-port Venturi diffusers (<1.5 psu delta at 20m) and double-lined inland solar evaporation + halophyte forage ponds.',
    governanceOwner: 'Ministry of Environment & MAEPE-RH',
  },
  {
    id: 'cost-recovery',
    risk: 'Community Acceptance & Tariff Recovery Leakage',
    category: 'Financial / Social',
    severity: 'Medium',
    triggerCondition: 'Affordability pushback or diversion of cash kiosk revenues',
    engineeredMitigation:
      'D-Money mobile prepaid kiosks priced at $0.90–$1.40/m³ (75–88% cheaper than $4–$12/m³ informal tankers) locked into ring-fenced O&M escrow.',
    governanceOwner: 'Regional Water Committees & D-Money Escrow',
  },
  {
    id: 'governance-fragmentation',
    risk: 'Institutional Overlap & Financing Fragmentation',
    category: 'Institutional',
    severity: 'Medium',
    triggerCondition: 'Misalignment across ONEAD, MAEPE-RH, and donor infrastructure programs',
    engineeredMitigation:
      'Single Inter-Ministerial Steering Charter aligning World Bank DJIRESA ($35M) urban rehabilitation with GCF/AfDB/AFD/IsDB blended DSDN capital.',
    governanceOwner: 'MAEPE-RH / ONEAD Joint Steering Unit',
  },
];
