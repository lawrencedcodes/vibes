import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type { DashboardView, ScenarioKey, SimulationData } from './types';
import { HeaderControls } from './components/HeaderControls';
import { CascadeView } from './components/CascadeView';
import { ComparisonView } from './components/ComparisonView';
import { ParetoExplorerView } from './components/ParetoExplorerView';
import { MathExplainerView } from './components/MathExplainerView';

export default function App() {
  const [data, setData] = useState<SimulationData | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Default to Mega-Drought + Cooperative Balanced so the dramatic difference vs Baseline is immediately clear
  const [scenarioKey, setScenarioKey] = useState<ScenarioKey>('mega_drought');
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>(
    'cooperative_balanced'
  );
  const [activeView, setActiveView] = useState<DashboardView>('cascade');

  // Cascade timeline playback state (default paused at start of drought window or month 0? Let's start at month 60 in mega_drought or month 0 — starting at month 0 with play=false respects WCAG 2.2.2 default-to-static while letting users click Play or Jump: Drought!)
  const [monthIndex, setMonthIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(2);

  useEffect(() => {
    let cancelled = false;
    fetch('/simulation_data.json')
      .then((res) => {
        if (!res.ok) {
          throw new Error(
            `Failed to load /simulation_data.json (HTTP ${res.status})`
          );
        }
        return res.json() as Promise<SimulationData>;
      })
      .then((json) => {
        if (cancelled) return;
        setData(json);
        const preferred =
          json.policies.find(
            (p) => p.featured_key === 'cooperative_balanced'
          ) ?? json.policies[0];
        if (preferred) {
          setSelectedPolicyId(preferred.id);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load simulation data'
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || !data) return;
    const horizon = data.metadata.horizon_months;
    const intervalMs = Math.max(45, Math.round(520 / speed));
    const timer = window.setInterval(() => {
      setMonthIndex((prev) => (prev + 1) % horizon);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, data]);

  const baselinePolicy = useMemo(() => {
    if (!data) return null;
    return (
      data.policies.find((p) => p.featured_key === 'baseline') ??
      data.policies[0]
    );
  }, [data]);

  const selectedPolicy = useMemo(() => {
    if (!data) return null;
    return (
      data.policies.find((p) => p.id === selectedPolicyId) ??
      baselinePolicy ??
      data.policies[0]
    );
  }, [data, selectedPolicyId, baselinePolicy]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080d16] p-6">
        <div className="max-w-md rounded-xl border border-rose-500/40 bg-rose-950/25 p-6 text-center">
          <AlertTriangle
            className="mx-auto h-8 w-8 text-rose-400"
            aria-hidden="true"
          />
          <h1 className="mt-3 text-base font-semibold text-rose-100">
            Telemetry Load Failure
          </h1>
          <p className="mt-1.5 font-mono text-xs text-rose-200/80">{error}</p>
        </div>
      </div>
    );
  }

  if (!data || !selectedPolicy || !baselinePolicy) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080d16] p-6">
        <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#0f172a] px-5 py-4 text-sm text-slate-200">
          <Loader2
            className="h-5 w-5 animate-spin text-cyan-400"
            aria-hidden="true"
          />
          <span>Loading verified Eastern Nile simulation telemetry…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080d16] pb-12 text-slate-100">
      <HeaderControls
        metadata={data.metadata}
        scenarioKey={scenarioKey}
        onScenarioChange={(s) => {
          setScenarioKey(s);
        }}
        policies={data.policies}
        selectedPolicy={selectedPolicy}
        baselinePolicy={baselinePolicy}
        onPolicyChange={(id) => setSelectedPolicyId(id)}
        activeView={activeView}
        onViewChange={(v) => {
          setActiveView(v);
          if (v !== 'cascade') {
            setIsPlaying(false);
          }
        }}
      />

      <main className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6">
        <div
          role="tabpanel"
          id="panel-cascade"
          aria-labelledby="tab-cascade"
          hidden={activeView !== 'cascade'}
        >
          {activeView === 'cascade' && (
            <CascadeView
              metadata={data.metadata}
              scenarioKey={scenarioKey}
              inflows={data.scenarios_inflows[scenarioKey]}
              selectedPolicy={selectedPolicy}
              monthIndex={monthIndex}
              onMonthChange={setMonthIndex}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              speed={speed}
              onSpeedChange={setSpeed}
            />
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-compare"
          aria-labelledby="tab-compare"
          hidden={activeView !== 'compare'}
        >
          {activeView === 'compare' && (
            <ComparisonView
              metadata={data.metadata}
              scenarioKey={scenarioKey}
              policies={data.policies}
              selectedPolicy={selectedPolicy}
              baselinePolicy={baselinePolicy}
              onSelectPolicy={(id) => setSelectedPolicyId(id)}
            />
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-pareto"
          aria-labelledby="tab-pareto"
          hidden={activeView !== 'pareto'}
        >
          {activeView === 'pareto' && (
            <ParetoExplorerView
              metadata={data.metadata}
              scenarioKey={scenarioKey}
              policies={data.policies}
              selectedPolicy={selectedPolicy}
              baselinePolicy={baselinePolicy}
              onSelectPolicy={(id) => setSelectedPolicyId(id)}
              onJumpToCascade={() => {
                setActiveView('cascade');
                setIsPlaying(true);
              }}
            />
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-math"
          aria-labelledby="tab-math"
          hidden={activeView !== 'math'}
        >
          {activeView === 'math' && (
            <MathExplainerView
              metadata={data.metadata}
              policies={data.policies}
            />
          )}
        </div>
      </main>
    </div>
  );
}
