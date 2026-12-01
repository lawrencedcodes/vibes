import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_SIM_PARAMS } from './data/djiboutiData';
import { runDroughtSimulation } from './engine/simulation';
import type { SimulationParams } from './types/model';
import { HeaderNav } from './components/HeaderNav';
import { HeroExecutive } from './components/HeroExecutive';
import { ExecutiveEvidence } from './components/dossier/ExecutiveEvidence';
import { BlueprintSection } from './components/blueprints/BlueprintSection';
import { AnimationsSection } from './components/animations/AnimationsSection';
import { DroughtSimulator } from './components/simulator/DroughtSimulator';
import { EconomicsRoadmap } from './components/dossier/EconomicsRoadmap';
import { GovernanceRisks } from './components/dossier/GovernanceRisks';

export function App() {
  const [params, setParams] = useState<SimulationParams>(DEFAULT_SIM_PARAMS);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('sagallou');

  const result = useMemo(() => runDroughtSimulation(params), [params]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof CSS === 'undefined') return;
    if (CSS.supports('animation-timeline', 'scroll()')) return;

    const updateScrollProgress = () => {
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - doc.clientHeight;
      const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
      doc.style.setProperty('--scroll-progress', ratio.toFixed(4));
    };

    updateScrollProgress();
    window.addEventListener('scroll', updateScrollProgress, { passive: true });
    window.addEventListener('resize', updateScrollProgress, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateScrollProgress);
      window.removeEventListener('resize', updateScrollProgress);
    };
  }, []);

  const handleToggleNodeFault = (nodeId: string) => {
    setParams((prev) => {
      const exists = prev.faultedNodeIds.includes(nodeId);
      return {
        ...prev,
        faultedNodeIds: exists
          ? prev.faultedNodeIds.filter((id) => id !== nodeId)
          : [...prev.faultedNodeIds, nodeId],
      };
    });
  };

  const handleTriggerOutageDemo = () => {
    setParams((prev) => {
      const hasSagallou = prev.faultedNodeIds.includes('sagallou');
      return {
        ...prev,
        faultedNodeIds: hasSagallou
          ? prev.faultedNodeIds.filter((id) => id !== 'sagallou')
          : [...prev.faultedNodeIds, 'sagallou'],
      };
    });
    setSelectedNodeId('sagallou');
  };

  const handleReset = () => {
    setParams(DEFAULT_SIM_PARAMS);
    setSelectedNodeId('sagallou');
  };

  return (
    <>
      <div id="progress" aria-hidden="true" />
      <a href="#main-content" className="skip-link">
        Skip to ministerial dossier content
      </a>

      <HeaderNav />

      <main id="main-content">
        <HeroExecutive params={params} result={result} />

        <div id="briefing" style={{ scrollMarginTop: '76px' }}>
          <ExecutiveEvidence />
        </div>

        <div id="blueprints" style={{ scrollMarginTop: '76px' }}>
          <BlueprintSection
            params={params}
            result={result}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            onToggleNodeFault={handleToggleNodeFault}
          />
        </div>

        <div id="animations" style={{ scrollMarginTop: '76px' }}>
          <AnimationsSection
            params={params}
            result={result}
            onTriggerOutageDemo={handleTriggerOutageDemo}
          />
        </div>

        <div id="simulator" style={{ scrollMarginTop: '76px' }}>
          <DroughtSimulator
            params={params}
            result={result}
            onChangeParams={setParams}
            onReset={handleReset}
          />
        </div>

        <div id="economics" style={{ scrollMarginTop: '76px' }}>
          <EconomicsRoadmap params={params} result={result} />
        </div>

        <div id="governance" style={{ scrollMarginTop: '76px' }}>
          <GovernanceRisks />
        </div>
      </main>

      <footer className="site-footer">
        <div className="dossier-container site-footer__inner">
          <div>
            <div className="site-footer__title">
              Republic of Djibouti — Sovereign Distributed Water Resilience Dossier
            </div>
            <div>
              Prepared for MAEPE-RH, ONEAD, &amp; Sovereign Climate Finance Partners · Technical Revision 2.4
            </div>
          </div>
          <div className="mono">
            10-Node Network · $7.6M CAPEX · 155 kWp PV + 300 kWh LFP + Isobaric ERD
          </div>
        </div>
      </footer>
    </>
  );
}

export default App;
