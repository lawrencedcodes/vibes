import { describe, expect, it } from 'vitest';
import {
  CAPEX_BREAKDOWN_COASTAL,
  CAPEX_BREAKDOWN_NETWORK,
  DEFAULT_SIM_PARAMS,
  DJIBOUTI_NODES,
  SCENARIO_PRESETS,
} from '../data/djiboutiData';
import { runDroughtSimulation } from './simulation';

describe('Djibouti DSDN data integrity', () => {
  it('defines 10 prioritized regional nodes with valid mutual-aid neighbors', () => {
    expect(DJIBOUTI_NODES).toHaveLength(10);
    const ids = new Set(DJIBOUTI_NODES.map((n) => n.id));
    for (const node of DJIBOUTI_NODES) {
      expect(ids.has(node.nearestNeighborId)).toBe(true);
      expect(node.nearestNeighborId).not.toBe(node.id);
      expect(node.distanceToNeighborKm).toBeGreaterThan(0);
      expect(node.distanceToNeighborKm).toBeLessThanOrEqual(30);
    }
  });

  it('aligns single coastal CAPEX ($635k) and 10-node network CAPEX (~$7.6M)', () => {
    const coastalSum = CAPEX_BREAKDOWN_COASTAL.reduce(
      (sum, item) => sum + item.costUsd,
      0
    );
    expect(coastalSum).toBe(635000);

    const networkSum = CAPEX_BREAKDOWN_NETWORK.reduce(
      (sum, item) => sum + item.totalUsd,
      0
    );
    expect(networkSum).toBe(7600000);
  });

  it('runs all 4 ministerial scenario presets cleanly', () => {
    expect(SCENARIO_PRESETS).toHaveLength(4);
    for (const preset of SCENARIO_PRESETS) {
      const result = runDroughtSimulation(preset.params);
      expect(result.dailySeries.length).toBe(
        Math.max(14, preset.params.droughtDays)
      );
      expect(result.droughtResilienceScore).toBeGreaterThan(0);
    }
  });
});

describe('runDroughtSimulation', () => {
  it('shows growing centralized deficit from 14d to 120d drought while distributed network stays resilient', () => {
    const shortDry = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 14,
    });
    const megaDrought = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 120,
    });

    const day14CentralDeficit =
      shortDry.dailySeries[shortDry.dailySeries.length - 1].centralizedDeficitM3;
    const day120CentralDeficit =
      megaDrought.dailySeries[megaDrought.dailySeries.length - 1]
        .centralizedDeficitM3;

    expect(day120CentralDeficit).toBeGreaterThan(day14CentralDeficit);
    expect(megaDrought.centralizedFailureDay).not.toBeNull();
    expect(megaDrought.distributedFailureDay).toBeNull();
    expect(megaDrought.droughtResilienceScore).toBeGreaterThanOrEqual(80);
  });

  it('reduces effectiveLcowUsd and keeps tanks fuller when geothermalPhase2 is enabled', () => {
    const solarOnly = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 120,
      geothermalPhase2: false,
    });
    const geothermalHybrid = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 120,
      geothermalPhase2: true,
    });

    expect(geothermalHybrid.effectiveLcowUsd).toBeLessThan(
      solarOnly.effectiveLcowUsd
    );
    expect(geothermalHybrid.effectiveLcowUsd).toBeLessThanOrEqual(1.48);

    const solarFinalTank =
      solarOnly.dailySeries[solarOnly.dailySeries.length - 1].avgTankFillPct;
    const geoFinalTank =
      geothermalHybrid.dailySeries[geothermalHybrid.dailySeries.length - 1]
        .avgTankFillPct;
    expect(geoFinalTank).toBeGreaterThanOrEqual(solarFinalTank);
  });

  it('marks faulted node as fault, triggers neighbor surge, and dispatches tankers (> 0)', () => {
    const withOutageCount = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      simultaneousOutages: 1,
    });

    expect(withOutageCount.nodeStates['sagallou'].status).toBe('fault');
    expect(withOutageCount.nodeStates['sagallou'].activeOutputM3).toBe(0);
    expect(withOutageCount.nodeStates['tadjourah'].status).toBe('surge');
    expect(
      withOutageCount.nodeStates['tadjourah'].activeOutputM3
    ).toBeGreaterThan(200);
    expect(withOutageCount.tankerTripsPerDay).toBeGreaterThan(0);

    const withExplicitFault = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      simultaneousOutages: 0,
      faultedNodeIds: ['obock'],
    });
    expect(withExplicitFault.nodeStates['obock'].status).toBe('fault');
    expect(withExplicitFault.nodeStates['khor-angar'].status).toBe('surge');
    expect(withExplicitFault.tankerTripsPerDay).toBeGreaterThan(0);
  });

  it('scales populationProtected, ruralCoveragePct, and networkCapexMillionUsd across 3 -> 10 -> 15 deployedNodes', () => {
    const pilot3 = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      deployedNodes: 3,
    });
    const national10 = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      deployedNodes: 10,
    });
    const expanded15 = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      deployedNodes: 15,
    });

    expect(national10.populationProtected).toBeGreaterThan(
      pilot3.populationProtected
    );
    expect(expanded15.populationProtected).toBeGreaterThan(
      national10.populationProtected
    );

    expect(national10.networkCapexMillionUsd).toBeGreaterThan(
      pilot3.networkCapexMillionUsd
    );
    expect(expanded15.networkCapexMillionUsd).toBeGreaterThan(
      national10.networkCapexMillionUsd
    );
    expect(national10.networkCapexMillionUsd).toBeCloseTo(7.6, 1);

    expect(national10.ruralCoveragePct).toBeGreaterThan(
      pilot3.ruralCoveragePct
    );
    expect(expanded15.ruralCoveragePct).toBeGreaterThanOrEqual(95);
    expect(Object.keys(expanded15.nodeStates)).toHaveLength(15);
  });

  it('responds to Ethiopia pipeline percentage and tank storage sizing', () => {
    const pipelineFailure = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 60,
      ethiopiaPipelinePct: 4,
    });
    const pipelineRecovered = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      droughtDays: 60,
      ethiopiaPipelinePct: 60,
    });

    expect(pipelineFailure.centralizedFailureDay).not.toBeNull();
    if (
      pipelineFailure.centralizedFailureDay !== null &&
      pipelineRecovered.centralizedFailureDay !== null
    ) {
      expect(pipelineFailure.centralizedFailureDay).toBeLessThan(
        pipelineRecovered.centralizedFailureDay
      );
    }

    const smallTank = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      tankSizeM3: 500,
    });
    const largeTank = runDroughtSimulation({
      ...DEFAULT_SIM_PARAMS,
      tankSizeM3: 1500,
    });
    expect(largeTank.minReserveDays).toBeGreaterThan(smallTank.minReserveDays);
  });
});
