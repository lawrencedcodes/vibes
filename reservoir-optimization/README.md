# Eastern Nile Nexus Optimizer

**Multi-objective Operations Research, hard-gate physical verification, and an interactive 20-year cascade simulator for the Water–Energy–Food Nexus in the Eastern Nile Basin.**

![Python](https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Mass Balance](https://img.shields.io/badge/Max_Mass_Error-2.84e--14_BCM-10B981)
![Constraint Violations](https://img.shields.io/badge/Constraint_Violations-0-10B981)

---

## Overview & Key Insight

Managing a transboundary river cascade means balancing three competing goals across borders over decades of climate uncertainty:

1. **Hydropower generation** (clean baseload electricity, TWh)
2. **Downstream agricultural water security** (meeting 55.5 BCM/yr irrigation demand, % deficit)
3. **Basin-wide evaporation conservation & drought resilience** (minimizing water lost to desert heat and avoiding dead-pool collapse)

When each dam follows **uncoordinated static operating rules (`Static Baseline`)**, the upstream dam releases on a fixed seasonal schedule and keeps the downstream desert reservoir filled high. During a severe 4-year **Mega-Drought**, High Aswan drains below its dead-pool intake sill (`31.6 BCM`), **tripping turbines offline for 16 months** and causing acute irrigation shortfalls.

By optimizing a **58-parameter closed-loop Radial Basis Function (RBF) control policy** across all three reservoirs simultaneously using two competing multi-objective solvers (**NSGA-II** + **MO-DE/SA**), the optimizer discovers a cooperative basin strategy: **shift carry-over water storage upstream into the steep, cooler highland canyon (`GERD-Class`)** instead of baking it in the wide Saharan basin (`High Aswan-Class`).

Under a 4-year Mega-Drought (`-42.77%` window inflow cut), the `Cooperative Balanced` policy strictly outperforms `Static Baseline` on every single metric:

- **+10.01 TWh** more hydropower (`474.64` vs `464.63 TWh`)
- **+20.59 BCM** less water lost to evaporation (up to **+61.05 BCM** saved under `Energy-First` in `normal` years)
- **0 dead-pool months** (eliminating all **16** dead-pool crisis months)
- **Lower irrigation deficit** (`2.413%` vs `2.446%`, or cut in half to `1.181%` with `Drought-Shield`)

> **Zero Faked UI Numbers:** Every water level, MW/GW gauge, evaporation shimmer rate, hydrograph, and Pareto coordinate in the web app is loaded directly at runtime from [`web/public/simulation_data.json`](web/public/simulation_data.json), which is exported only after [`opt/verify.py`](opt/verify.py) passes every physical conservation and boundary assertion.

---

## Verified Results

Independent audit across **21 exported policies × 3 climate regimes × 240 months × 3 reservoirs (45,360 state transitions)** via `opt/verify.py`:

- **Global Max Mass-Balance Residual:** `2.842e-14 BCM` (threshold `< 1e-6 BCM`)
- **Total Constraint Violations:** `0`
- **Combined 3D Pareto Frontier:** `255` non-dominated feasible policies (`112` from `pymoo` NSGA-II, `143` from MO-DE/SA; `20` representative + featured policies exported alongside `Static Baseline`)

| Policy | Scenario | Total TWh | Irrig Deficit (%) | Evap Saved vs Base (BCM) | Dead-Pool Mos | Max Mass Err (BCM) | Violations |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Static Baseline** | `normal` | 523.76 | 0.000% | +0.00 | 0 | 2.842e-14 | 0 |
| **Static Baseline** | `mega_drought` | 464.63 | 2.446% | +0.00 | **16** | 1.421e-14 | 0 |
| **Static Baseline** | `whiplash` | 512.72 | 0.000% | +0.00 | 0 | 2.842e-14 | 0 |
| **Cooperative Balanced** (`de_sa`) | `normal` | 531.85 | 0.000% | +33.34 | 0 | 1.421e-14 | 0 |
| **Cooperative Balanced** (`de_sa`) | `mega_drought` | **474.64** | **2.413%** | **+20.59** | **0** | 1.421e-14 | 0 |
| **Cooperative Balanced** (`de_sa`) | `whiplash` | 511.77 | 0.020% | +24.76 | 0 | 1.421e-14 | 0 |
| **Energy-First** (`de_sa`) | `normal` | **542.76** | 0.000% | **+61.05** | 0 | 1.421e-14 | 0 |
| **Energy-First** (`de_sa`) | `mega_drought` | 485.94 | 6.391% | +22.04 | 0 | 1.421e-14 | 0 |
| **Energy-First** (`de_sa`) | `whiplash` | 533.14 | 1.001% | +47.09 | 0 | 1.421e-14 | 0 |
| **Drought-Shield** (`nsga2`) | `normal` | 309.64 | 0.015% | +24.88 | 0 | 2.842e-14 | 0 |
| **Drought-Shield** (`nsga2`) | `mega_drought` | 349.99 | **1.181%** | +27.04 | **0** | 1.421e-14 | 0 |
| **Drought-Shield** (`nsga2`) | `whiplash` | 324.06 | 0.027% | +29.09 | 0 | 2.842e-14 | 0 |

---

## Architecture & Data Flow

```text
  sim/scenarios.py ──▶ data/inflows.json (3 stress regimes × 240 months)
         │
         ▼
  sim/basin_physics.py + opt/policy.py (240-mo mass balance & 58-param RBF policy)
         │
         ├──────────────────────────────┐
         ▼                              ▼
  opt/nsga2_solver.py            opt/de_sa_solver.py
  (18,000 evals, 52.7s)          (15,680 evals, 45.2s)
  250 feasible Pareto pts        150 feasible Pareto pts
         └──────────────┬───────────────┘
                        ▼
               opt/solve_swarm.py
        (255-pt merged 3D Pareto frontier)
                        │
                        ▼
                  opt/verify.py  ◀── HARD GATE (mass err < 1e-6 BCM, 0 violations)
                        │
                        ▼
          web/public/simulation_data.json (1.91 MB)
                        │
                        ▼
             web/ (React + Vite + Recharts)
```

---

## Physical Model & Optimization Formulation

### 1. Three-Reservoir Cascade (`sim/basin_physics.py`)

Discrete monthly time-step (`T = 240` months, `2025-01` through `2044-12`) enforcing strict mass conservation at each reservoir $i \in \{0, 1, 2\}$:

$$S_{i,t+1} = S_{i,t} + I_{i,t} + Q^{\text{up}}_{i,t} - O_{i,t} - R_{i,t} - E_i(S_{i,t}) - \text{Spill}_{i,t}$$

| Index & Class | Role | Capacity (BCM) | Dead Pool (BCM) | Initial Storage (BCM) | Max Power (MW) | Turbine Cap (m³/s) | Annual Evap Rate (mm/yr) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `0` — **GERD-Class** | Upstream Hydropower | 74.0 | 14.8 | 52.0 | 5,150 | 4,300 | 1,090 |
| `1` — **Roseires-Class** | Midstream Buffer + Sudan Off-take (`10.0 BCM/yr`) | 7.4 | 0.9 | 4.5 | 280 | 850 | 2,120 |
| `2` — **High Aswan-Class** | Downstream Irrigation Security (`55.5 BCM/yr`) | 162.0 | 31.6 | 115.0 | 2,100 | 3,600 | 2,760 |

- **Nonlinear Geometry:** Hydraulic head $H_i(S)$ and surface area $A_i(S)$ scale via power laws calibrated to canyon vs. desert basin morphology (`A_2(162) = 6,200 km²` vs `A_0(74) = 1,874 km²`).
- **Physical Dead-Pool Outlet Sill:** Releases below `dead_pool_bcm` are physically capped at emergency bottom-sluice flow (`min_release_bcm_mo`), and turbine generation $P = \eta \rho g Q H(S_{\text{mid}})$ drops to `0 MW` whenever storage breaches dead pool.

### 2. Climate Stress Regimes (`sim/scenarios.py`)

Generated deterministically (`seed = 20250101`) with AR(1) inter-annual persistence and seasonal log-normal monthly noise (~`83.28 BCM/yr` normal baseline):

- **`normal`**: Historical baseline variability (`CV = 11.61%`, range `68.82–107.94 BCM/yr`).
- **`mega_drought`**: Severe 4-year consecutive drought in **Years 6–9** (`months 60–107`), cutting window inflows by **`-42.77%`** (`47.11 BCM/yr`).
- **`whiplash`**: Extreme flood years in **Years 4–6** (`+37.56%`) immediately followed by severe drought in **Years 7–10** (`-39.16%`), plus a secondary flood (`+29.93%`) and dry dip (`-20.00%`).

### 3. Closed-Loop RBF Control & Competing Solvers (`opt/`)

- **Policy Parameterization (`opt/policy.py`):** Stationary closed-loop controller with `K = 4` Gaussian RBFs over 5 normalized inputs `[S0/74, S1/7.4, S2/162, sin(2πm/12), cos(2πm/12)]`, output weights/biases, and 3 proactive dead-pool buffer margins (`58` bounded parameters total).
- **Competing Solvers:**
  - `opt/nsga2_solver.py` (`pymoo` `NSGA2`, SBX + Polynomial Mutation, `pop=120`, `gen=150`, `seed=42`)
  - `opt/de_sa_solver.py` (MOEA/D-DE + SHADE Stage 1 + multi-objective Simulated Annealing local polish Stage 2, `seed=1337`)
- **Objectives (Minimized):** `[-mean_twh, mean_irrigation_deficit_pct, mean_evap_bcm]` subject to `dead_pool_months == 0` across all 3 scenarios, `normal` terminal storage $\ge 85\%$ of initial storage, and `normal` midstream deficit $\le 5\%$.

---

## Interactive Web Dashboard (`web/`)

Built with **React 19, Vite 6, TypeScript, Tailwind CSS v4, Recharts, and Lucide Icons** in a dark hydro-telemetry theme:

1. **Animated Multi-Reservoir Cascade (`CascadeView.tsx`)**: Live SVG cross-section of all 3 dams connected by animated river channels, water fill meters, red dashed dead-pool lines (`TURBINE TRIP` alerts), spinning turbine rotors scaled by MW, evaporation heat shimmer scaled by desert/canyon loss, downstream irrigation fulfillment bar, play/pause/speed (`1x–10x`), month scrubber with shaded drought/flood bands, and a synchronized 240-month hydrograph.
2. **Side-by-Side Policy Comparison (`ComparisonView.tsx`)**: Synchronized Recharts overlays comparing any policy against `Static Baseline` (storage trajectories proving the upstream shift, cumulative evaporation divergence, hydropower, and irrigation deficits) plus a full cross-scenario comparison matrix.
3. **Interactive Pareto Frontier Explorer (`ParetoExplorerView.tsx`)**: Clickable scatter plot (`Irrigation Deficit %` vs. `Hydropower TWh`, colored by `Evaporation Loss BCM`) showing solver provenance (`NSGA-II` vs. `MO-DE/SA`) and the dominated `Static Baseline`. Clicking any frontier point loads that verified policy straight into the live cascade simulator.
4. **Math & Architecture Explainer (`MathExplainerView.tsx`)**: Interactive breakdown of mass-balance equations, canyon-vs-desert evaporation intensity computed live from reservoir geometry, hydropower physics, RBF control, and live audit metrics from `metadata.solver_stats`.

---

## Quick Start

### 1. Run the Interactive Web Dashboard (Pre-Verified Data Included)

```bash
cd web
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

To type-check and create a production bundle:

```bash
cd web
npm run build
```

### 2. Set Up Python Environment & Re-Run the Hard-Gate Audit

```bash
uv venv .venv
uv pip install --python .venv/bin/python -r requirements.txt

# Independently verify all 21 policies across all 3 scenarios and regenerate web/public/simulation_data.json
.venv/bin/python opt/verify.py
```

*(Or with standard `venv`: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`.)*

### 3. Re-Run the Full End-to-End Generation & Optimization Pipeline

```bash
# 1. Regenerate 240-month climate inflow scenarios (data/inflows.json)
.venv/bin/python sim/scenarios.py

# 2. Run NSGA-II and MO-DE/SA solvers in parallel and merge the Pareto frontier
.venv/bin/python opt/solve_swarm.py --run-solvers

# 3. Run the deterministic physics audit and export web/public/simulation_data.json
.venv/bin/python opt/verify.py
```

---

## Repository Layout

```text
reservoir-optimization/
├── requirements.txt                # numpy, scipy, pymoo
├── data/
│   ├── inflows.json                # Deterministic 240-month inflows (normal, mega_drought, whiplash)
│   ├── pareto_nsga2.json           # NSGA-II feasible non-dominated archive (250 solutions)
│   ├── pareto_de.json              # MO-DE/SA feasible non-dominated archive (150 solutions)
│   └── pareto_policies.json        # Merged 255-pt frontier & 20 selected policies + baseline
├── sim/
│   ├── basin_physics.py            # 3-reservoir discrete physics engine & StaticBaselinePolicy
│   └── scenarios.py                # 3-regime Nile monsoon & drought/whiplash inflow generator
├── opt/
│   ├── policy.py                   # 58-parameter closed-loop RBF policy & fast multi-scenario evaluator
│   ├── nsga2_solver.py             # pymoo NSGA-II solver
│   ├── de_sa_solver.py             # MOEA/D-DE + SHADE + MOSA solver
│   ├── solve_swarm.py              # Parallel solver runner, Pareto merger & policy selector
│   └── verify.py                   # Independent physical verifier & JSON exporter (hard gate)
└── web/
    ├── package.json                # React 19, Vite 6, Tailwind v4, Recharts, Lucide
    ├── public/
    │   └── simulation_data.json    # Verified telemetry powering the web UI (1.91 MB)
    └── src/
        ├── App.tsx
        ├── types.ts
        ├── utils/format.ts
        └── components/
            ├── HeaderControls.tsx
            ├── CascadeView.tsx
            ├── ComparisonView.tsx
            ├── ParetoExplorerView.tsx
            └── MathExplainerView.tsx
```
