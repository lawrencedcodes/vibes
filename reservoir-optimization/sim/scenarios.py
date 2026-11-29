"""Synthetic 20-year Eastern Nile basin hydrology scenario generator.

Generates three deterministic 240-month (2025-01 through 2044-12) inflow
stress regimes for the 3-reservoir cascade:
  - Reservoir 0: GERD-Class (Blue Nile)
  - Reservoir 1: Roseires-Class (Dinder / Rahad lateral)
  - Reservoir 2: High Aswan-Class (White Nile baseflow + Atbara monsoon lateral)

Regimes:
  1. ``normal``: AR(1) inter-annual variability (~10-12% CV, rho=0.45) +
     seasonal log-normal monthly noise (~82-84 BCM/yr total basin mean).
  2. ``mega_drought``: Same stochastic realization as ``normal``, with a severe
     4-year consecutive drought in Years 6-9 (months 60-107).
  3. ``whiplash``: Same stochastic realization as ``normal``, with extreme
     floods in Years 4-6 (months 36-71), sudden severe drought in Years 7-10
     (months 72-119), secondary flood pulse in Years 15-16 (months 168-191),
     and dry dip in Years 17-18 (months 192-215).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np

SEED: int = 20250101
T: int = 240
N_YEARS: int = T // 12
START_YEAR: int = 2025
START_YM: str = f"{START_YEAR:04d}-01"
END_YM: str = f"{START_YEAR + N_YEARS - 1:04d}-12"

RESERVOIR_NAMES: list[str] = [
    "GERD-Class",
    "Roseires-Class",
    "High Aswan-Class",
]

SCENARIO_KEYS: tuple[str, ...] = ("normal", "mega_drought", "whiplash")

# Baseline monthly mean inflows (BCM/month, Jan..Dec)
# Annual means: GERD = 48.50, Roseires lateral = 3.50, High Aswan lateral = 31.00 (Total = 83.00 BCM/yr)
BASELINE_MONTHLY_MEANS: np.ndarray = np.array(
    [
        [0.95, 0.70, 0.70, 0.85, 1.55, 3.60, 9.20, 13.80, 9.60, 4.40, 1.95, 1.20],
        [0.04, 0.03, 0.03, 0.04, 0.08, 0.22, 0.65, 1.10, 0.80, 0.33, 0.12, 0.06],
        [1.75, 1.65, 1.65, 1.70, 1.85, 2.05, 3.10, 5.20, 4.55, 3.15, 2.35, 2.00],
    ],
    dtype=np.float64,
)

# High Aswan lateral decomposition:
# Steady Equatorial Lakes / White Nile baseflow (~1.65 BCM/mo = 19.80 BCM/yr)
# plus seasonal Ethiopian Highlands / Atbara monsoon excess (11.20 BCM/yr)
WHITE_NILE_BASEFLOW_BCM_MO: float = 1.65
WHITE_NILE_MONTHLY_MEAN: np.ndarray = np.full(12, WHITE_NILE_BASEFLOW_BCM_MO, dtype=np.float64)
ATBARA_MONTHLY_MEAN: np.ndarray = BASELINE_MONTHLY_MEANS[2] - WHITE_NILE_MONTHLY_MEAN

DEFAULT_INFLOWS_PATH: Path = Path(__file__).resolve().parent.parent / "data" / "inflows.json"


def build_month_labels(start_year: int = START_YEAR, horizon_months: int = T) -> list[str]:
    """Return ISO YYYY-MM labels for each simulated month."""
    labels: list[str] = []
    for t in range(horizon_months):
        year = start_year + (t // 12)
        month = (t % 12) + 1
        labels.append(f"{year:04d}-{month:02d}")
    return labels


def _ar1_series(
    rng: np.random.Generator, n: int, rho: float, sigma: float, burn_in: int = 30
) -> np.ndarray:
    """Generate a stationary zero-mean AR(1) Gaussian series of length ``n`` after a 30-year spin-up."""
    total_len = n + burn_in
    x = np.empty(total_len, dtype=np.float64)
    innov_scale = sigma * np.sqrt(1.0 - rho * rho)
    x[0] = rng.normal(0.0, sigma)
    for y in range(1, total_len):
        x[y] = rho * x[y - 1] + rng.normal(0.0, innov_scale)
    return x[burn_in:]


def _generate_base_components(seed: int = SEED) -> dict[str, np.ndarray]:
    """Generate the baseline ``normal`` stochastic inflow components (length 240 each).

    Uses an AR(1) correlated inter-annual anomaly (rho=0.45 for Ethiopian
    Highlands monsoon, rho=0.55 for White Nile baseflow) combined with
    bias-corrected seasonal log-normal monthly noise.
    """
    rng = np.random.default_rng(seed)

    # Inter-annual AR(1) log-anomalies (30-yr WMO spin-up for stationarity)
    rho_monsoon = 0.45
    sigma_monsoon = 0.145
    z_monsoon = _ar1_series(rng, N_YEARS, rho=rho_monsoon, sigma=sigma_monsoon, burn_in=30)

    # Correlated White Nile inter-annual persistence (lower CV due to Lake Victoria/Sudd buffering)
    rho_wn = 0.55
    sigma_wn = 0.06
    wn_indep = _ar1_series(rng, N_YEARS, rho=rho_wn, sigma=sigma_wn, burn_in=30)
    z_wn = 0.30 * (sigma_wn / sigma_monsoon) * z_monsoon + np.sqrt(1.0 - 0.30**2) * wn_indep

    # Center finite-sample 20-yr realizations so normal annual mean stays anchored near 83.0 BCM/yr
    z_monsoon = z_monsoon - np.mean(z_monsoon)
    z_wn = z_wn - np.mean(z_wn)

    # Small tributary-specific annual deviations so tributaries are correlated but distinct
    z_roseires_trib = rng.normal(0.0, 0.04, size=N_YEARS)
    z_atbara_trib = rng.normal(0.0, 0.045, size=N_YEARS)
    z_roseires_trib -= np.mean(z_roseires_trib)
    z_atbara_trib -= np.mean(z_atbara_trib)

    # Expand annual factors to 240 months with log-normal mean correction
    annual_gerd = np.repeat(np.exp(z_monsoon - 0.5 * sigma_monsoon**2), 12)
    annual_roseires = np.repeat(
        np.exp(z_monsoon + z_roseires_trib - 0.5 * (sigma_monsoon**2 + 0.04**2)), 12
    )
    annual_atbara = np.repeat(
        np.exp(z_monsoon + z_atbara_trib - 0.5 * (sigma_monsoon**2 + 0.045**2)), 12
    )
    annual_wn = np.repeat(np.exp(z_wn - 0.5 * sigma_wn**2), 12)

    # Seasonal log-normal monthly noise (slightly higher in monsoon peak/shoulder months)
    seasonal_sigma_monsoon = np.array(
        [0.06, 0.06, 0.06, 0.07, 0.08, 0.09, 0.09, 0.09, 0.09, 0.08, 0.07, 0.06],
        dtype=np.float64,
    )
    sigma_mo_m = np.tile(seasonal_sigma_monsoon, N_YEARS)
    sigma_mo_wn = np.full(T, 0.03, dtype=np.float64)

    # Shared monthly monsoon synoptic shock + independent tributary monthly noise
    eps_shared = rng.normal(0.0, 1.0, size=T)
    eps_gerd = 0.70 * eps_shared + np.sqrt(1.0 - 0.70**2) * rng.normal(0.0, 1.0, size=T)
    eps_roseires = 0.65 * eps_shared + np.sqrt(1.0 - 0.65**2) * rng.normal(0.0, 1.0, size=T)
    eps_atbara = 0.60 * eps_shared + np.sqrt(1.0 - 0.60**2) * rng.normal(0.0, 1.0, size=T)
    eps_wn = rng.normal(0.0, 1.0, size=T)

    noise_gerd = np.exp(sigma_mo_m * eps_gerd - 0.5 * sigma_mo_m**2)
    noise_roseires = np.exp(sigma_mo_m * eps_roseires - 0.5 * sigma_mo_m**2)
    noise_atbara = np.exp(sigma_mo_m * eps_atbara - 0.5 * sigma_mo_m**2)
    noise_wn = np.exp(sigma_mo_wn * eps_wn - 0.5 * sigma_mo_wn**2)

    gerd_base = np.tile(BASELINE_MONTHLY_MEANS[0], N_YEARS) * annual_gerd * noise_gerd
    roseires_base = np.tile(BASELINE_MONTHLY_MEANS[1], N_YEARS) * annual_roseires * noise_roseires
    atbara_base = np.tile(ATBARA_MONTHLY_MEAN, N_YEARS) * annual_atbara * noise_atbara
    white_nile_base = np.tile(WHITE_NILE_MONTHLY_MEAN, N_YEARS) * annual_wn * noise_wn

    return {
        "gerd": gerd_base,
        "roseires": roseires_base,
        "atbara": atbara_base,
        "white_nile": white_nile_base,
    }


def _assemble_inflows(
    gerd: np.ndarray,
    roseires: np.ndarray,
    atbara: np.ndarray,
    white_nile: np.ndarray,
) -> np.ndarray:
    """Stack reservoir inflows into a strictly positive (3, 240) float64 array rounded to 4 decimals."""
    arr = np.vstack([gerd, roseires, white_nile + atbara])
    arr = np.maximum(arr, 1e-4)
    arr = np.round(arr, 4)
    return arr


def _apply_yearly_multipliers(
    base_components: dict[str, np.ndarray],
    window_specs: list[tuple[int, int, list[float], list[float]]],
) -> np.ndarray:
    """Apply per-year monsoon and White Nile multipliers over specified year windows.

    Each tuple in ``window_specs`` is ``(start_year_idx, end_year_idx_excl, monsoon_mults, wn_mults)``
    where year indices are 0-based (Year 1 = index 0, Year 6 = index 5).
    """
    gerd = base_components["gerd"].copy()
    roseires = base_components["roseires"].copy()
    atbara = base_components["atbara"].copy()
    white_nile = base_components["white_nile"].copy()

    for y_start, y_end, m_mults, wn_mults in window_specs:
        if len(m_mults) != (y_end - y_start) or len(wn_mults) != (y_end - y_start):
            raise ValueError("Multiplier lengths must match the window length in years.")
        for offset, y in enumerate(range(y_start, y_end)):
            sl = slice(y * 12, (y + 1) * 12)
            gerd[sl] *= m_mults[offset]
            roseires[sl] *= m_mults[offset]
            atbara[sl] *= m_mults[offset]
            white_nile[sl] *= wn_mults[offset]

    return _assemble_inflows(gerd, roseires, atbara, white_nile)


def _window_annual_mean(inflow_3x240: np.ndarray, start_month: int, end_month: int) -> float:
    """Compute annualized total basin inflow (BCM/yr) over inclusive [start_month, end_month]."""
    sl = slice(start_month, end_month + 1)
    n_months = end_month - start_month + 1
    total_bcm = float(np.sum(inflow_3x240[:, sl]))
    return total_bcm * (12.0 / n_months)


def _build_scenario_entry(
    name: str,
    description: str,
    inflow_3x240: np.ndarray,
    normal_3x240: np.ndarray,
    regime_bands: list[dict[str, Any]],
    drought_window: tuple[int, int],
) -> dict[str, Any]:
    """Assemble scenario dictionary with summary stats and regime band metadata."""
    annual_totals = np.sum(inflow_3x240, axis=0).reshape(N_YEARS, 12).sum(axis=1)
    annual_mean = float(np.mean(annual_totals))
    drought_mean = _window_annual_mean(inflow_3x240, drought_window[0], drought_window[1])

    stress_windows: list[dict[str, Any]] = []
    for band in regime_bands:
        s_m = int(band["start_month"])
        e_m = int(band["end_month"])
        win_mean = _window_annual_mean(inflow_3x240, s_m, e_m)
        norm_win_mean = _window_annual_mean(normal_3x240, s_m, e_m)
        pct_vs_normal = 100.0 * (win_mean - norm_win_mean) / norm_win_mean
        stress_windows.append(
            {
                "label": band["label"],
                "type": band["type"],
                "start_month": s_m,
                "end_month": e_m,
                "annual_mean_bcm": round(win_mean, 4),
                "normal_window_mean_bcm": round(norm_win_mean, 4),
                "pct_change_vs_normal": round(pct_vs_normal, 2),
            }
        )

    return {
        "name": name,
        "description": description,
        "inflow_bcm": inflow_3x240.tolist(),
        "annual_mean_bcm": round(annual_mean, 4),
        "drought_mean_bcm": round(drought_mean, 4),
        "annual_min_bcm": round(float(np.min(annual_totals)), 4),
        "annual_max_bcm": round(float(np.max(annual_totals)), 4),
        "annual_cv_pct": round(float(100.0 * np.std(annual_totals, ddof=1) / annual_mean), 2),
        "regime_bands": regime_bands,
        "stress_windows": stress_windows,
    }


def generate_scenarios_payload(seed: int = SEED) -> dict[str, Any]:
    """Generate the full JSON-serializable payload containing metadata and all 3 scenarios."""
    base = _generate_base_components(seed=seed)

    normal_arr = _assemble_inflows(
        base["gerd"], base["roseires"], base["atbara"], base["white_nile"]
    )

    # Mega-drought: Years 6-9 (0-based years 5..8, months 60..107)
    # ~47% reduction in Blue Nile / Roseires / Atbara monsoon
    # ~30% reduction in White Nile baseflow -> ~43% overall total basin drop
    mega_drought_arr = _apply_yearly_multipliers(
        base,
        window_specs=[
            (5, 9, [0.55, 0.51, 0.51, 0.55], [0.71, 0.69, 0.69, 0.71]),
        ],
    )

    # Whiplash:
    # - Years 4-6 (0-based 3..5, months 36..71): extreme floods (+35-42% surge)
    # - Years 7-10 (0-based 6..9, months 72..119): sudden severe drought (-38-42% drop)
    # - Years 15-16 (0-based 14..15, months 168..191): secondary flood pulse (+30%)
    # - Years 17-18 (0-based 16..17, months 192..215): dry dip (-20%)
    whiplash_arr = _apply_yearly_multipliers(
        base,
        window_specs=[
            (3, 6, [1.40, 1.48, 1.44], [1.18, 1.24, 1.21]),
            (6, 10, [0.58, 0.55, 0.55, 0.58], [0.75, 0.73, 0.73, 0.75]),
            (14, 16, [1.32, 1.36], [1.16, 1.18]),
            (16, 18, [0.78, 0.78], [0.86, 0.86]),
        ],
    )

    mega_drought_bands = [
        {
            "label": "4-Year Mega-Drought",
            "type": "drought",
            "start_month": 60,
            "end_month": 107,
        }
    ]

    whiplash_bands = [
        {
            "label": "Extreme Flood Surge",
            "type": "flood",
            "start_month": 36,
            "end_month": 71,
        },
        {
            "label": "Sudden Severe Drought",
            "type": "drought",
            "start_month": 72,
            "end_month": 119,
        },
        {
            "label": "Secondary Flood Pulse",
            "type": "flood",
            "start_month": 168,
            "end_month": 191,
        },
        {
            "label": "Late Dry Dip",
            "type": "drought",
            "start_month": 192,
            "end_month": 215,
        },
    ]

    payload: dict[str, Any] = {
        "metadata": {
            "seed": seed,
            "horizon_months": T,
            "start_ym": START_YM,
            "end_ym": END_YM,
            "months_labels": build_month_labels(START_YEAR, T),
            "reservoir_names": list(RESERVOIR_NAMES),
            "baseline_monthly_means_bcm": BASELINE_MONTHLY_MEANS.tolist(),
            "white_nile_baseflow_bcm_mo": WHITE_NILE_BASEFLOW_BCM_MO,
        },
        "scenarios": {
            "normal": _build_scenario_entry(
                name="Normal Climate Variability",
                description=(
                    "Baseline 20-year Eastern Nile hydrology with AR(1) inter-annual "
                    "monsoon persistence (rho=0.45, ~10-12% CV) and seasonal log-normal noise."
                ),
                inflow_3x240=normal_arr,
                normal_3x240=normal_arr,
                regime_bands=[],
                drought_window=(60, 107),
            ),
            "mega_drought": _build_scenario_entry(
                name="4-Year Mega-Drought",
                description=(
                    "Same stochastic baseline as Normal, hit by a severe 4-year consecutive "
                    "drought in Years 6-9 (2030-2033): ~47% drop in Ethiopian Highlands monsoon "
                    "and ~30% drop in White Nile baseflow (~43% total basin reduction)."
                ),
                inflow_3x240=mega_drought_arr,
                normal_3x240=normal_arr,
                regime_bands=mega_drought_bands,
                drought_window=(60, 107),
            ),
            "whiplash": _build_scenario_entry(
                name="Hydroclimate Whiplash",
                description=(
                    "Extreme multi-year wet-to-dry swings: Years 4-6 flood surge (+38%), "
                    "immediately followed by Years 7-10 severe drought (-39%), plus a "
                    "Years 15-16 flood pulse (+30%) and Years 17-18 dry dip (-20%)."
                ),
                inflow_3x240=whiplash_arr,
                normal_3x240=normal_arr,
                regime_bands=whiplash_bands,
                drought_window=(72, 119),
            ),
        },
    }
    return payload


def export_scenarios(path: str | Path = DEFAULT_INFLOWS_PATH, seed: int = SEED) -> dict[str, Any]:
    """Generate and write ``data/inflows.json`` and return the generated payload."""
    out_path = Path(path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = generate_scenarios_payload(seed=seed)
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    return payload


def _resolve_inflows_path(path: str | Path) -> Path:
    """Resolve inflows JSON path relative to CWD or repository root."""
    candidate = Path(path)
    if candidate.exists():
        return candidate
    repo_candidate = Path(__file__).resolve().parent.parent / candidate
    if repo_candidate.exists():
        return repo_candidate
    return candidate


def load_scenarios(path: str | Path = "data/inflows.json") -> dict[str, dict[str, Any]]:
    """Load scenarios from JSON with ``inflow_bcm`` converted to float64 ``np.ndarray`` of shape ``(3, 240)``.

    Returns
    -------
    dict[str, dict[str, Any]]
        Dictionary keyed by ``"normal"``, ``"mega_drought"``, ``"whiplash"``.
        Each entry preserves its metadata fields (``name``, ``description``,
        ``annual_mean_bcm``, ``drought_mean_bcm``, ``regime_bands``, etc.) and
        replaces ``inflow_bcm`` with an ``np.ndarray`` of shape ``(3, 240)``.
    """
    resolved = _resolve_inflows_path(path)
    with resolved.open("r", encoding="utf-8") as f:
        payload = json.load(f)

    scenarios: dict[str, dict[str, Any]] = {}
    for key, entry in payload["scenarios"].items():
        parsed = dict(entry)
        arr = np.asarray(entry["inflow_bcm"], dtype=np.float64)
        if arr.shape != (3, T):
            raise ValueError(f"Scenario '{key}' inflow shape {arr.shape} != (3, {T})")
        if not np.all(arr > 0.0):
            raise ValueError(f"Scenario '{key}' contains non-positive inflows.")
        parsed["inflow_bcm"] = arr
        scenarios[key] = parsed
    return scenarios


def print_summary(payload: dict[str, Any]) -> None:
    """Print detailed verification statistics for all generated scenarios."""
    meta = payload["metadata"]
    print(
        f"Generated Eastern Nile inflows | seed={meta['seed']} | "
        f"horizon={meta['horizon_months']} mo ({meta['start_ym']}..{meta['end_ym']})"
    )
    print("-" * 86)

    normal_arr = np.asarray(payload["scenarios"]["normal"]["inflow_bcm"], dtype=np.float64)
    normal_ann_mean = payload["scenarios"]["normal"]["annual_mean_bcm"]

    for key in SCENARIO_KEYS:
        sc = payload["scenarios"][key]
        arr = np.asarray(sc["inflow_bcm"], dtype=np.float64)
        res_means = np.sum(arr, axis=1) / N_YEARS
        min_val = float(np.min(arr))
        max_val = float(np.max(arr))
        strictly_pos = bool(np.all(arr > 0.0))

        print(f"[{key}] {sc['name']}")
        print(
            f"  20-yr Annual Mean : {sc['annual_mean_bcm']:6.2f} BCM/yr "
            f"(min yr={sc['annual_min_bcm']:5.2f}, max yr={sc['annual_max_bcm']:6.2f}, "
            f"CV={sc['annual_cv_pct']:5.2f}%)"
        )
        print(
            f"  By Reservoir Mean : GERD={res_means[0]:5.2f}, Roseires={res_means[1]:4.2f}, "
            f"AswanLat={res_means[2]:5.2f} BCM/yr | min_mo={min_val:.4f}, max_mo={max_val:.4f}, "
            f"strictly_positive={strictly_pos}"
        )

        if key == "normal":
            y6_9 = _window_annual_mean(arr, 60, 107)
            print(f"  Ref Window Yr 6-9 : {y6_9:6.2f} BCM/yr (drought_mean_bcm={sc['drought_mean_bcm']:.2f})")
        else:
            for sw in sc["stress_windows"]:
                s_m, e_m = sw["start_month"], sw["end_month"]
                pct_vs_20yr = 100.0 * (sw["annual_mean_bcm"] - normal_ann_mean) / normal_ann_mean
                # Also inspect Blue Nile / Roseires reduction during window
                gerd_pct = (
                    100.0
                    * (np.sum(arr[0, s_m : e_m + 1]) - np.sum(normal_arr[0, s_m : e_m + 1]))
                    / np.sum(normal_arr[0, s_m : e_m + 1])
                )
                print(
                    f"  Band [{s_m:3d}-{e_m:3d}] {sw['label']:<22s} ({sw['type']:<7s}): "
                    f"{sw['annual_mean_bcm']:6.2f} BCM/yr "
                    f"({sw['pct_change_vs_normal']:+6.2f}% vs normal window, "
                    f"{pct_vs_20yr:+6.2f}% vs normal 20yr, GERD {gerd_pct:+6.2f}%)"
                )
        print("-" * 86)


if __name__ == "__main__":
    generated = export_scenarios(DEFAULT_INFLOWS_PATH, seed=SEED)
    print_summary(generated)
    # Round-trip load verification
    loaded = load_scenarios(DEFAULT_INFLOWS_PATH)
    for k in SCENARIO_KEYS:
        assert loaded[k]["inflow_bcm"].shape == (3, T)
        assert loaded[k]["inflow_bcm"].dtype == np.float64
        assert np.all(loaded[k]["inflow_bcm"] > 0.0)
    print(f"Verified round-trip load_scenarios() -> {DEFAULT_INFLOWS_PATH} ({len(loaded)} scenarios OK)")
