import { DJIBOUTI_NODES } from '../data/djiboutiData';
import type {
  DailyPoint,
  DjiboutiNode,
  NodeSimState,
  SimulationParams,
  SimulationResult,
} from '../types/model';

const PHASE_3_EXPANSION_NODES: DjiboutiNode[] = [
  {
    id: 'moulhoule',
    name: 'Moulhoule Coastal Post',
    region: 'Obock',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 3100,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'khor-angar',
    distanceToNeighborKm: 27,
    mapX: 590,
    mapY: 70,
    phase: 3,
    notes: 'Phase 3 northern Bab-el-Mandeb coastal expansion node.',
  },
  {
    id: 'yoboki',
    name: 'Yoboki Basin Relay',
    region: 'Dikhil',
    tier: 'inland-bwro',
    nominalCapacityM3: 160,
    surgeCapacityM3: 192,
    tankCapacityM3: 1000,
    pvCapacityKwp: 55,
    bessKwh: 100,
    populationServed: 2900,
    salinityPpm: 4100,
    specificEnergyKwhM3: 1.2,
    capexUsd: 350000,
    lcowUsd: 1.18,
    nearestNeighborId: 'dikhil',
    distanceToNeighborKm: 29,
    mapX: 215,
    mapY: 325,
    phase: 3,
    notes: 'Phase 3 Hanlé plain agricultural brackish RO expansion node.',
  },
  {
    id: 'randa',
    name: 'Randa Highland Relay',
    region: 'Tadjourah',
    tier: 'inland-bwro',
    nominalCapacityM3: 160,
    surgeCapacityM3: 192,
    tankCapacityM3: 1000,
    pvCapacityKwp: 55,
    bessKwh: 100,
    populationServed: 2800,
    salinityPpm: 3400,
    specificEnergyKwhM3: 1.2,
    capexUsd: 350000,
    lcowUsd: 1.18,
    nearestNeighborId: 'tadjourah',
    distanceToNeighborKm: 25,
    mapX: 375,
    mapY: 165,
    phase: 3,
    notes: 'Phase 3 Day Forest / Mabla foothills brackish relay node.',
  },
  {
    id: 'doraleh-east',
    name: 'Doraleh East Industrial Node',
    region: 'Djibouti City',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 4500,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'balbala-north',
    distanceToNeighborKm: 14,
    mapX: 485,
    mapY: 300,
    phase: 3,
    notes: 'Phase 3 port-corridor decentralized SWRO reinforcement node.',
  },
  {
    id: 'wea',
    name: 'Wea Corridor Coastal Node',
    region: 'Arta',
    tier: 'coastal-swro',
    nominalCapacityM3: 200,
    surgeCapacityM3: 240,
    tankCapacityM3: 1000,
    pvCapacityKwp: 155,
    bessKwh: 300,
    populationServed: 3300,
    salinityPpm: 40000,
    specificEnergyKwhM3: 3.0,
    capexUsd: 635000,
    lcowUsd: 2.08,
    nearestNeighborId: 'arta-pk12',
    distanceToNeighborKm: 19,
    mapX: 395,
    mapY: 330,
    phase: 3,
    notes: 'Phase 3 Arta-RN1 highway corridor coastal desalination node.',
  },
];

