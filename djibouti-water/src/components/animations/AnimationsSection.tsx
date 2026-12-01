import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import type { SimulationParams, SimulationResult } from '../../types/model';
import { NodeProcessAnimator } from './NodeProcessAnimator';
import { MutualAidAnimator } from './MutualAidAnimator';

export interface AnimationsSectionProps {
  params: SimulationParams;
  result: SimulationResult;
  onTriggerOutageDemo: () => void;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export function AnimationsSection({
  params,
  result,
  onTriggerOutageDemo,
}: AnimationsSectionProps) {
  const reducedMotion = usePrefersReducedMotion();

  return (
    <section className="dossier-section" aria-labelledby="live-nodes-heading">
      <div className="dossier-container">
        <header className="section-header">
          <div className="section-kicker">
            <Activity size={14} aria-hidden="true" />
            Section 03 · Live Thermodynamic &amp; Mutual-Aid Operations
          </div>
          <h2 id="live-nodes-heading" className="section-title">
            How Autonomous Nodes Run 24/7 &amp; Survive Faults Without Day-Zero
          </h2>
          <p className="section-subtitle">
            Scrub the 24-hour solar cycle to see how water storage replaces oversized batteries,
            and step through the 36-hour mutual-aid protocol that resolves equipment faults before
            ground tanks ever dip below 70%.
          </p>
        </header>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
          <NodeProcessAnimator
            params={params}
            result={result}
            reducedMotion={reducedMotion}
          />
          <MutualAidAnimator
            params={params}
            result={result}
            onTriggerOutageDemo={onTriggerOutageDemo}
            reducedMotion={reducedMotion}
          />
        </div>
      </div>
    </section>
  );
}
