# Djibouti Distributed Solar Desalination Node Network (DSDN)

A National Government presentation-grade engineering dossier and interactive drought resilience simulator for the **Republic of Djibouti** (`MAEPE-RH / ONEAD`), modeling a distributed network of solar-powered desalination nodes connected by mobile operations and maintenance (`O&M`) logistics rather than fragile long-distance pipelines or mega-tanks.

---

## Executive Overview

With renewable freshwater availability of only **185 m³/capita/year**—far below the **500 m³** UN absolute water scarcity floor—Djibouti's centralized water infrastructure faces three structural bottlenecks:

1. **Cross-Border Pipeline Energy Bottleneck**: The 220 km Ethiopia pipeline (`$339M`) has operated at **4–21% capacity** (16% baseline) due to transmission energy instability.
2. **Urban Network Leakage**: **44% non-revenue water (NRW)** loss across legacy municipal distribution.
3. **Rural–Urban Access Gap**: **47%** basic rural drinking water coverage vs. **83%** urban coverage.

Rather than building a `$5.6M–$17.5M` stadium-sized holding reservoir or capital-intensive inter-city water pipelines, the **DSDN architecture** deploys **50–240 m³/day regional desalination nodes** buffered by **500–1,500 m³ (1,000 m³ nominal) reflective ground tanks** and backed by a **<30 km mutual-aid tanker & mobile maintenance network** at **~$7.60M total 10-node CAPEX** (<1/10th of Doraleh's `$90M` and ~1/45th of the Ethiopia pipeline).

---

## Engineering Architecture & Design Upgrades

| Subsystem | Hardened Ministerial Specification |
| --- | --- |
| **Tier-1 Coastal SWRO Nodes** | `200 m³/d` nominal (`240 m³/d` surge via `2 × 120 m³/d` N+1 containerized trains); **Isobaric Energy Recovery Device (ERD)** reducing SEC to `3.0 kWh/m³`; **155 kWp bifacial PV + 300 kWh high-temp LFP BESS** (accounting for 45°C summer derating & cloud-transient buffering) |
| **Tier-2 Inland BWRO & Relay Nodes** | `160 m³/d` nominal (`192 m³/d` surge) treating `2,000–5,500 ppm` brackish groundwater at `1.2 kWh/m³`; **55 kWp PV + 100 kWh LFP BESS**; coastal tanker reception manifold for severe drought backup |
| **Intake, Potabilization & Brine Ecology** | Subsurface **beachwell intakes** (`SDI < 3`, extending membrane life); **calcite/dolomite remineralization + UV + 0.3 mg/L Cl₂**; coastal **multi-port Venturi brine diffusers** (`<1.5 psu` delta at 50 m); inland **lined solar evaporation & halophyte forage ponds** |
| **Tier-3 Sovereign Mobile O&M Spine** | Central spare-parts hub in Djibouti City (`<48h` SLA), 2 mobile workshop trucks, 1–2 trained local caretakers per node, IoT telemetry, and `<30 km` `20 m³` food-grade mutual-aid tanker corridors |
| **Phase II Asal Geothermal Hybrid** | Optional tie-in to Asal Rift geothermal (`359–363°C` boreholes), delivering 24/7 baseload stability and lowering coastal LCOW from **`$2.08/m³`** to **`$1.48/m³`** (vs. `$4.00–$12.00/m³` informal rural tankers) |
| **Financial & Institutional Anchor** | Anchored in **ONEAD / MAEPE-RH / World Bank DJIRESA (`$35M`)**; **D-Money smart prepaid kiosks** (`$0.90–$1.40/m³`) fund a ring-fenced O&M and membrane replacement escrow |

---

## Interactive Web Application Features

- **Executive Briefing & Hardening Audit**: Hydrological scarcity evidence, centralized infrastructure failure diagnostics, and side-by-side audit comparing initial rough sizing to hardened thermodynamic specifications.
- **Interactive CAD Drafting Blueprints & Strategic Network Map**:
  - 3 architectural CAD sheets (**Tier-1 Coastal SWRO 5,000 m² Site Plan**, **Hydraulic & Energy Elevation Cross-Section**, and **Tier-2 Inland BWRO Relay Site Plan**) with clickable engineering callout pins (`1–8`).
  - Interactive **Republic of Djibouti 10-Node Strategic Map** plotting the failing 220 km Ethiopia pipeline against coastal/inland nodes, `<30 km` mutual-aid arcs, Lake Assal geothermal rift, live tank reserves, and click-to-toggle **Simulate Node Outage / Restore Node** controls.
- **Live Animated Node Cutaways & Mutual-Aid Recovery**:
  - **24-Hour Solar Cycle & Hydraulic Cutaway Animator** across Coastal SWRO, Inland BWRO, and Phase II Asal Geothermal modes (with play/pause, `1×/2×` speed, hour scrubber, and `prefers-reduced-motion` support).
  - **4-Stage Mobile O&M & Mutual-Aid Animator** demonstrating telemetry fault isolation, neighbor `120%` surge + `<30 km` tanker dispatch, mobile truck intercept, and `<48h` cartridge swap.
- **Interactive Drought Stress-Test Simulator**:
  - Real-time daily mass-balance engine with scenario presets and interactive controls for **Drought Duration (`0–180 days`)**, **Ethiopia Pipeline Capacity (`0–100%`)**, **Deployed Nodes (`3–15`)**, **Surge Redundancy (`0–30%`)**, **Ground Tank Size (`500 / 1,000 / 1,500 m³`)**, **Simultaneous Node Outages (`0 / 1 / 2`)**, and **Phase II Asal Geothermal Hybrid**.
  - Reactive SVG supply-vs-demand hydrograph, centralized failure-day marker, resilience score (`0–100`), effective LCOW, and CAPEX comparison.
- **Sovereign Economics, 60-Month Roadmap & Governance**: Itemized single-node and 10-node CAPEX tables, 3-phase national rollout timeline, and institutional risk mitigation matrix.

---

## Project Structure

```text
djibouti-water/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── App.tsx
    ├── main.tsx
    ├── types/model.ts                     # Shared simulation & node TypeScript contracts
    ├── data/djiboutiData.ts               # Hydrological benchmarks, 10 nodes, CAPEX, roadmap, risks
    ├── engine/
    │   ├── simulation.ts                  # Daily mass-balance drought & outage engine
    │   └── simulation.test.ts             # Vitest unit test suite
    ├── styles/                            # Design tokens, layout, blueprint grid, responsive tables
    └── components/
        ├── HeaderNav.tsx
        ├── HeroExecutive.tsx
        ├── blueprints/                    # CAD blueprints & Djibouti interactive SVG map
        ├── animations/                    # 24h process cutaways & 4-stage mutual-aid animator
        ├── simulator/                     # Interactive drought simulator & hydrograph chart
        └── dossier/                       # Executive evidence, economics/roadmap, governance/risks
```

---

## Prerequisites & How to Run

### Prerequisites
- **Node.js** `18+` (tested on Node `v24.11.1`)
- **npm** `9+` (tested on npm `11.6.2`)

### Install Dependencies
```bash
cd djibouti-water
npm install
```

### Run Development Server
```bash
npm run dev
```
Open the local `http://localhost:5173` URL printed by Vite in your browser.

### Run Unit Tests
```bash
npm test
```

### Type-Check & Build Production Bundle
```bash
npm run build
```

### Preview Production Build Locally
```bash
npm run preview
```