const ALL_CATALOG_NODES: DjiboutiNode[] = [
  ...DJIBOUTI_NODES,
  ...PHASE_3_EXPANSION_NODES,
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function findNearestHealthyHelper(
  target: DjiboutiNode,
  activeNodes: DjiboutiNode[],
  faultedSet: Set<string>,
  requireCoastal = false
): DjiboutiNode | undefined {
  if (!requireCoastal) {
    const preferred = activeNodes.find(
      (n) => n.id === target.nearestNeighborId && !faultedSet.has(n.id)
    );
    if (preferred) return preferred;
  }

  const healthy = activeNodes.filter(
    (n) =>
      n.id !== target.id &&
      !faultedSet.has(n.id) &&
      (!requireCoastal || n.tier === 'coastal-swro')
  );
  if (healthy.length === 0) return undefined;

  // Prefer coastal SWRO helpers, breaking ties by Euclidean SVG distance
  return healthy.sort((a, b) => {
    const aTierBias = a.tier === 'coastal-swro' ? 0 : 120;
    const bTierBias = b.tier === 'coastal-swro' ? 0 : 120;
    const distA =
      Math.hypot(a.mapX - target.mapX, a.mapY - target.mapY) + aTierBias;
    const distB =
      Math.hypot(b.mapX - target.mapX, b.mapY - target.mapY) + bTierBias;
    return distA - distB;
  })[0];
}

export function runDroughtSimulation(
  rawParams: SimulationParams
): SimulationResult {
  const deployedCount = clamp(Math.round(rawParams.deployedNodes), 3, 15);
  const droughtDays = clamp(Math.round(rawParams.droughtDays), 0, 180);
  const totalSimDays = Math.max(14, droughtDays);
  const ethiopiaPipelinePct = clamp(rawParams.ethiopiaPipelinePct, 0, 100);
  const surgeRedundancyPct = clamp(rawParams.surgeRedundancyPct, 0, 30);
  const tankSizeM3 = rawParams.tankSizeM3;
  const simultaneousOutages = clamp(
    Math.round(rawParams.simultaneousOutages),
    0,
    2
  ) as 0 | 1 | 2;

  const activeNodes = ALL_CATALOG_NODES.slice(0, deployedCount);
  const activeIds = new Set(activeNodes.map((n) => n.id));

  // Combine explicit faultedNodeIds with up to simultaneousOutages highest-priority active nodes
  const faultedSet = new Set<string>();
  for (const id of rawParams.faultedNodeIds) {
    if (activeIds.has(id)) {
      faultedSet.add(id);
    }
  }
  for (let i = 0; i < Math.min(simultaneousOutages, activeNodes.length); i++) {
    faultedSet.add(activeNodes[i].id);
  }

  // Pair needy faulted nodes with nearest healthy neighbors for mutual-aid surge
  const faultedHelperMap = new Map<string, DjiboutiNode>();
  const helperTargetsMap = new Map<string, string[]>();

  for (const node of activeNodes) {
    if (faultedSet.has(node.id)) {
      const helper = findNearestHealthyHelper(node, activeNodes, faultedSet);
      if (helper) {
        faultedHelperMap.set(node.id, helper);
        const existing = helperTargetsMap.get(helper.id) ?? [];
        existing.push(node.id);
        helperTargetsMap.set(helper.id, existing);
      }
    }
  }

  const totalNominalCapacityM3 = activeNodes.reduce(
    (sum, n) => sum + n.nominalCapacityM3,
    0
  );
  const totalSurgeCapacityM3 = activeNodes.reduce(
    (sum, n) =>
      sum + Math.round(n.nominalCapacityM3 * (1 + surgeRedundancyPct / 100)),
    0
  );
  const populationProtected = activeNodes.reduce(
    (sum, n) => sum + n.populationServed,
    0
  );

  // Initialize per-node tank volumes at 95% strategic reserve
  const tankVolumes: Record<string, number> = {};
  for (const node of activeNodes) {
    tankVolumes[node.id] = tankSizeM3 * 0.95;
  }

  const dailySeries: DailyPoint[] = [];
  let centralizedFailureDay: number | null = null;
  let distributedFailureDay: number | null = null;
  let globalMinReserveDays = Number.POSITIVE_INFINITY;

  // Track last day's state for nodeStates output
  const lastDayOutput: Record<string, number> = {};
  const lastDaySurging = new Set<string>();
  const lastDayReceivingFrom: Record<string, string | undefined> = {};
  const lastDaySupplyingTo: Record<string, string | undefined> = {};
  let lastDayTankerM3 = 0;

  for (let day = 1; day <= totalSimDays; day++) {
    const demandM3 = totalNominalCapacityM3;

    // 1. Centralized Baseline (inland wells exponential decay + Ethiopia pipeline - 44% NRW leakage)
    const wellDecayFactor = Math.exp(-day / 75);
    const centralWellsRaw = 1.52 * demandM3 * wellDecayFactor;
    const pipelineDroughtStress = 1 - 0.2 * (1 - Math.exp(-day / 110));
    const ethiopiaRaw =
      1.4 * demandM3 * (ethiopiaPipelinePct / 100) * pipelineDroughtStress;
    const centralizedSupplyM3 = Math.min(
      demandM3,
      (centralWellsRaw + ethiopiaRaw) * (1 - 0.44)
    );
    const centralizedDeficitM3 = Math.max(0, demandM3 - centralizedSupplyM3);

    if (
      centralizedFailureDay === null &&
      centralizedDeficitM3 > 0.2 * demandM3
    ) {
      centralizedFailureDay = day;
    }

    // 2. Distributed DSDN Simulation
    // First compute base production for every active node
    const nodeBaseProduction: Record<string, number> = {};
    const inlandYieldFactor = Math.max(
      0.65,
      1 - 0.35 * Math.pow(day / 180, 1.35)
    );
    const geothermalInlandMitigation = rawParams.geothermalPhase2 ? 0.08 : 0;

    for (const node of activeNodes) {
      if (faultedSet.has(node.id)) {
        nodeBaseProduction[node.id] = 0;
        continue;
      }

      if (node.tier === 'coastal-swro') {
        // Coastal SWRO has 0% drought degradation; geothermal adds baseload margin
        const availability = rawParams.geothermalPhase2 ? 1.03 : 0.99;
        nodeBaseProduction[node.id] = node.nominalCapacityM3 * availability;
      } else {
        const effectiveInlandFactor = Math.min(
          1,
          inlandYieldFactor + geothermalInlandMitigation
        );
        nodeBaseProduction[node.id] =
          node.nominalCapacityM3 * effectiveInlandFactor;
      }
    }

    // Determine which nodes need tanker assistance (faulted OR inland tank < 70%)
    const needyNodes = activeNodes.filter((n) => {
      if (faultedSet.has(n.id)) return true;
      const fillPct = (tankVolumes[n.id] / tankSizeM3) * 100;
      return n.tier === 'inland-bwro' && fillPct < 70;
    });

    const surgingNodeIds = new Set<string>();
    const incomingTankerM3: Record<string, number> = {};
    const dayReceivingFrom: Record<string, string | undefined> = {};
    const daySupplyingTo: Record<string, string | undefined> = {};

    for (const helperId of helperTargetsMap.keys()) {
      surgingNodeIds.add(helperId);
    }

    // Also activate coastal helpers for drought-stressed inland nodes
    for (const needy of needyNodes) {
      if (!faultedSet.has(needy.id)) {
        const helper = findNearestHealthyHelper(
          needy,
          activeNodes,
          faultedSet,
          true
        );
        if (helper) {
          surgingNodeIds.add(helper.id);
          dayReceivingFrom[needy.id] = helper.id;
          if (!daySupplyingTo[helper.id]) {
            daySupplyingTo[helper.id] = needy.id;
          }
        }
      } else {
        const helper = faultedHelperMap.get(needy.id);
        if (helper) {
          dayReceivingFrom[needy.id] = helper.id;
          if (!daySupplyingTo[helper.id]) {
            daySupplyingTo[helper.id] = needy.id;
          }
        }
      }
    }

    let dayTankerDispatchesM3 = 0;

    // Surging helpers produce at surge capacity and dispatch surplus via 20 m³ tankers
    for (const helperId of surgingNodeIds) {
      const helperNode = activeNodes.find((n) => n.id === helperId);
      if (!helperNode) continue;

      const baseProd = nodeBaseProduction[helperId] ?? helperNode.nominalCapacityM3;
      const surgeMultiplier = 1 + surgeRedundancyPct / 100;
      const geoBonus = rawParams.geothermalPhase2 ? 1.04 : 1.0;
      const surgeCap = helperNode.nominalCapacityM3 * surgeMultiplier * geoBonus;
      const surgeProd =
        helperNode.tier === 'coastal-swro'
          ? surgeCap
          : baseProd * surgeMultiplier * geoBonus;

      const surplus = Math.max(0, surgeProd - helperNode.nominalCapacityM3);
      // Quantize into 20 m³ food-grade tanker dispatch batches if surplus >= 10 m³
      const dispatchable = surplus >= 10 ? surplus : 0;

      // Distribute helper's surplus across its assigned needy targets
      const assignedTargetIds = helperTargetsMap.get(helperId) ?? [];
      const fallbackTarget = daySupplyingTo[helperId];
      const targets =
        assignedTargetIds.length > 0
          ? assignedTargetIds
          : fallbackTarget
          ? [fallbackTarget]
          : [];

      if (targets.length > 0 && dispatchable > 0) {
        const share = dispatchable / targets.length;
        for (const tId of targets) {
          incomingTankerM3[tId] = (incomingTankerM3[tId] ?? 0) + share;
          dayTankerDispatchesM3 += share;
        }
        // Keep helper's local net production capped at baseProd so surplus isn't double-counted
        nodeBaseProduction[helperId] = baseProd;
      } else {
        nodeBaseProduction[helperId] = surgeProd;
      }
    }

    // Update each node's tank and compute distributed water delivered to community
    let distributedSupplyM3 = 0;
    let fillSumPct = 0;
    let minFillPct = 100;

    for (const node of activeNodes) {
      const nodeDemand = node.nominalCapacityM3;
      const prod = nodeBaseProduction[node.id] ?? 0;
      const tankerIn = incomingTankerM3[node.id] ?? 0;
      const availableWater = prod + tankerIn + tankVolumes[node.id];

      const delivered = Math.min(nodeDemand, availableWater);
      distributedSupplyM3 += delivered;

      const nextTankVol = clamp(
        tankVolumes[node.id] + prod + tankerIn - delivered,
        0,
        tankSizeM3
      );
      tankVolumes[node.id] = nextTankVol;

      const fillPct = (nextTankVol / tankSizeM3) * 100;
      fillSumPct += fillPct;
      if (fillPct < minFillPct) minFillPct = fillPct;

      const reserveDays = nextTankVol / nodeDemand;
      if (reserveDays < globalMinReserveDays) {
        globalMinReserveDays = reserveDays;
      }

      if (day === totalSimDays) {
        lastDayOutput[node.id] = surgingNodeIds.has(node.id)
          ? round1(
              node.nominalCapacityM3 *
                (1 + surgeRedundancyPct / 100) *
                (rawParams.geothermalPhase2 ? 1.04 : 1.0)
            )
          : round1(prod);
        lastDayReceivingFrom[node.id] = dayReceivingFrom[node.id];
        lastDaySupplyingTo[node.id] = daySupplyingTo[node.id];
      }
    }

    if (day === totalSimDays) {
      lastDaySurging.clear();
      for (const sId of surgingNodeIds) lastDaySurging.add(sId);
      lastDayTankerM3 = dayTankerDispatchesM3;
    }

    const distributedDeficitM3 = Math.max(0, demandM3 - distributedSupplyM3);
    if (
      distributedFailureDay === null &&
      distributedDeficitM3 > 0.2 * demandM3
    ) {
      distributedFailureDay = day;
    }

    dailySeries.push({
      day,
      demandM3: Math.round(demandM3),
      centralizedSupplyM3: round1(centralizedSupplyM3),
      distributedSupplyM3: round1(distributedSupplyM3),
      centralizedDeficitM3: round1(centralizedDeficitM3),
      distributedDeficitM3: round1(distributedDeficitM3),
      avgTankFillPct: round1(fillSumPct / activeNodes.length),
      minTankFillPct: round1(minFillPct),
      tankerDispatchesM3: round1(dayTankerDispatchesM3),
    });
  }

  // Build nodeStates for all catalog nodes (10 base + any active expansion nodes)
  const nodeStates: Record<string, NodeSimState> = {};
  const catalogToExpose =
    deployedCount > 10 ? ALL_CATALOG_NODES.slice(0, deployedCount) : DJIBOUTI_NODES;

  for (const node of catalogToExpose) {
    const isDeployed = activeIds.has(node.id);
    if (!isDeployed) {
      nodeStates[node.id] = {
        nodeId: node.id,
        deployed: false,
        status: 'maintenance',
        activeOutputM3: 0,
        tankFillPct: 0,
        tankReserveDays: 0,
      };
      continue;
    }

    const isFaulted = faultedSet.has(node.id);
    const isSurging = lastDaySurging.has(node.id);
    const tankVol = tankVolumes[node.id] ?? 0;

    nodeStates[node.id] = {
      nodeId: node.id,
      deployed: true,
      status: isFaulted ? 'fault' : isSurging ? 'surge' : 'nominal',
      activeOutputM3: lastDayOutput[node.id] ?? 0,
      tankFillPct: round1((tankVol / tankSizeM3) * 100),
      tankReserveDays: round2(tankVol / node.nominalCapacityM3),
      receivingTankerFrom: lastDayReceivingFrom[node.id],
      supplyingTankerTo: lastDaySupplyingTo[node.id],
    };
  }

  // Financial & coverage metrics
  const tankCapexDeltaPerNode =
    tankSizeM3 === 500 ? -30000 : tankSizeM3 === 1500 ? 40000 : 0;
  const nodesCapexUsd = activeNodes.reduce(
    (sum, n) => sum + n.capexUsd + tankCapexDeltaPerNode,
    0
  );
  // Shared hub, mobile O&M trucks, tankers & EPC ($2.105M at 10 nodes -> $7.60M total)
  const sharedInfraUsd = 450000 + deployedCount * 165500;
  const geothermalTieInUsd = rawParams.geothermalPhase2 ? 1800000 : 0;
  const networkCapexMillionUsd = round2(
    (nodesCapexUsd + sharedInfraUsd + geothermalTieInUsd) / 1_000_000
  );

  // Weighted LCOW ($/m³)
  const tankLcowAdj = tankSizeM3 === 500 ? -0.03 : tankSizeM3 === 1500 ? 0.04 : 0;
  const weightedLcowSum = activeNodes.reduce((sum, n) => {
    const baseNodeLcow = rawParams.geothermalPhase2
      ? n.tier === 'coastal-swro'
        ? 1.48
        : 1.12
      : n.lcowUsd;
    return sum + n.nominalCapacityM3 * (baseNodeLcow + tankLcowAdj);
  }, 0);
  const effectiveLcowUsd = round2(weightedLcowSum / totalNominalCapacityM3);

  const annualProductionM3 = totalNominalCapacityM3 * 365;
  const annualOpexMillionUsd = round2(
    (annualProductionM3 * effectiveLcowUsd * 0.48) / 1_000_000
  );

  const ruralCoveragePct = clamp(
    round1(47 + deployedCount * 4.5 - faultedSet.size * 2.5),
    47,
    97.5
  );

  const finalDay = dailySeries[dailySeries.length - 1];
  const minReserveDays = round2(
    Math.min(
      ...activeNodes.map((n) => (tankVolumes[n.id] ?? 0) / n.nominalCapacityM3)
    )
  );

  // Resilience score (0..100)
  const avgDistributedSatisfaction =
    dailySeries.reduce(
      (sum, pt) => sum + pt.distributedSupplyM3 / pt.demandM3,
      0
    ) / dailySeries.length;
  const reserveFactor = clamp(minReserveDays / 4.5, 0, 1);
  const tankHealthFactor = clamp(finalDay.avgTankFillPct / 100, 0, 1);
  const rawScore =
    avgDistributedSatisfaction * 72 +
    tankHealthFactor * 16 +
    reserveFactor * 10 +
    (rawParams.geothermalPhase2 ? 2 : 0) -
    (distributedFailureDay ? 12 : 0);
  const droughtResilienceScore = Math.round(clamp(rawScore, 0, 100));

  const tankerTripsPerDay = round1(lastDayTankerM3 / 20);
  const co2AvoidedTonnesPerYear = Math.round(
    (annualProductionM3 * 0.85) / 1000 + (rawParams.geothermalPhase2 ? 320 : 0)
  );

  const failureComparison =
    centralizedFailureDay !== null
      ? `Centralized supply breaches 20% deficit on Day ${centralizedFailureDay}`
      : `Centralized supply remains strained at ${ethiopiaPipelinePct}% pipeline flow`;

  const distributedOutcome =
    distributedFailureDay === null
      ? `DSDN ${deployedCount}-node network sustains zero system failure across ${totalSimDays} days`
      : `DSDN ${deployedCount}-node network encounters partial deficit on Day ${distributedFailureDay} due to ${faultedSet.size} concurrent outage(s)`;

  const geoSuffix = rawParams.geothermalPhase2
    ? ` Asal geothermal tie-in lowers LCOW to $${effectiveLcowUsd.toFixed(2)}/m³.`
    : '';

  const summaryVerdict = `${failureComparison}; ${distributedOutcome} at $${networkCapexMillionUsd.toFixed(2)}M CAPEX (<1/10th Doraleh's $90M).${geoSuffix}`;

  return {
    dailySeries,
    nodeStates,
    totalDailyCapacityM3: totalNominalCapacityM3,
    totalSurgeCapacityM3,
    populationProtected,
    ruralCoveragePct,
    minReserveDays: Math.max(0, minReserveDays),
    droughtResilienceScore,
    centralizedFailureDay,
    distributedFailureDay,
    effectiveLcowUsd,
    networkCapexMillionUsd,
    annualOpexMillionUsd,
    tankerTripsPerDay,
    co2AvoidedTonnesPerYear,
    summaryVerdict,
  };
}
