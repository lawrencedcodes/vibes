import { useMemo, useState } from 'react';
import {
  Compass,
  Cpu,
  Droplets,
  Layers,
  Maximize2,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import type { SimulationParams } from '../../types/model';

type BlueprintTabId = 'site-plan' | 'cross-section' | 'inland-bwro';

interface CalloutSpec {
  num: number;
  title: string;
  subsystem: string;
  dimensions: string;
  materials: string;
  telemetry: string;
  rationale: string;
  x: number;
  y: number;
}

interface NodeBlueprintCADProps {
  params: SimulationParams;
}

function getCallouts(tab: BlueprintTabId, params: SimulationParams): CalloutSpec[] {
  const tankDaysTier1 = (params.tankSizeM3 / 200).toFixed(1);
  const tankDaysTier2 = (params.tankSizeM3 / 160).toFixed(1);
  const tankDiam =
    params.tankSizeM3 === 500
      ? 'Ø 11.8 m × 4.8 m H'
      : params.tankSizeM3 === 1500
        ? 'Ø 19.6 m × 5.2 m H'
        : 'Ø 16.2 m × 5.0 m H';

  if (tab === 'site-plan') {
    return [
      {
        num: 1,
        title: '155 kWp Bifacial PV Canopy Array',
        subsystem: 'Primary Solar Generation',
        dimensions: '38.0 m × 22.0 m (4 N-S rows, 1.8 m clearance)',
        materials: 'N-Type bifacial glass-glass PV on anodized Al 6005-T5',
        telemetry: '155 kWp peak · 780 kWh/d solar yield · 6°C canopy shade',
        rationale:
          'Upgraded from 30 kWc draft to handle 3.0 kWh/m³ SWRO + 45°C desert thermal derating; elevated N-S rows preserve convective cooling.',
        x: 285,
        y: 132,
      },
      {
        num: 2,
        title: '2 × 120 m³/d Containerized SWRO Skids + Isobaric ERD',
        subsystem: 'N+1 Desalination Core',
        dimensions: '2 × 12.2 m × 2.44 m × 2.90 m (40ft ISO HC)',
        materials: 'Marine 316L/Duplex 2205 piping, FRP 1,200 psi vessels, PX ERD',
        telemetry: '200 m³/d nominal · 240 m³/d surge · 3.0 kWh/m³ SEC',
        rationale:
          'Dual independent trains allow one skid to run at 120 m³/d during membrane CIP or swap, while Isobaric ERD recovers 96% brine pressure.',
        x: 345,
        y: 265,
      },
      {
        num: 3,
        title: '300 kWh High-Temp LFP BESS Shelter',
        subsystem: 'Electrical Buffering & Flush',
        dimensions: '8.0 m × 4.0 m insulated desert enclosure',
        materials: 'LiFePO₄ prismatic cells rated 50°C, IP65 double-skin steel',
        telemetry: '300 kWh usable · 4.5 hr cloud ride-through · 6,000 cycles',
        rationale:
          'Eliminates diesel backup; buffers midday cloud transients, powers night UV/chlorination, and executes automated freshwater membrane flush.',
        x: 505,
        y: 258,
      },
      {
        num: 4,
        title: 'Subsurface Beachwell Intake Manifold',
        subsystem: 'Raw Seawater Abstraction',
        dimensions: 'Twin radial collector shafts @ -12.0 m depth',
        materials: 'Duplex 2507 wedge-wire screens, HDPE PN16 header',
        telemetry: '450 m³/d feed · 40,000 ppm TDS · SDI < 3 natural filter',
        rationale:
          'Coastal sand strata filter out algae, jellyfish, and turbidity before reaching the plant, slashing coagulant chemicals and membrane fouling.',
        x: 112,
        y: 245,
      },
      {
        num: 5,
        title: `${params.tankSizeM3.toLocaleString()} m³ Reflective Ground Storage Tank`,
        subsystem: 'Hydraulic Energy & Drought Bank',
        dimensions: `${tankDiam} reinforced pad`,
        materials: 'Glass-fused-to-steel / epoxy concrete with UV white shield',
        telemetry: `${params.tankSizeM3.toLocaleString()} m³ cap · ${tankDaysTier1} days autonomous reserve`,
        rationale:
          '"Water Storage as Energy Storage": solar daytime overproduction fills the reservoir, serving 24/7 community demand without oversized batteries.',
        x: 660,
        y: 165,
      },
      {
        num: 6,
        title: 'Multi-Port Venturi Brine Outfall Line',
        subsystem: 'Marine Environmental Compliance',
        dimensions: '350 m offshore HDPE DN200 → -18.0 m diffuser',
        materials: 'Weighted HDPE PN16, 6 upward-angled Venturi nozzles',
        telemetry: '250 m³/d reject · <1.5 psu salinity delta @ 15 m mixing zone',
        rationale:
          'High-velocity seabed jet diffusion prevents dense brine pooling on Gulf of Tadjourah seagrass and coral reefs.',
        x: 108,
        y: 382,
      },
      {
        num: 7,
        title: 'Tanker Loading Bay (<30 km Mutual Aid)',
        subsystem: 'Inter-Node Resilience Corridor',
        dimensions: '14.0 m × 8.0 m reinforced apron',
        materials: 'SS316 4-inch camlock fill arm, mag-flow meter, check valve',
        telemetry: '20 m³ tanker fill in 18 min · <30 km neighbor shuttle',
        rationale:
          'Enables healthy coastal nodes in surge mode (240 m³/d) to dispatch food-grade water tankers to any faulted neighbor within 2 hours.',
        x: 635,
        y: 355,
      },
      {
        num: 8,
        title: 'Smart Prepaid Community Water Kiosk',
        subsystem: 'Distribution & Ring-Fenced Escrow',
        dimensions: '6.0 m × 4.0 m shaded public station',
        materials: '4 × NFC / D-Money smart valves, solar awning, telemetry',
        telemetry: '$0.90–$1.40/m³ tariff · 0.3 mg/L Cl₂ · 100% escrow O&M',
        rationale:
          'Replaces $4–12/m³ private tankers while routing digital revenue directly into a ring-fenced membrane & caretaker escrow account.',
        x: 778,
        y: 265,
      },
    ];
  }

  if (tab === 'cross-section') {
    return [
      {
        num: 1,
        title: 'Red Sea / Gulf Subsurface Beachwell (-12 m)',
        subsystem: 'Natural Sand Filtration Intake',
        dimensions: '12.0 m vertical cased well below MLLW',
        materials: 'Super-duplex screen + graded silica gravel pack',
        telemetry: 'SDI < 3 · 28°C thermal stability · 0 chemical coagulant',
        rationale:
          'Protected from storm surge, Red Sea shipping oil slicks, and bio-fouling; reduces UF backwash frequency by 65%.',
        x: 108,
        y: 368,
      },
      {
        num: 2,
        title: 'UF Pretreatment & 5 µm Guard Filter',
        subsystem: 'Membrane Protection Stage',
        dimensions: 'Skid module: 2.4 m × 1.8 m × 2.2 m',
        materials: '0.02 µm PVDF hollow-fiber modules + PP 5 µm cartridges',
        telemetry: 'SDI < 2.0 outlet · 45 min automated permeate backwash',
        rationale:
          'Guarantees silt-free feedwater entering high-pressure RO elements, extending membrane life from 3 to 7+ years.',
        x: 245,
        y: 265,
      },
      {
        num: 3,
        title: 'High-Pressure Pump + Isobaric ERD (3.0 kWh/m³)',
        subsystem: 'Pressure Recovery Heart',
        dimensions: '62 bar booster + ceramic rotor PX unit',
        materials: 'Super-duplex 2507 pump wet-end, Al₂O₃ ceramic PX rotor',
        telemetry: '62 bar feed · 96% hydraulic energy recovery · 3.0 kWh/m³',
        rationale:
          'Captures energy from pressurized RO concentrate stream directly into incoming seawater, halving solar PV & BESS footprint.',
        x: 365,
        y: 255,
      },
      {
        num: 4,
        title: 'SWRO Pressure Vessels (N+1 Parallel Trains)',
        subsystem: 'Salinity Rejection Core',
        dimensions: '2 trains × 4 FRP 8-inch 6-element vessels',
        materials: '1,200 psi FRP shells, thin-film composite polyamide',
        telemetry: '40,000 ppm → <350 ppm TDS · 45% permeate recovery',
        rationale:
          'Modular 8-inch spiral elements are standardized across all 10 nodes so Mobile O&M trucks carry one universal spare.',
        x: 492,
        y: 255,
      },
      {
        num: 5,
        title: 'Calcite / Dolomite Remineralization + UV / Cl₂',
        subsystem: 'WHO Potable Conditioning',
        dimensions: 'Dual FRP calcite contactors + UV-C + dosing skid',
        materials: 'Food-grade CaCO₃/MgCO₃ media, 316L UV chamber',
        telemetry: 'pH 7.4 · 60 mg/L CaCO₃ hardness · 0.3 mg/L free Cl₂',
        rationale:
          'Raw RO permeate is slightly acidic and corrosive; remineralization protects community pipes and delivers balanced mineral drinking water.',
        x: 615,
        y: 255,
      },
      {
        num: 6,
        title: 'Deep Multi-Port Venturi Brine Diffuser (-18 m)',
        subsystem: 'Zero-Impact Brine Dispersion',
        dimensions: '350 m submarine pipe terminating at -18.0 m',
        materials: 'Concrete-ballasted HDPE PN16 + 6 Venturi nozzles',
        telemetry: '72,000 ppm exit → <1.5 psu ambient delta within 15 m',
        rationale:
          'Placed below wave base in active tidal current to disperse concentrate immediately with zero benthic hypoxia.',
        x: 156,
        y: 446,
      },
      {
        num: 7,
        title: `${params.tankSizeM3.toLocaleString()} m³ Tank & Gravity/Booster Distribution`,
        subsystem: 'Buffered Community Supply',
        dimensions: `Elevated plinth + ${params.tankSizeM3.toLocaleString()} m³ tank`,
        materials: 'Epoxy-lined steel reservoir, solar booster VFD',
        telemetry: `${tankDaysTier1} days outage reserve · 2.5 bar community header`,
        rationale:
          'Decouples daytime solar desalination from evening peak cooking/bathing demand and bridges multi-day maintenance interventions.',
        x: 760,
        y: 222,
      },
      {
        num: 8,
        title: params.geothermalPhase2
          ? 'Solar DC Bus + LFP BESS + Asal Geothermal Tie-In'
          : 'Solar DC Bus + 300 kWh LFP BESS Microgrid',
        subsystem: 'Hybrid Renewable Energy Architecture',
        dimensions: '800 VDC bus · 155 kWp PV + 300 kWh LFP',
        materials: 'MPPT DC-coupled inverters + thermal-managed BESS',
        telemetry: params.geothermalPhase2
          ? '24/7 firm power · Asal 359–363°C binary tie-in · $1.48/m³ LCOW'
          : '100% solar daytime RO · BESS night controls · $2.08/m³ LCOW',
        rationale: params.geothermalPhase2
          ? 'Phase II Asal Rift geothermal baseload eliminates solar intermittency, enabling 24-hour continuous SWRO and dropping LCOW to $1.48/m³.'
          : 'DC-coupled solar + LFP avoids double AC/DC conversion losses; ready for Phase II Lake Assal geothermal bus tie-in.',
        x: 470,
        y: 108,
      },
    ];
  }

  return [
    {
      num: 1,
      title: 'Brackish Borehole Array (2,000–5,500 ppm TDS)',
      subsystem: 'Inland Subsurface Abstraction',
      dimensions: '2 × 110 m cased boreholes @ 25 m spacing',
      materials: 'uPVC/SS304 well casing, solar-VFD submersible pumps',
      telemetry: '215 m³/d raw brackish · 3,800 ppm TDS · piezometer watch',
      rationale:
        'Taps deeper saline inland aquifers unsuitable for agriculture, turning brackish groundwater into safe potable supply at low pressure.',
      x: 132,
      y: 222,
    },
    {
      num: 2,
      title: '55 kWp Elevated Bifacial PV Array',
      subsystem: 'Low-Footprint Solar Power',
      dimensions: '22.0 m × 14.0 m dual-row canopy',
      materials: 'Bifacial monocrystalline PV on galvanized steel truss',
      telemetry: '55 kWp peak · 280 kWh/d yield · 1.2 kWh/m³ RO load',
      rationale:
        'Brackish water requires only ~14 bar (vs 62 bar for seawater), slashing PV array size by 65% compared to coastal Tier-1 nodes.',
      x: 315,
      y: 135,
    },
    {
      num: 3,
      title: '100 kWh High-Temp LFP BESS & VFD Shelter',
      subsystem: 'Inland Energy Buffer',
      dimensions: '5.0 m × 4.0 m ventilated IP65 shelter',
      materials: 'High-temp LFP cells, hybrid MPPT/VFD cabinet',
      telemetry: '100 kWh storage · 400 VAC 3-phase · surge-ready',
      rationale:
        'Maintains stable pressure across borehole pumps and BWRO skids during afternoon dust storms and peak tanker transfers.',
      x: 465,
      y: 148,
    },
    {
      num: 4,
      title: 'Single 160 m³/d BWRO Container (1.2 kWh/m³)',
      subsystem: 'Low-Energy Brackish Desalination',
      dimensions: '6.1 m × 2.44 m × 2.6 m (20ft ISO container)',
      materials: 'SS316 low-pressure piping, 8-inch BWRO elements',
      telemetry: '160 m³/d nominal · 192 m³/d surge · 75% recovery · $1.18/m³',
      rationale:
        'Achieves $1.18/m³ LCOW—nearly 7× cheaper than informal rural tankers—while sharing standardized 8-inch pressure housings with Tier-1.',
      x: 342,
      y: 268,
    },
    {
      num: 5,
      title: 'Lined Solar Evaporation & Halophyte Forage Pond',
      subsystem: 'Zero-Discharge Concentrate Management',
      dimensions: '24.0 m × 18.0 m × 1.2 m deep double-lined basin',
      materials: 'Double 1.5 mm HDPE geomembrane + leak-detection sump',
      telemetry: '53 m³/d reject · 0% aquifer seepage · Salicornia/Atriplex crop',
      rationale:
        'Prevents inland aquifer salinization while converting concentrate brine into salt-tolerant halophyte livestock forage for pastoralists.',
      x: 260,
      y: 412,
    },
    {
      num: 6,
      title: 'Coastal Tanker Reception Manifold',
      subsystem: 'Drought Mutual-Aid Interface',
      dimensions: '12.0 m × 6.0 m concrete unloading bay',
      materials: '50 µm basket strainer, SS316 camlock, Cl₂ check loop',
      telemetry: '20 m³ unload in 15 min · backs up borehole drawdown',
      rationale:
        'During 90–180 day mega-droughts when inland borehole yield tapers, coastal SWRO tankers pump directly into this protected tank.',
      x: 575,
      y: 375,
    },
    {
      num: 7,
      title: `${params.tankSizeM3.toLocaleString()} m³ Ground Storage Tank`,
      subsystem: 'Inland Autonomous Reserve',
      dimensions: `${tankDiam} insulated pad`,
      materials: 'Epoxy-coated steel tank with reflective sun-hood',
      telemetry: `${params.tankSizeM3.toLocaleString()} m³ cap · ${tankDaysTier2} days inland autonomy`,
      rationale:
        'Absorbs pastoralist herd-watering peaks and holds coastal mutual-aid tanker deliveries without evaporation losses.',
      x: 615,
      y: 225,
    },
    {
      num: 8,
      title: 'Smart Prepaid Kiosk & Telemetry Mast',
      subsystem: 'Community Access & O&M Link',
      dimensions: '5.5 m × 4.0 m kiosk + 12 m telemetry pole',
      materials: 'NFC/D-Money dispensers, LoRaWAN + 4G cellular uplink',
      telemetry: 'Live TDS, borehole level & tank % → Djibouti City Hub',
      rationale:
        'Alerts Mobile O&M team 48 hours before membrane fouling or borehole drawdown affects community water availability.',
      x: 758,
      y: 268,
    },
  ];
}

export function NodeBlueprintCAD({ params }: NodeBlueprintCADProps) {
  const [activeTab, setActiveTab] = useState<BlueprintTabId>('site-plan');
  const [selectedPin, setSelectedPin] = useState<number>(1);

  const callouts = useMemo(() => getCallouts(activeTab, params), [activeTab, params]);
  const activeCallout = callouts.find((c) => c.num === selectedPin) ?? callouts[0];

  const handleTabChange = (tab: BlueprintTabId) => {
    setActiveTab(tab);
    setSelectedPin(1);
  };

  const sheetTitle =
    activeTab === 'site-plan'
      ? 'SHEET 01 · TIER-1 COASTAL SWRO SITE PLAN (100m × 50m / 5,000 m²)'
      : activeTab === 'cross-section'
        ? 'SHEET 02 · HYDRAULIC & ENERGY ELEVATION CROSS-SECTION'
        : 'SHEET 03 · TIER-2 INLAND BWRO & TANKER RELAY SITE PLAN (70m × 40m)';

  return (
    <div className="cad-wrapper">
      <style>{`
        .cad-split-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 1.25rem;
          align-items: start;
        }
        @media (min-width: 1024px) {
          .cad-split-layout {
            grid-template-columns: minmax(0, 1.68fr) minmax(300px, 1fr);
          }
        }
      `}</style>

      {/* Tab Bar */}
      <div
        className="blueprint-tabs"
        role="tablist"
        aria-label="Engineering CAD Blueprint Sheets"
      >
        {(
          [
            {
              id: 'site-plan' as const,
              label: 'Site Plan · Tier-1 Coastal SWRO (100m × 50m)',
              icon: Maximize2,
            },
            {
              id: 'cross-section' as const,
              label: 'Cross-Section · Hydraulic & Energy Elevation',
              icon: Layers,
            },
            {
              id: 'inland-bwro' as const,
              label: 'Inland BWRO · Tier-2 Relay & Tanker Site (70m × 40m)',
              icon: Droplets,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => handleTabChange(tab.id)}
              className={`blueprint-tab ${isSelected ? 'blueprint-tab--active' : ''}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Drafting Grid: CAD Canvas + Side Technical Specification Card */}
      <div className="cad-split-layout">
        {/* CAD Drafting Stage */}
        <div className="blueprint-stage" style={{ minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              marginBottom: '0.6rem',
              color: '#BAE6FD',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.74rem',
              letterSpacing: '0.04em',
            }}
          >
            <span>{sheetTitle}</span>
            <span style={{ color: '#FBBF24' }}>
              TANK SPEC: {params.tankSizeM3.toLocaleString()} m³ · CLICK PINS [1–8] TO INSPECT
            </span>
          </div>

          <div className="blueprint-frame">
            <svg
              viewBox="0 0 960 560"
              role="img"
              aria-label={sheetTitle}
              style={{
                width: '100%',
                height: 'auto',
                display: 'block',
                borderRadius: '0.375rem',
                backgroundColor: '#091526',
              }}
            >
            <defs>
              {/* Minor 24px and Major 120px CAD Grid */}
              <pattern id="cadGridMinor" width="24" height="24" patternUnits="userSpaceOnUse">
                <path
                  d="M 24 0 L 0 0 0 24"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.08)"
                  strokeWidth="0.75"
                />
              </pattern>
              <pattern id="cadGridMajor" width="120" height="120" patternUnits="userSpaceOnUse">
                <rect width="120" height="120" fill="url(#cadGridMinor)" />
                <path
                  d="M 120 0 L 0 0 0 120"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.18)"
                  strokeWidth="1"
                />
              </pattern>
              <pattern id="pvHatch" width="10" height="10" patternUnits="userSpaceOnUse">
                <path d="M 0 5 L 10 5" stroke="rgba(251, 191, 36, 0.4)" strokeWidth="1" />
                <path d="M 5 0 L 5 10" stroke="rgba(251, 191, 36, 0.25)" strokeWidth="0.75" />
              </pattern>
              <pattern id="earthHatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="12" stroke="rgba(148, 163, 184, 0.22)" strokeWidth="1.5" />
              </pattern>
              <marker
                id="dimArrowStart"
                markerWidth="8"
                markerHeight="8"
                refX="1"
                refY="4"
                orient="auto"
              >
                <path d="M 8 1 L 1 4 L 8 7 Z" fill="#7DD3FC" />
              </marker>
              <marker
                id="dimArrowEnd"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M 0 1 L 7 4 L 0 7 Z" fill="#7DD3FC" />
              </marker>
              <marker
                id="flowArrowCyan"
                markerWidth="8"
                markerHeight="8"
                refX="6"
                refY="4"
                orient="auto"
              >
                <path d="M 0 1 L 7 4 L 0 7 Z" fill="#2DD4BF" />
              </marker>
              <marker
                id="flowArrowAmber"
                markerWidth="8"
                markerHeight="8"
                refX="6"
                refY="4"
                orient="auto"
              >
                <path d="M 0 1 L 7 4 L 0 7 Z" fill="#F59E0B" />
              </marker>
            </defs>

            {/* Blueprint Grid Background */}
            <rect x="0" y="0" width="960" height="560" fill="url(#cadGridMajor)" />

            {/* Outer Drafting Frame & Zone Coordinates */}
            <rect
              x="14"
              y="14"
              width="932"
              height="532"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="1.5"
              strokeOpacity="0.65"
            />
            <rect
              x="22"
              y="22"
              width="916"
              height="516"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="0.75"
              strokeOpacity="0.35"
            />

            {/* Coordinate Markers */}
            {['1', '2', '3', '4', '5', '6'].map((col, idx) => (
              <text
                key={col}
                x={95 + idx * 155}
                y="19"
                fill="#7DD3FC"
                fontSize="9"
                fontFamily="ui-monospace, monospace"
                textAnchor="middle"
                opacity="0.7"
              >
                {col}
              </text>
            ))}
            {['A', 'B', 'C', 'D'].map((row, idx) => (
              <text
                key={row}
                x="18"
                y={90 + idx * 125}
                fill="#7DD3FC"
                fontSize="9"
                fontFamily="ui-monospace, monospace"
                textAnchor="middle"
                opacity="0.7"
              >
                {row}
              </text>
            ))}

            {/* ===================== TAB 1: COASTAL SWRO SITE PLAN ===================== */}
            {activeTab === 'site-plan' && (
              <g>
                {/* Red Sea / Gulf of Tadjourah Coastline Strip on Left */}
                <path
                  d="M 22 22 L 138 22 C 155 120, 128 210, 145 310 C 160 400, 130 475, 148 538 L 22 538 Z"
                  fill="rgba(14, 116, 144, 0.25)"
                  stroke="#38BDF8"
                  strokeWidth="1.4"
                />
                <text
                  x="76"
                  y="75"
                  fill="#7DD3FC"
                  fontSize="11"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  RED SEA / GULF
                </text>
                <text
                  x="76"
                  y="90"
                  fill="#7DD3FC"
                  fontSize="9.5"
                  fontFamily="ui-monospace, monospace"
                  textAnchor="middle"
                  opacity="0.85"
                >
                  OF TADJOURAH
                </text>

                {/* Site Boundary Fence (100m x 50m = 5,000 m2) */}
                <rect
                  x="178"
                  y="74"
                  width="660"
                  height="350"
                  fill="rgba(15, 36, 66, 0.55)"
                  stroke="#F8FAFC"
                  strokeWidth="1.6"
                  strokeDasharray="10 4 2 4"
                />
                <text
                  x="188"
                  y="90"
                  fill="#94A3B8"
                  fontSize="9.5"
                  fontFamily="ui-monospace, monospace"
                >
                  PERIMETER SECURITY FENCE · 5,000 m² COMPOUND
                </text>

                {/* Dimension Lines: 100.0 m Top */}
                <line
                  x1="178"
                  y1="50"
                  x2="838"
                  y2="50"
                  stroke="#7DD3FC"
                  strokeWidth="1.2"
                  markerStart="url(#dimArrowStart)"
                  markerEnd="url(#dimArrowEnd)"
                />
                <line x1="178" y1="42" x2="178" y2="70" stroke="#7DD3FC" strokeWidth="0.8" strokeDasharray="3 3" />
                <line x1="838" y1="42" x2="838" y2="70" stroke="#7DD3FC" strokeWidth="0.8" strokeDasharray="3 3" />
                <rect x="460" y="39" width="96" height="18" fill="#091526" />
                <text
                  x="508"
                  y="52"
                  fill="#E0F2FE"
                  fontSize="11"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  100.0 m
                </text>

                {/* Dimension Lines: 50.0 m Right */}
                <line
                  x1="866"
                  y1="74"
                  x2="866"
                  y2="424"
                  stroke="#7DD3FC"
                  strokeWidth="1.2"
                  markerStart="url(#dimArrowStart)"
                  markerEnd="url(#dimArrowEnd)"
                />
                <line x1="842" y1="74" x2="874" y2="74" stroke="#7DD3FC" strokeWidth="0.8" strokeDasharray="3 3" />
                <line x1="842" y1="424" x2="874" y2="424" stroke="#7DD3FC" strokeWidth="0.8" strokeDasharray="3 3" />
                <rect x="844" y="236" width="44" height="22" fill="#091526" />
                <text
                  x="866"
                  y="251"
                  fill="#E0F2FE"
                  fontSize="11"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  50.0 m
                </text>

                {/* 1. 155 kWp Bifacial PV Canopy Array (4 N-S rows) */}
                <g>
                  <rect
                    x="200"
                    y="104"
                    width="290"
                    height="108"
                    fill="rgba(251, 191, 36, 0.08)"
                    stroke="#FBBF24"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                  {[0, 1, 2, 3].map((row) => (
                    <g key={row}>
                      <rect
                        x="212"
                        y={114 + row * 24}
                        width="266"
                        height="16"
                        fill="url(#pvHatch)"
                        stroke="#FBBF24"
                        strokeWidth="1.2"
                      />
                    </g>
                  ))}
                  <text
                    x="345"
                    y="224"
                    fill="#FBBF24"
                    fontSize="10"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    155 kWp BIFACIAL PV CANOPY (N-S AIRFLOW ROWS)
                  </text>
                </g>

                {/* 4. Subsurface Beachwell Intake Manifold */}
                <g>
                  <circle cx="96" cy="222" r="14" fill="rgba(56, 189, 248, 0.25)" stroke="#38BDF8" strokeWidth="1.5" />
                  <circle cx="96" cy="272" r="14" fill="rgba(56, 189, 248, 0.25)" stroke="#38BDF8" strokeWidth="1.5" />
                  <path d="M 110 222 L 154 222 L 154 272 L 110 272" fill="none" stroke="#38BDF8" strokeWidth="1.8" />
                  <path
                    d="M 154 247 L 254 247"
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2.4"
                    markerEnd="url(#flowArrowCyan)"
                  />
                  <text
                    x="96"
                    y="302"
                    fill="#BAE6FD"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    BEACHWELL (-12m)
                  </text>
                  <text
                    x="96"
                    y="313"
                    fill="#38BDF8"
                    fontSize="8.5"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    SDI &lt; 3
                  </text>
                </g>

                {/* 2. 2 x 120 m3/d Containerized SWRO Skids + Isobaric ERD */}
                <g>
                  <rect
                    x="256"
                    y="244"
                    width="182"
                    height="38"
                    fill="rgba(45, 212, 191, 0.14)"
                    stroke="#2DD4BF"
                    strokeWidth="1.6"
                  />
                  <text
                    x="347"
                    y="261"
                    fill="#F8FAFC"
                    fontSize="9.5"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    SWRO TRAIN A · 120 m³/d + PX ERD
                  </text>
                  <text
                    x="347"
                    y="274"
                    fill="#2DD4BF"
                    fontSize="8.5"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    3.0 kWh/m³ · 40ft ISO HC
                  </text>

                  <rect
                    x="256"
                    y="292"
                    width="182"
                    height="38"
                    fill="rgba(45, 212, 191, 0.14)"
                    stroke="#2DD4BF"
                    strokeWidth="1.6"
                  />
                  <text
                    x="347"
                    y="309"
                    fill="#F8FAFC"
                    fontSize="9.5"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    SWRO TRAIN B · 120 m³/d (N+1)
                  </text>
                  <text
                    x="347"
                    y="322"
                    fill="#2DD4BF"
                    fontSize="8.5"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    ISOBARIC ERD · HOT-SWAP READY
                  </text>
                </g>

                {/* 3. 300 kWh High-Temp LFP BESS Shelter */}
                <g>
                  <rect
                    x="466"
                    y="246"
                    width="104"
                    height="82"
                    fill="rgba(251, 191, 36, 0.12)"
                    stroke="#FBBF24"
                    strokeWidth="1.5"
                  />
                  <text
                    x="518"
                    y="278"
                    fill="#FDE68A"
                    fontSize="9.5"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    300 kWh LFP
                  </text>
                  <text
                    x="518"
                    y="292"
                    fill="#FBBF24"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    BESS SHELTER
                  </text>
                  <text
                    x="518"
                    y="306"
                    fill="#94A3B8"
                    fontSize="8"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    50°C RATED · DC BUS
                  </text>
                  {/* DC Bus Line from PV to BESS to SWRO */}
                  <path d="M 490 192 L 518 192 L 518 246" fill="none" stroke="#FBBF24" strokeWidth="1.6" strokeDasharray="5 3" />
                  <path d="M 466 286 L 438 286" fill="none" stroke="#FBBF24" strokeWidth="1.6" strokeDasharray="5 3" />
                </g>

                {/* 6. Multi-Port Venturi Brine Outfall Line */}
                <g>
                  <path
                    d="M 256 318 L 210 318 L 210 388 L 62 388"
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="2.2"
                    strokeDasharray="7 4"
                    markerEnd="url(#flowArrowAmber)"
                  />
                  {/* Multi-port diffuser nozzles */}
                  {[62, 74, 86, 98].map((nx) => (
                    <line key={nx} x1={nx} y1="388" x2={nx - 5} y2="375" stroke="#F59E0B" strokeWidth="1.5" />
                  ))}
                  <text
                    x="156"
                    y="404"
                    fill="#FBBF24"
                    fontSize="8.5"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    VENTURI BRINE OUTFALL (-18m · &lt;1.5 psu)
                  </text>
                </g>

                {/* Permeate Conduit to Storage Tank */}
                <path
                  d="M 438 262 L 598 262 L 598 175 L 620 175"
                  fill="none"
                  stroke="#2DD4BF"
                  strokeWidth="2.4"
                  markerEnd="url(#flowArrowCyan)"
                />
                <text
                  x="575"
                  y="214"
                  fill="#2DD4BF"
                  fontSize="8.5"
                  fontFamily="ui-monospace, monospace"
                  transform="rotate(-90 575 214)"
                >
                  REMINERALIZED PERMEATE
                </text>

                {/* 5. Reflective Ground Storage Tank (Dynamic params.tankSizeM3) */}
                <g>
                  <circle
                    cx="688"
                    cy="172"
                    r="64"
                    fill="rgba(45, 212, 191, 0.12)"
                    stroke="#F8FAFC"
                    strokeWidth="2"
                  />
                  <circle
                    cx="688"
                    cy="172"
                    r="54"
                    fill="rgba(14, 116, 144, 0.25)"
                    stroke="#2DD4BF"
                    strokeWidth="1.2"
                    strokeDasharray="4 2"
                  />
                  <text
                    x="688"
                    y="167"
                    fill="#F8FAFC"
                    fontSize="13"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {params.tankSizeM3.toLocaleString()} m³
                  </text>
                  <text
                    x="688"
                    y="182"
                    fill="#2DD4BF"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    REFLECTIVE TANK
                  </text>
                  <text
                    x="688"
                    y="196"
                    fill="#BAE6FD"
                    fontSize="8.5"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    {(params.tankSizeM3 / 200).toFixed(1)}d RESERVE
                  </text>
                </g>

                {/* 7. Tanker Loading Bay (<30 km Mutual Aid) */}
                <g>
                  <rect
                    x="592"
                    y="328"
                    width="142"
                    height="72"
                    fill="rgba(56, 189, 248, 0.08)"
                    stroke="#7DD3FC"
                    strokeWidth="1.4"
                  />
                  <rect x="614" y="348" width="96" height="28" rx="4" fill="none" stroke="#BAE6FD" strokeWidth="1.2" strokeDasharray="3 2" />
                  <path d="M 688 236 L 688 328" fill="none" stroke="#2DD4BF" strokeWidth="2" markerEnd="url(#flowArrowCyan)" />
                  <text
                    x="663"
                    y="366"
                    fill="#E0F2FE"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    20 m³ TANKER BAY
                  </text>
                  <text
                    x="663"
                    y="391"
                    fill="#7DD3FC"
                    fontSize="8.5"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    &lt;30 km MUTUAL AID
                  </text>
                </g>

                {/* 8. Smart Prepaid Community Water Kiosk */}
                <g>
                  <path d="M 752 172 L 792 172 L 792 246" fill="none" stroke="#2DD4BF" strokeWidth="2" markerEnd="url(#flowArrowCyan)" />
                  <rect
                    x="756"
                    y="250"
                    width="74"
                    height="96"
                    fill="rgba(5, 150, 105, 0.18)"
                    stroke="#34D399"
                    strokeWidth="1.6"
                  />
                  <text
                    x="793"
                    y="286"
                    fill="#ECFDF5"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    PREPAID
                  </text>
                  <text
                    x="793"
                    y="300"
                    fill="#34D399"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    KIOSK
                  </text>
                  <text
                    x="793"
                    y="316"
                    fill="#A7F3D0"
                    fontSize="8"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    D-MONEY
                  </text>
                  <text
                    x="793"
                    y="328"
                    fill="#A7F3D0"
                    fontSize="8"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    ESCROW
                  </text>
                </g>
              </g>
            )}

            {/* ===================== TAB 2: HYDRAULIC & ENERGY ELEVATION CROSS-SECTION ===================== */}
            {activeTab === 'cross-section' && (
              <g>
                {/* Sea Level Datum 0.0m & Ground Surface */}
                <line x1="22" y1="312" x2="938" y2="312" stroke="#38BDF8" strokeWidth="1" strokeDasharray="6 4" opacity="0.6" />
                <text x="34" y="306" fill="#7DD3FC" fontSize="9" fontFamily="ui-monospace, monospace">
                  MSL DATUM ±0.0 m
                </text>

                {/* Seawater Volume (Left) */}
                <path
                  d="M 22 312 L 222 312 L 222 332 L 165 405 L 120 475 L 22 475 Z"
                  fill="rgba(14, 116, 144, 0.28)"
                  stroke="#38BDF8"
                  strokeWidth="1.3"
                />
                {/* Coastal Sand & Subsurface Strata */}
                <path
                  d="M 120 475 L 165 405 L 222 332 L 245 292 L 938 292 L 938 475 Z"
                  fill="url(#earthHatch)"
                  stroke="#94A3B8"
                  strokeWidth="1.4"
                />
                <text x="275" y="284" fill="#CBD5E1" fontSize="9" fontFamily="ui-monospace, monospace">
                  GRADE ELEVATION +2.5 m (COASTAL PAD)
                </text>

                {/* Elevation Benchmarks */}
                <text x="34" y="395" fill="#7DD3FC" fontSize="9" fontFamily="ui-monospace, monospace">
                  -12.0 m INTAKE
                </text>
                <text x="34" y="454" fill="#FBBF24" fontSize="9" fontFamily="ui-monospace, monospace">
                  -18.0 m DIFFUSER
                </text>

                {/* 1. -12m Beachwell Shaft & Intake Pump */}
                <g>
                  <rect x="148" y="282" width="16" height="106" fill="#0B192C" stroke="#38BDF8" strokeWidth="1.5" />
                  <circle cx="156" cy="378" r="10" fill="rgba(56, 189, 248, 0.3)" stroke="#38BDF8" strokeWidth="1.5" />
                  <path
                    d="M 156 368 L 156 262 L 214 262"
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2.4"
                    markerEnd="url(#flowArrowCyan)"
                  />
                </g>

                {/* 6. -18m Deep Multi-Port Venturi Brine Diffuser */}
                <g>
                  <path
                    d="M 488 278 L 488 338 L 235 338 L 195 448 L 106 448"
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="2.2"
                    strokeDasharray="6 3"
                    markerEnd="url(#flowArrowAmber)"
                  />
                  {[106, 118, 130, 142].map((nx) => (
                    <line key={nx} x1={nx} y1="448" x2={nx - 6} y2="432" stroke="#F59E0B" strokeWidth="1.6" />
                  ))}
                  <text x="285" y="354" fill="#FBBF24" fontSize="8.5" fontFamily="ui-monospace, monospace">
                    BRINE RETURN · VENTURI DIFFUSER (&lt;1.5 psu DELTA)
                  </text>
                </g>

                {/* 2. UF Pretreatment */}
                <rect x="218" y="226" width="84" height="58" fill="rgba(56, 189, 248, 0.14)" stroke="#38BDF8" strokeWidth="1.5" />
                <text x="260" y="250" fill="#F8FAFC" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  UF FILTER
                </text>
                <text x="260" y="264" fill="#7DD3FC" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  SDI &lt; 3
                </text>

                <path d="M 302 254 L 330 254" fill="none" stroke="#38BDF8" strokeWidth="2.2" markerEnd="url(#flowArrowCyan)" />

                {/* 3. High-Pressure Pump + Isobaric ERD */}
                <rect x="334" y="224" width="96" height="62" fill="rgba(251, 191, 36, 0.14)" stroke="#FBBF24" strokeWidth="1.5" />
                <text x="382" y="246" fill="#FDE68A" fontSize="9" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  HP PUMP + ERD
                </text>
                <text x="382" y="260" fill="#FBBF24" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  62 BAR · 96% PX
                </text>
                <text x="382" y="274" fill="#F8FAFC" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  3.0 kWh/m³
                </text>

                <path d="M 430 254 L 456 254" fill="none" stroke="#38BDF8" strokeWidth="2.2" markerEnd="url(#flowArrowCyan)" />

                {/* 4. RO Pressure Vessels */}
                <rect x="460" y="226" width="96" height="58" fill="rgba(45, 212, 191, 0.16)" stroke="#2DD4BF" strokeWidth="1.6" />
                <text x="508" y="249" fill="#F8FAFC" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  SWRO VESSELS
                </text>
                <text x="508" y="264" fill="#2DD4BF" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  40k → &lt;350 ppm
                </text>

                <path d="M 556 254 L 584 254" fill="none" stroke="#2DD4BF" strokeWidth="2.2" markerEnd="url(#flowArrowCyan)" />

                {/* 5. Calcite/Dolomite Remineralization + UV/Cl2 */}
                <rect x="588" y="226" width="96" height="58" fill="rgba(52, 211, 153, 0.14)" stroke="#34D399" strokeWidth="1.5" />
                <text x="636" y="246" fill="#ECFDF5" fontSize="8.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  CALCITE + UV
                </text>
                <text x="636" y="260" fill="#34D399" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  pH 7.4 · 0.3 mg/L
                </text>
                <text x="636" y="273" fill="#A7F3D0" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  WHO POTABLE
                </text>

                <path d="M 684 254 L 722 254 L 722 206" fill="none" stroke="#2DD4BF" strokeWidth="2.2" markerEnd="url(#flowArrowCyan)" />

                {/* 7. Elevated/Ground Storage Tank + Community Distribution */}
                <rect x="726" y="180" width="96" height="106" fill="rgba(45, 212, 191, 0.14)" stroke="#F8FAFC" strokeWidth="1.8" />
                <rect x="730" y="218" width="88" height="64" fill="rgba(45, 212, 191, 0.28)" />
                <text x="774" y="246" fill="#F8FAFC" fontSize="11" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  {params.tankSizeM3.toLocaleString()} m³
                </text>
                <text x="774" y="262" fill="#BAE6FD" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  WATER STORAGE
                </text>

                <path d="M 822 264 L 880 264" fill="none" stroke="#34D399" strokeWidth="2.4" markerEnd="url(#flowArrowCyan)" />
                <rect x="868" y="238" width="60" height="48" fill="rgba(5, 150, 105, 0.18)" stroke="#34D399" strokeWidth="1.4" />
                <text x="898" y="259" fill="#ECFDF5" fontSize="8.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  KIOSK &amp;
                </text>
                <text x="898" y="272" fill="#34D399" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  GRAVITY
                </text>

                {/* 8. Solar DC Bus + LFP BESS + Optional Phase II Geothermal Tie-in */}
                <g>
                  <rect x="260" y="76" width="150" height="44" fill="rgba(251, 191, 36, 0.14)" stroke="#FBBF24" strokeWidth="1.5" />
                  <text x="335" y="96" fill="#FDE68A" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    155 kWp SOLAR PV
                  </text>
                  <text x="335" y="110" fill="#FBBF24" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    800 VDC MPPT BUS
                  </text>

                  <rect x="434" y="76" width="136" height="44" fill="rgba(251, 191, 36, 0.14)" stroke="#FBBF24" strokeWidth="1.5" />
                  <text x="502" y="96" fill="#FDE68A" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    300 kWh LFP BESS
                  </text>
                  <text x="502" y="110" fill="#FBBF24" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    CLOUD &amp; FLUSH BUFFER
                  </text>

                  {/* DC Bus Connections */}
                  <line x1="410" y1="98" x2="434" y2="98" stroke="#FBBF24" strokeWidth="2" />
                  <path d="M 382 120 L 382 224" fill="none" stroke="#FBBF24" strokeWidth="1.6" strokeDasharray="5 3" />

                  {/* Optional Phase II Geothermal Tie-In */}
                  <rect
                    x="596"
                    y="76"
                    width="186"
                    height="44"
                    fill={params.geothermalPhase2 ? 'rgba(244, 63, 94, 0.22)' : 'rgba(148, 163, 184, 0.08)'}
                    stroke={params.geothermalPhase2 ? '#FB7185' : '#64748B'}
                    strokeWidth="1.5"
                    strokeDasharray={params.geothermalPhase2 ? undefined : '5 4'}
                  />
                  <text
                    x="689"
                    y="96"
                    fill={params.geothermalPhase2 ? '#FECDD3' : '#94A3B8'}
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    ASAL GEOTHERMAL (359–363°C)
                  </text>
                  <text
                    x="689"
                    y="110"
                    fill={params.geothermalPhase2 ? '#FB7185' : '#64748B'}
                    fontSize="8"
                    fontFamily="ui-monospace, monospace"
                    textAnchor="middle"
                  >
                    {params.geothermalPhase2 ? 'PHASE II ACTIVE · $1.48/m³' : 'PHASE II STANDBY (SIM OFF)'}
                  </text>
                  <line
                    x1="570"
                    y1="98"
                    x2="596"
                    y2="98"
                    stroke={params.geothermalPhase2 ? '#FB7185' : '#64748B'}
                    strokeWidth="1.8"
                    strokeDasharray={params.geothermalPhase2 ? undefined : '4 3'}
                  />
                </g>
              </g>
            )}

            {/* ===================== TAB 3: INLAND BWRO & TANKER RELAY SITE PLAN ===================== */}
            {activeTab === 'inland-bwro' && (
              <g>
                {/* Site Compound 70m x 40m */}
                <rect
                  x="110"
                  y="78"
                  width="700"
                  height="378"
                  fill="rgba(15, 36, 66, 0.55)"
                  stroke="#F8FAFC"
                  strokeWidth="1.6"
                  strokeDasharray="10 4 2 4"
                />
                <text x="122" y="96" fill="#94A3B8" fontSize="9.5" fontFamily="ui-monospace, monospace">
                  TIER-2 INLAND BWRO COMPOUND · 70m × 40m (2,800 m²)
                </text>

                {/* Dimension Lines: 70.0 m Top */}
                <line
                  x1="110"
                  y1="52"
                  x2="810"
                  y2="52"
                  stroke="#7DD3FC"
                  strokeWidth="1.2"
                  markerStart="url(#dimArrowStart)"
                  markerEnd="url(#dimArrowEnd)"
                />
                <rect x="415" y="42" width="90" height="18" fill="#091526" />
                <text x="460" y="55" fill="#E0F2FE" fontSize="11" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  70.0 m
                </text>

                {/* Dimension Lines: 40.0 m Right */}
                <line
                  x1="842"
                  y1="78"
                  x2="842"
                  y2="456"
                  stroke="#7DD3FC"
                  strokeWidth="1.2"
                  markerStart="url(#dimArrowStart)"
                  markerEnd="url(#dimArrowEnd)"
                />
                <rect x="820" y="254" width="44" height="22" fill="#091526" />
                <text x="842" y="269" fill="#E0F2FE" fontSize="11" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                  40.0 m
                </text>

                {/* 1. Brackish Boreholes (2,000-5,500 ppm TDS) */}
                <g>
                  <circle cx="156" cy="200" r="18" fill="rgba(56, 189, 248, 0.2)" stroke="#38BDF8" strokeWidth="1.6" />
                  <circle cx="156" cy="264" r="18" fill="rgba(56, 189, 248, 0.2)" stroke="#38BDF8" strokeWidth="1.6" />
                  <path d="M 174 200 L 204 200 L 204 264 L 174 264" fill="none" stroke="#38BDF8" strokeWidth="1.8" />
                  <path d="M 204 232 L 266 232" fill="none" stroke="#38BDF8" strokeWidth="2.2" markerEnd="url(#flowArrowCyan)" />
                  <text x="156" y="302" fill="#BAE6FD" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    BRACKISH WELLS
                  </text>
                  <text x="156" y="314" fill="#38BDF8" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    2k–5.5k ppm TDS
                  </text>
                </g>

                {/* 2. 55 kWp PV Array */}
                <g>
                  <rect x="242" y="112" width="166" height="72" fill="url(#pvHatch)" stroke="#FBBF24" strokeWidth="1.4" />
                  <text x="325" y="145" fill="#FDE68A" fontSize="10" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    55 kWp PV ARRAY
                  </text>
                  <text x="325" y="160" fill="#FBBF24" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    BIFACIAL SHADE CANOPY
                  </text>
                </g>

                {/* 3. 100 kWh LFP BESS */}
                <g>
                  <rect x="434" y="112" width="102" height="72" fill="rgba(251, 191, 36, 0.14)" stroke="#FBBF24" strokeWidth="1.4" />
                  <text x="485" y="144" fill="#FDE68A" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    100 kWh LFP
                  </text>
                  <text x="485" y="159" fill="#FBBF24" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    BESS + VFD
                  </text>
                  <path d="M 408 148 L 434 148" fill="none" stroke="#FBBF24" strokeWidth="1.6" />
                  <path d="M 356 184 L 356 234" fill="none" stroke="#FBBF24" strokeWidth="1.5" strokeDasharray="4 3" />
                </g>

                {/* 4. Single 160 m3/d BWRO Container */}
                <g>
                  <rect x="268" y="236" width="176" height="58" fill="rgba(45, 212, 191, 0.16)" stroke="#2DD4BF" strokeWidth="1.6" />
                  <text x="356" y="261" fill="#F8FAFC" fontSize="10" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    160 m³/d BWRO CONTAINER
                  </text>
                  <text x="356" y="276" fill="#2DD4BF" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    1.2 kWh/m³ · 75% RECOVERY · $1.18/m³
                  </text>
                </g>

                {/* 5. Lined Solar Evaporation & Halophyte Forage Pond */}
                <g>
                  <path d="M 310 294 L 310 356" fill="none" stroke="#F59E0B" strokeWidth="2" strokeDasharray="5 3" markerEnd="url(#flowArrowAmber)" />
                  <rect x="164" y="358" width="246" height="84" rx="8" fill="rgba(245, 158, 11, 0.12)" stroke="#F59E0B" strokeWidth="1.6" />
                  <rect x="174" y="366" width="226" height="68" rx="5" fill="rgba(5, 150, 105, 0.10)" stroke="#34D399" strokeWidth="1" strokeDasharray="4 3" />
                  <text x="287" y="394" fill="#FDE68A" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    LINED EVAPORATION &amp; HALOPHYTE POND
                  </text>
                  <text x="287" y="410" fill="#34D399" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    DOUBLE HDPE LINER · ZERO AQUIFER SALINIZATION
                  </text>
                </g>

                {/* 7. Ground Storage Tank */}
                <g>
                  <path d="M 444 264 L 542 264" fill="none" stroke="#2DD4BF" strokeWidth="2.4" markerEnd="url(#flowArrowCyan)" />
                  <circle cx="622" cy="226" r="58" fill="rgba(45, 212, 191, 0.14)" stroke="#F8FAFC" strokeWidth="1.8" />
                  <circle cx="622" cy="226" r="48" fill="rgba(14, 116, 144, 0.25)" stroke="#2DD4BF" strokeWidth="1.2" strokeDasharray="4 2" />
                  <text x="622" y="220" fill="#F8FAFC" fontSize="13" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    {params.tankSizeM3.toLocaleString()} m³
                  </text>
                  <text x="622" y="236" fill="#2DD4BF" fontSize="9" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    INLAND STORAGE
                  </text>
                  <text x="622" y="250" fill="#BAE6FD" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    {(params.tankSizeM3 / 160).toFixed(1)}d RESERVE
                  </text>
                </g>

                {/* 6. Coastal Tanker Reception Manifold */}
                <g>
                  <rect x="490" y="346" width="188" height="84" fill="rgba(56, 189, 248, 0.08)" stroke="#7DD3FC" strokeWidth="1.4" />
                  <path d="M 622 346 L 622 288" fill="none" stroke="#38BDF8" strokeWidth="2" markerEnd="url(#flowArrowCyan)" />
                  <text x="584" y="382" fill="#E0F2FE" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    COASTAL TANKER RECEPTION
                  </text>
                  <text x="584" y="398" fill="#7DD3FC" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    20 m³ EMERGENCY DROUGHT RELAY
                  </text>
                </g>

                {/* 8. Prepaid Kiosk & Telemetry Mast */}
                <g>
                  <path d="M 680 226 L 724 226 L 724 252" fill="none" stroke="#2DD4BF" strokeWidth="2" markerEnd="url(#flowArrowCyan)" />
                  <rect x="708" y="256" width="84" height="96" fill="rgba(5, 150, 105, 0.18)" stroke="#34D399" strokeWidth="1.5" />
                  <text x="750" y="294" fill="#ECFDF5" fontSize="9" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    KIOSK +
                  </text>
                  <text x="750" y="308" fill="#34D399" fontSize="9" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                    TELEMETRY
                  </text>
                  <text x="750" y="324" fill="#A7F3D0" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">
                    LoRaWAN / 4G
                  </text>
                </g>
              </g>
            )}

            {/* ===================== NORTH ARROW & SCALE BAR ===================== */}
            <g transform="translate(50, 488)">
              {/* North Arrow */}
              <circle cx="0" cy="0" r="18" fill="#091526" stroke="#38BDF8" strokeWidth="1.2" />
              <polygon points="0,-13 5,4 0,0 -5,4" fill="#38BDF8" />
              <text x="0" y="-15" fill="#F8FAFC" fontSize="8.5" fontFamily="ui-monospace, monospace" fontWeight="700" textAnchor="middle">
                N
              </text>

              {/* Scale Bar: 0 — 10m — 25m */}
              <g transform="translate(36, 4)">
                <rect x="0" y="0" width="60" height="6" fill="#F8FAFC" stroke="#38BDF8" strokeWidth="0.8" />
                <rect x="60" y="0" width="90" height="6" fill="#0B192C" stroke="#38BDF8" strokeWidth="0.8" />
                <text x="0" y="-4" fill="#BAE6FD" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  0
                </text>
                <text x="60" y="-4" fill="#BAE6FD" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  10m
                </text>
                <text x="150" y="-4" fill="#BAE6FD" fontSize="8.5" fontFamily="ui-monospace, monospace" textAnchor="middle">
                  25m
                </text>
              </g>
            </g>

            {/* ===================== MINISTERIAL TITLE BLOCK ===================== */}
            <g transform="translate(526, 468)">
              <rect
                x="0"
                y="0"
                width="404"
                height="62"
                fill="#071120"
                stroke="#38BDF8"
                strokeWidth="1.3"
              />
              <line x1="0" y1="22" x2="404" y2="22" stroke="#38BDF8" strokeWidth="0.8" strokeOpacity="0.6" />
              <line x1="278" y1="22" x2="278" y2="62" stroke="#38BDF8" strokeWidth="0.8" strokeOpacity="0.6" />
              <text x="10" y="15" fill="#E0F2FE" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700">
                MINISTÈRE DE L&apos;ÉNERGIE &amp; RESSOURCES HYDRAULIQUES · DSDN REV 2.4
              </text>
              <text x="10" y="38" fill="#7DD3FC" fontSize="8.5" fontFamily="ui-monospace, monospace">
                PROJECT: DISTRIBUTED SOLAR DESALINATION NETWORK
              </text>
              <text x="10" y="53" fill="#94A3B8" fontSize="8" fontFamily="ui-monospace, monospace">
                SPEC: HARDENED N+1 · TANK {params.tankSizeM3} m³ · {params.geothermalPhase2 ? 'GEO PHASE II' : 'SOLAR + LFP'}
              </text>
              <text x="288" y="38" fill="#FBBF24" fontSize="8.5" fontFamily="ui-monospace, monospace" fontWeight="700">
                DWG: {activeTab === 'site-plan' ? 'DSDN-01' : activeTab === 'cross-section' ? 'DSDN-02' : 'DSDN-03'}
              </text>
              <text x="288" y="53" fill="#BAE6FD" fontSize="8" fontFamily="ui-monospace, monospace">
                SCALE: {activeTab === 'cross-section' ? 'NTS SCHEMATIC' : '1 : 200'}
              </text>
            </g>

            {/* ===================== CLICKABLE CALLOUT PINS (1–8) ===================== */}
            {callouts.map((pin) => {
              const isSelected = pin.num === activeCallout.num;
              return (
                <g key={pin.num} transform={`translate(${pin.x}, ${pin.y})`}>
                  <g
                    className="cad-pin"
                    role="button"
                    tabIndex={0}
                    aria-label={`Callout ${pin.num}: ${pin.title}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedPin(pin.num)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedPin(pin.num);
                      }
                    }}
                    style={{ cursor: 'pointer', transformBox: 'fill-box', transformOrigin: 'center' }}
                  >
                    {isSelected && (
                      <circle r="20" fill="none" stroke="#FBBF24" strokeWidth="1.5" strokeDasharray="3 2" />
                    )}
                    <circle
                      r="13.5"
                      fill={isSelected ? '#D97706' : '#0E7490'}
                      stroke="#F8FAFC"
                      strokeWidth={isSelected ? '2.2' : '1.5'}
                    />
                    <text
                      y="4.5"
                      fill="#FFFFFF"
                      fontSize="11.5"
                      fontFamily="ui-monospace, monospace"
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      {pin.num}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
          </div>
        </div>

        {/* Technical Specification Side Card */}
        <aside
          aria-live="polite"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid #CBD5E1',
            borderRadius: '0.75rem',
            padding: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '1rem',
            boxShadow: '0 4px 16px rgba(11, 37, 69, 0.06)',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                marginBottom: '0.75rem',
              }}
            >
              <span
                style={{
                  fontFamily: 'ui-monospace, monospace',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: '#0E7490',
                }}
              >
                Callout Pin #{activeCallout.num} · {activeCallout.subsystem}
              </span>
              <Compass size={16} aria-hidden="true" style={{ color: '#0B2545' }} />
            </div>

            {/* Quick Pin Selector Strip (1-8) */}
            <div
              role="group"
              aria-label="Select blueprint callout pin"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
                gap: '0.35rem',
                marginBottom: '1rem',
              }}
            >
              {callouts.map((c) => {
                const active = c.num === activeCallout.num;
                return (
                  <button
                    key={c.num}
                    type="button"
                    onClick={() => setSelectedPin(c.num)}
                    aria-pressed={active}
                    title={c.title}
                    style={{
                      padding: '0.35rem 0',
                      borderRadius: '0.375rem',
                      border: active ? '1.5px solid #D97706' : '1px solid #CBD5E1',
                      backgroundColor: active ? '#D97706' : '#F8FAFC',
                      color: active ? '#FFFFFF' : '#0B2545',
                      fontFamily: 'ui-monospace, monospace',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {c.num}
                  </button>
                );
              })}
            </div>

            <h3
              style={{
                fontFamily: 'Georgia, serif',
                fontSize: '1.15rem',
                fontWeight: 700,
                color: '#0B2545',
                margin: '0 0 0.85rem 0',
                lineHeight: 1.3,
              }}
            >
              {activeCallout.title}
            </h3>

            <dl style={{ margin: 0, display: 'grid', gap: '0.75rem', fontSize: '0.875rem' }}>
              <div style={{ padding: '0.625rem 0.75rem', backgroundColor: '#F8FAFC', borderRadius: '0.5rem', borderLeft: '3px solid #0E7490' }}>
                <dt style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, color: '#0B2545', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <Maximize2 size={13} aria-hidden="true" /> Footprint &amp; Dimensions
                </dt>
                <dd style={{ margin: '0.25rem 0 0 0', fontFamily: 'ui-monospace, monospace', fontSize: '0.82rem', color: '#1E293B' }}>
                  {activeCallout.dimensions}
                </dd>
              </div>

              <div style={{ padding: '0.625rem 0.75rem', backgroundColor: '#F8FAFC', borderRadius: '0.5rem', borderLeft: '3px solid #0B2545' }}>
                <dt style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, color: '#0B2545', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <ShieldCheck size={13} aria-hidden="true" /> Materials &amp; Hardening
                </dt>
                <dd style={{ margin: '0.25rem 0 0 0', color: '#334155', lineHeight: 1.45 }}>
                  {activeCallout.materials}
                </dd>
              </div>

              <div style={{ padding: '0.625rem 0.75rem', backgroundColor: '#F8FAFC', borderRadius: '0.5rem', borderLeft: '3px solid #D97706' }}>
                <dt style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, color: '#0B2545', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <Zap size={13} aria-hidden="true" /> Flow &amp; Energy Telemetry
                </dt>
                <dd style={{ margin: '0.25rem 0 0 0', fontFamily: 'ui-monospace, monospace', fontSize: '0.82rem', color: '#92400E', fontWeight: 600 }}>
                  {activeCallout.telemetry}
                </dd>
              </div>

              <div style={{ padding: '0.625rem 0.75rem', backgroundColor: '#F0FDFA', borderRadius: '0.5rem', borderLeft: '3px solid #059669' }}>
                <dt style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, color: '#065F46', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <Cpu size={13} aria-hidden="true" /> Ministerial Engineering Rationale
                </dt>
                <dd style={{ margin: '0.25rem 0 0 0', color: '#1E293B', lineHeight: 1.5 }}>
                  {activeCallout.rationale}
                </dd>
              </div>
            </dl>
          </div>

          <div
            style={{
              paddingTop: '0.75rem',
              borderTop: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.78rem',
              color: '#475569',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <Sun size={14} aria-hidden="true" style={{ color: '#D97706' }} />
              {params.geothermalPhase2 ? 'Asal Geothermal Hybrid ON' : '100% Off-Grid Solar + LFP'}
            </span>
            <span style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 600, color: '#0B2545' }}>
              Tank: {params.tankSizeM3} m³
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
