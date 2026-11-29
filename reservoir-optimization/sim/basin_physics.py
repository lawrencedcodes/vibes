"""Deterministic 240-month (20-year) discrete-time physics engine for a 3-reservoir
Eastern Nile cascade:
  - Index 0: GERD-Class (Blue Nile)
  - Index 1: Roseires-Class (Midstream Sudan)
  - Index 2: High Aswan-Class (Downstream Egypt / Lake Nasser)
"""

from __future__ import annotations

from typing import Any, Callable, Sequence

import numpy as np

T: int = 240
N_RESERVOIRS: int = 3

DAYS_IN_MONTH: list[int] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
SEC_IN_MONTH: list[int] = [d * 86400 for d in DAYS_IN_MONTH]

# Monthly water demands (BCM/month, Jan..Dec)
# Midstream annual total = 10.0 BCM/yr; Downstream annual total = 55.5 BCM/yr
MIDSTREAM_DEMAND_MONTHLY: list[float] = [
    0.65, 0.65, 0.75, 0.85, 0.95, 1.05, 1.15, 1.10, 0.90, 0.75, 0.60, 0.60,
]
DOWNSTREAM_DEMAND_MONTHLY: list[float] = [
    3.2, 3.3, 4.1, 4.7, 5.5, 6.4, 6.8, 6.1, 4.8, 4.0, 3.4, 3.2,
]

# Exact reservoir physical specifications
RESERVOIRS: list[dict[str, Any]] = [
    {
        "index": 0,
        "id": "gerd",
        "name": "GERD-Class",
        "capacity_bcm": 74.0,
        "dead_pool_bcm": 14.8,
        "init_storage_bcm": 52.0,
        "max_power_mw": 5150.0,
        "eta": 0.90,
        "max_turb_q_m3s": 4300.0,
        "max_release_bcm_mo": 14.0,
        "min_release_bcm_mo": 0.5,
        "head_base_m": 55.0,
        "head_coeff_m": 85.0,
        "head_exp": 0.42,
        "area_coeff_km2": 1874.0,
        "area_exp": 0.78,
        "e_mm": [110, 115, 130, 125, 105, 70, 45, 40, 60, 85, 100, 105],
    },
    {
        "index": 1,
        "id": "roseires",
        "name": "Roseires-Class",
        "capacity_bcm": 7.4,
        "dead_pool_bcm": 0.9,
        "init_storage_bcm": 4.5,
        "max_power_mw": 280.0,
        "eta": 0.85,
        "max_turb_q_m3s": 850.0,
        "max_release_bcm_mo": 22.0,
        "min_release_bcm_mo": 0.2,
        "head_base_m": 24.0,
        "head_coeff_m": 26.0,
        "head_exp": 0.45,
        "area_coeff_km2": 627.0,
        "area_exp": 0.82,
        "e_mm": [175, 190, 225, 235, 220, 180, 135, 120, 145, 165, 165, 165],
    },
    {
        "index": 2,
        "id": "aswan",
        "name": "High Aswan-Class",
        "capacity_bcm": 162.0,
        "dead_pool_bcm": 31.6,
        "init_storage_bcm": 115.0,
        "max_power_mw": 2100.0,
        "eta": 0.88,
        "max_turb_q_m3s": 3600.0,
        "max_release_bcm_mo": 12.0,
        "min_release_bcm_mo": 0.5,
        "head_base_m": 32.0,
        "head_coeff_m": 44.0,
        "head_exp": 0.48,
        "area_coeff_km2": 6200.0,
        "area_exp": 0.85,
        "e_mm": [125, 150, 205, 255, 305, 335, 330, 310, 265, 210, 150, 120],
    },
]

RESERVOIR_BY_ID: dict[str, dict[str, Any]] = {r["id"]: r for r in RESERVOIRS}

# Tuple constants for fast inner-loop access
CAPACITY_BCM: tuple[float, float, float] = tuple(r["capacity_bcm"] for r in RESERVOIRS)  # type: ignore[assignment]
DEAD_POOL_BCM: tuple[float, float, float] = tuple(r["dead_pool_bcm"] for r in RESERVOIRS)  # type: ignore[assignment]
INIT_STORAGE_BCM: tuple[float, float, float] = tuple(r["init_storage_bcm"] for r in RESERVOIRS)  # type: ignore[assignment]
INIT_TOTAL_STORAGE_BCM: float = sum(INIT_STORAGE_BCM)
MAX_POWER_MW: tuple[float, float, float] = tuple(r["max_power_mw"] for r in RESERVOIRS)  # type: ignore[assignment]
ETA: tuple[float, float, float] = tuple(r["eta"] for r in RESERVOIRS)  # type: ignore[assignment]
MAX_TURB_Q_M3S: tuple[float, float, float] = tuple(r["max_turb_q_m3s"] for r in RESERVOIRS)  # type: ignore[assignment]
MAX_RELEASE_BCM_MO: tuple[float, float, float] = tuple(r["max_release_bcm_mo"] for r in RESERVOIRS)  # type: ignore[assignment]
MIN_RELEASE_BCM_MO: tuple[float, float, float] = tuple(r["min_release_bcm_mo"] for r in RESERVOIRS)  # type: ignore[assignment]

_HEAD_BASE: tuple[float, float, float] = tuple(r["head_base_m"] for r in RESERVOIRS)  # type: ignore[assignment]
_HEAD_COEFF: tuple[float, float, float] = tuple(r["head_coeff_m"] for r in RESERVOIRS)  # type: ignore[assignment]
_HEAD_EXP: tuple[float, float, float] = tuple(r["head_exp"] for r in RESERVOIRS)  # type: ignore[assignment]
_AREA_COEFF: tuple[float, float, float] = tuple(r["area_coeff_km2"] for r in RESERVOIRS)  # type: ignore[assignment]
_AREA_EXP: tuple[float, float, float] = tuple(r["area_exp"] for r in RESERVOIRS)  # type: ignore[assignment]
_EVAP_MM: tuple[tuple[float, ...], tuple[float, ...], tuple[float, ...]] = tuple(
    tuple(float(v) for v in r["e_mm"]) for r in RESERVOIRS
)  # type: ignore[assignment]
_INV_CAP: tuple[float, float, float] = (1.0 / 74.0, 1.0 / 7.4, 1.0 / 162.0)
_DAYS_TUPLE: tuple[float, ...] = tuple(float(d) for d in DAYS_IN_MONTH)
_SEC_TUPLE: tuple[float, ...] = tuple(float(s) for s in SEC_IN_MONTH)
_HOURS_TO_TWH: tuple[float, ...] = tuple(d * 24.0 / 1e6 for d in _DAYS_TUPLE)
_Q_FACTOR: tuple[float, ...] = tuple(1e9 / s for s in _SEC_TUPLE)
_EVAP_SCALE0: tuple[float, ...] = tuple(1874.0 * v * 1e-6 for v in _EVAP_MM[0])
_EVAP_SCALE1: tuple[float, ...] = tuple(627.0 * v * 1e-6 for v in _EVAP_MM[1])
_EVAP_SCALE2: tuple[float, ...] = tuple(6200.0 * v * 1e-6 for v in _EVAP_MM[2])
_PWR_COEFF: tuple[float, float, float] = tuple(e * 1000.0 * 9.81 / 1e6 for e in ETA)  # type: ignore[assignment]
_MID_DEMAND: tuple[float, ...] = tuple(MIDSTREAM_DEMAND_MONTHLY)
_DOWN_DEMAND: tuple[float, ...] = tuple(DOWNSTREAM_DEMAND_MONTHLY)


def head_m(reservoir_idx: int, storage_bcm: float) -> float:
    """Compute hydraulic head H_i(S) in meters."""
    s_pos = storage_bcm if storage_bcm > 0.0 else 0.0
    return _HEAD_BASE[reservoir_idx] + _HEAD_COEFF[reservoir_idx] * (
        (s_pos * _INV_CAP[reservoir_idx]) ** _HEAD_EXP[reservoir_idx]
    )


def area_km2(reservoir_idx: int, storage_bcm: float) -> float:
    """Compute reservoir surface area A_i(S) in km^2."""
    s_pos = storage_bcm if storage_bcm > 0.0 else 0.0
    return _AREA_COEFF[reservoir_idx] * (
        (s_pos * _INV_CAP[reservoir_idx]) ** _AREA_EXP[reservoir_idx]
    )


class StaticBaselinePolicy:
    """Uncoordinated status-quo baseline policy:
    - GERD (0): Fixed seasonal release schedule independent of downstream storage,
      scaling down linearly when GERD storage falls below 22.0 BCM toward an
      emergency floor of 0.5 BCM at dead pool (14.8 BCM).
    - Roseires (1): Fixed seasonal target storage rule curve, releasing excess
      above target (floored at 0.2 BCM).
    - High Aswan (2): Standard Operating Policy (SOP) — blindly requests 100% of
      monthly downstream irrigation demand regardless of storage level.
    """

    GERD_TARGET_RELEASE: tuple[float, ...] = (
        3.2, 3.2, 3.4, 3.6, 3.8, 4.2, 4.8, 5.2, 5.0, 4.5, 3.8, 3.4,
    )
    GERD_SCALE_THRESHOLD_BCM: float = 22.0
    GERD_DEAD_POOL_BCM: float = 14.8
    GERD_EMERGENCY_FLOOR_BCM: float = 0.5

    ROSEIRES_TARGET_STORAGE: tuple[float, ...] = (
        4.5, 4.0, 3.5, 3.0, 2.2, 2.0, 2.5, 4.0, 5.8, 6.2, 5.5, 5.0,
    )
    ROSEIRES_FLOOR_BCM: float = 0.2

    def __call__(
        self,
        storage_bcm: Sequence[float],
        month_idx: int,
        step_idx: int,
    ) -> tuple[float, float, float]:
        s0 = storage_bcm[0]
        s1 = storage_bcm[1]

        # 1. GERD: fixed seasonal release with linear drought taper below 22.0 BCM
        r0_target = self.GERD_TARGET_RELEASE[month_idx]
        if s0 >= self.GERD_SCALE_THRESHOLD_BCM:
            r0 = r0_target
        else:
            frac = (s0 - self.GERD_DEAD_POOL_BCM) / (
                self.GERD_SCALE_THRESHOLD_BCM - self.GERD_DEAD_POOL_BCM
            )
            if frac < 0.0:
                frac = 0.0
            r0 = self.GERD_EMERGENCY_FLOOR_BCM + frac * (
                r0_target - self.GERD_EMERGENCY_FLOOR_BCM
            )

        # 2. Roseires: release excess above seasonal target storage curve
        # Account for expected GERD upstream release and midstream demand so
        # Roseires tracks its seasonal target curve smoothly.
        r1_excess = (
            s1
            + r0
            - _MID_DEMAND[month_idx]
            - self.ROSEIRES_TARGET_STORAGE[month_idx]
        )
        r1 = r1_excess if r1_excess > self.ROSEIRES_FLOOR_BCM else self.ROSEIRES_FLOOR_BCM

        # 3. High Aswan: Standard Operating Policy (100% downstream demand)
        r2 = _DOWN_DEMAND[month_idx]

        return (r0, r1, r2)


PolicyFn = Callable[[Sequence[float], int, int], Sequence[float]]


def _extract_inflow_rows(inflows_3x240: Any) -> tuple[list[float], list[float], list[float], int]:
    """Convert a (3, T) array or nested sequence into 3 fast Python float lists."""
    if isinstance(inflows_3x240, np.ndarray):
        if inflows_3x240.ndim != 2 or inflows_3x240.shape[0] != 3:
            raise ValueError(f"Expected inflows shape (3, T), got {inflows_3x240.shape}")
        rows = inflows_3x240.tolist()
        return rows[0], rows[1], rows[2], inflows_3x240.shape[1]
    if len(inflows_3x240) != 3:
        raise ValueError(f"Expected 3 inflow rows, got {len(inflows_3x240)}")
    r0 = list(inflows_3x240[0])
    r1 = list(inflows_3x240[1])
    r2 = list(inflows_3x240[2])
    n_steps = len(r0)
    if len(r1) != n_steps or len(r2) != n_steps:
        raise ValueError("All 3 inflow rows must have identical length.")
    return r0, r1, r2, n_steps


def simulate(
    inflows_3x240: Any,
    policy_fn: PolicyFn,
    *,
    return_timeseries: bool = True,
) -> dict[str, Any]:
    """Run the exact discrete-time 3-reservoir Eastern Nile cascade simulation.

    Parameters
    ----------
    inflows_3x240:
        Array-like of shape ``(3, T)`` with monthly inflows (BCM/month).
    policy_fn:
        Callable ``policy_fn(S, m, t) -> (r0, r1, r2)`` returning requested
        releases (BCM/month) for the 3 reservoirs given start-of-month storage
        ``S``, month-of-year ``m = t % 12``, and step index ``t``.
    return_timeseries:
        If True (default), returns both full time-series numpy arrays and scalar
        summary metrics. If False, returns only scalar summary metrics (faster
        for multi-objective optimization loops; identical physics).
    """
    in0, in1, in2, n_steps = _extract_inflow_rows(inflows_3x240)

    # Local bindings for inner-loop speed (exact constants)
    cap0, cap1, cap2 = CAPACITY_BCM
    dp0, dp1, dp2 = DEAD_POOL_BCM
    dp1_half = 0.5 * dp1
    max_p0, max_p1, max_p2 = MAX_POWER_MW
    pwr_c0, pwr_c1, pwr_c2 = _PWR_COEFF
    max_q0, max_q1, max_q2 = MAX_TURB_Q_M3S
    max_r0, max_r1, max_r2 = MAX_RELEASE_BCM_MO
    min_r0, min_r1, min_r2 = MIN_RELEASE_BCM_MO
    inv_cap0, inv_cap1, inv_cap2 = _INV_CAP
    ev_sc0 = _EVAP_SCALE0
    ev_sc1 = _EVAP_SCALE1
    ev_sc2 = _EVAP_SCALE2
    mid_dem = _MID_DEMAND
    down_dem = _DOWN_DEMAND
    hrs_twh = _HOURS_TO_TWH
    q_fac = _Q_FACTOR

    # Current state S = (s0, s1, s2)
    s0, s1, s2 = INIT_STORAGE_BCM

    # Summary accumulators
    twh0 = 0.0
    twh1 = 0.0
    twh2 = 0.0
    evap_tot0 = 0.0
    evap_tot1 = 0.0
    evap_tot2 = 0.0
    dp_cnt0 = 0
    dp_cnt1 = 0
    dp_cnt2 = 0
    dp_any_months = 0
    irr_def_tot = 0.0
    irr_dem_tot = 0.0
    peak_def_pct = 0.0
    mid_def_tot = 0.0
    mid_dem_tot = 0.0
    max_mass_err = 0.0

    # Optional time-series buffers
    if return_timeseries:
        ts_s_start0 = [0.0] * n_steps
        ts_s_start1 = [0.0] * n_steps
        ts_s_start2 = [0.0] * n_steps
        ts_s0 = [0.0] * n_steps
        ts_s1 = [0.0] * n_steps
        ts_s2 = [0.0] * n_steps
        ts_r0 = [0.0] * n_steps
        ts_r1 = [0.0] * n_steps
        ts_r2 = [0.0] * n_steps
        ts_sp0 = [0.0] * n_steps
        ts_sp1 = [0.0] * n_steps
        ts_sp2 = [0.0] * n_steps
        ts_ev0 = [0.0] * n_steps
        ts_ev1 = [0.0] * n_steps
        ts_ev2 = [0.0] * n_steps
        ts_offtake = [0.0] * n_steps
        ts_mid_def = [0.0] * n_steps
        ts_p0 = [0.0] * n_steps
        ts_p1 = [0.0] * n_steps
        ts_p2 = [0.0] * n_steps
        ts_e0 = [0.0] * n_steps
        ts_e1 = [0.0] * n_steps
        ts_e2 = [0.0] * n_steps
        ts_dp0 = [0] * n_steps
        ts_dp1 = [0] * n_steps
        ts_dp2 = [0] * n_steps
        ts_irr_del = [0.0] * n_steps
        ts_irr_def = [0.0] * n_steps
        ts_err0 = [0.0] * n_steps
        ts_err1 = [0.0] * n_steps
        ts_err2 = [0.0] * n_steps

    m = 0
    for t in range(n_steps):
        hours_to_twh = hrs_twh[m]
        q_factor = q_fac[m]

        req0, req1, req2 = policy_fn((s0, s1, s2), m, t)

        # ---------------- Reservoir 0: GERD-Class ----------------
        i0 = in0[t]
        ev0_raw = ((s0 * inv_cap0) ** 0.78) * ev_sc0[m] if s0 > 0.0 else 0.0
        in_plus_s0 = s0 + i0
        ev0 = ev0_raw if ev0_raw < in_plus_s0 else in_plus_s0
        avail0 = in_plus_s0 - ev0

        phys_cap0 = (avail0 - dp0 if avail0 > dp0 else 0.0) + (
            min_r0 if avail0 >= min_r0 else avail0
        )
        r0 = req0
        if r0 > max_r0:
            r0 = max_r0
        if r0 > phys_cap0:
            r0 = phys_cap0
        if r0 > avail0:
            r0 = avail0
        if r0 < 0.0:
            r0 = 0.0

        s_tent0 = avail0 - r0
        if s_tent0 > cap0:
            sp0 = s_tent0 - cap0
            sn0 = cap0
        else:
            sp0 = 0.0
            sn0 = s_tent0

        err0 = abs((sn0 - s0) - (i0 - ev0 - r0 - sp0))
        if err0 > max_mass_err:
            max_mass_err = err0

        if s0 < dp0 or sn0 < dp0:
            dpf0 = 1
            p0 = 0.0
            e0 = 0.0
            dp_cnt0 += 1
        else:
            dpf0 = 0
            q_t0 = r0 * q_factor
            if q_t0 > max_q0:
                q_t0 = max_q0
            h0 = 55.0 + 85.0 * (((0.5 * (s0 + sn0)) * inv_cap0) ** 0.42)
            p0 = pwr_c0 * q_t0 * h0
            if p0 > max_p0:
                p0 = max_p0
            e0 = p0 * hours_to_twh
            twh0 += e0

        evap_tot0 += ev0

        # ---------------- Reservoir 1: Roseires-Class ----------------
        q_up1 = r0 + sp0
        i1 = in1[t]
        ev1_raw = ((s1 * inv_cap1) ** 0.82) * ev_sc1[m] if s1 > 0.0 else 0.0
        in_plus_s1 = s1 + i1 + q_up1
        ev1 = ev1_raw if ev1_raw < in_plus_s1 else in_plus_s1
        avail_pre1 = in_plus_s1 - ev1

        md = mid_dem[m]
        mid_dem_tot += md
        max_offtake = avail_pre1 - dp1_half
        if max_offtake < 0.0:
            max_offtake = 0.0
        offtake = md if md < max_offtake else max_offtake
        mid_def = md - offtake
        mid_def_tot += mid_def
        avail1 = avail_pre1 - offtake

        phys_cap1 = (avail1 - dp1 if avail1 > dp1 else 0.0) + (
            min_r1 if avail1 >= min_r1 else avail1
        )
        r1 = req1
        if r1 > max_r1:
            r1 = max_r1
        if r1 > phys_cap1:
            r1 = phys_cap1
        if r1 > avail1:
            r1 = avail1
        if r1 < 0.0:
            r1 = 0.0

        s_tent1 = avail1 - r1
        if s_tent1 > cap1:
            sp1 = s_tent1 - cap1
            sn1 = cap1
        else:
            sp1 = 0.0
            sn1 = s_tent1

        err1 = abs((sn1 - s1) - (i1 + q_up1 - ev1 - offtake - r1 - sp1))
        if err1 > max_mass_err:
            max_mass_err = err1

        if s1 < dp1 or sn1 < dp1:
            dpf1 = 1
            p1 = 0.0
            e1 = 0.0
            dp_cnt1 += 1
        else:
            dpf1 = 0
            q_t1 = r1 * q_factor
            if q_t1 > max_q1:
                q_t1 = max_q1
            h1 = 24.0 + 26.0 * (((0.5 * (s1 + sn1)) * inv_cap1) ** 0.45)
            p1 = pwr_c1 * q_t1 * h1
            if p1 > max_p1:
                p1 = max_p1
            e1 = p1 * hours_to_twh
            twh1 += e1

        evap_tot1 += ev1

        # ---------------- Reservoir 2: High Aswan-Class ----------------
        q_up2 = r1 + sp1
        i2 = in2[t]
        ev2_raw = ((s2 * inv_cap2) ** 0.85) * ev_sc2[m] if s2 > 0.0 else 0.0
        in_plus_s2 = s2 + i2 + q_up2
        ev2 = ev2_raw if ev2_raw < in_plus_s2 else in_plus_s2
        avail2 = in_plus_s2 - ev2

        phys_cap2 = (avail2 - dp2 if avail2 > dp2 else 0.0) + (
            min_r2 if avail2 >= min_r2 else avail2
        )
        r2 = req2
        if r2 > max_r2:
            r2 = max_r2
        if r2 > phys_cap2:
            r2 = phys_cap2
        if r2 > avail2:
            r2 = avail2
        if r2 < 0.0:
            r2 = 0.0

        s_tent2 = avail2 - r2
        if s_tent2 > cap2:
            sp2 = s_tent2 - cap2
            sn2 = cap2
        else:
            sp2 = 0.0
            sn2 = s_tent2

        err2 = abs((sn2 - s2) - (i2 + q_up2 - ev2 - r2 - sp2))
        if err2 > max_mass_err:
            max_mass_err = err2

        if s2 < dp2 or sn2 < dp2:
            dpf2 = 1
            p2 = 0.0
            e2 = 0.0
            dp_cnt2 += 1
        else:
            dpf2 = 0
            q_t2 = r2 * q_factor
            if q_t2 > max_q2:
                q_t2 = max_q2
            h2 = 32.0 + 44.0 * (((0.5 * (s2 + sn2)) * inv_cap2) ** 0.48)
            p2 = pwr_c2 * q_t2 * h2
            if p2 > max_p2:
                p2 = max_p2
            e2 = p2 * hours_to_twh
            twh2 += e2

        evap_tot2 += ev2

        if dpf0 or dpf1 or dpf2:
            dp_any_months += 1

        # Downstream irrigation accounting at High Aswan (i == 2)
        dd = down_dem[m]
        irr_dem_tot += dd
        if r2 >= dd:
            irr_del = dd
            irr_def = 0.0
        else:
            irr_del = r2
            irr_def = dd - r2
            irr_def_tot += irr_def
            def_pct_m = 100.0 * irr_def / dd
            if def_pct_m > peak_def_pct:
                peak_def_pct = def_pct_m

        if return_timeseries:
            ts_s_start0[t] = s0
            ts_s_start1[t] = s1
            ts_s_start2[t] = s2
            ts_s0[t] = sn0
            ts_s1[t] = sn1
            ts_s2[t] = sn2
            ts_r0[t] = r0
            ts_r1[t] = r1
            ts_r2[t] = r2
            ts_sp0[t] = sp0
            ts_sp1[t] = sp1
            ts_sp2[t] = sp2
            ts_ev0[t] = ev0
            ts_ev1[t] = ev1
            ts_ev2[t] = ev2
            ts_offtake[t] = offtake
            ts_mid_def[t] = mid_def
            ts_p0[t] = p0
            ts_p1[t] = p1
            ts_p2[t] = p2
            ts_e0[t] = e0
            ts_e1[t] = e1
            ts_e2[t] = e2
            ts_dp0[t] = dpf0
            ts_dp1[t] = dpf1
            ts_dp2[t] = dpf2
            ts_irr_del[t] = irr_del
            ts_irr_def[t] = irr_def
            ts_err0[t] = err0
            ts_err1[t] = err1
            ts_err2[t] = err2

        s0, s1, s2 = sn0, sn1, sn2
        m += 1
        if m == 12:
            m = 0

    total_twh = twh0 + twh1 + twh2
    total_evap = evap_tot0 + evap_tot1 + evap_tot2
    irr_def_pct = (100.0 * irr_def_tot / irr_dem_tot) if irr_dem_tot > 0.0 else 0.0
    mid_def_pct = (100.0 * mid_def_tot / mid_dem_tot) if mid_dem_tot > 0.0 else 0.0
    term_by_res = [s0, s1, s2]
    term_total = s0 + s1 + s2

    summary: dict[str, Any] = {
        "total_twh": total_twh,
        "twh_by_reservoir": [twh0, twh1, twh2],
        "total_irrigation_deficit_bcm": irr_def_tot,
        "irrigation_deficit_pct": irr_def_pct,
        "total_evap_bcm": total_evap,
        "evap_by_reservoir": [evap_tot0, evap_tot1, evap_tot2],
        "dead_pool_months": dp_any_months,
        "dead_pool_reservoir_months": dp_cnt0 + dp_cnt1 + dp_cnt2,
        "dead_pool_by_reservoir": [dp_cnt0, dp_cnt1, dp_cnt2],
        "max_mass_error_bcm": max_mass_err,
        "terminal_storage_bcm": term_total,
        "terminal_storage_by_reservoir": term_by_res,
        "peak_monthly_deficit_pct": peak_def_pct,
        "midstream_deficit_pct": mid_def_pct,
        "total_midstream_deficit_bcm": mid_def_tot,
    }

    if not return_timeseries:
        summary["irrigation_deficit_bcm"] = irr_def_tot
        return summary

    result: dict[str, Any] = {
        # Time-series arrays
        "init_storage_bcm": np.array(INIT_STORAGE_BCM, dtype=np.float64),
        "storage_start_bcm": np.array([ts_s_start0, ts_s_start1, ts_s_start2], dtype=np.float64),
        "storage_bcm": np.array([ts_s0, ts_s1, ts_s2], dtype=np.float64),
        "release_bcm": np.array([ts_r0, ts_r1, ts_r2], dtype=np.float64),
        "spill_bcm": np.array([ts_sp0, ts_sp1, ts_sp2], dtype=np.float64),
        "evap_bcm": np.array([ts_ev0, ts_ev1, ts_ev2], dtype=np.float64),
        "offtake_bcm": np.array(ts_offtake, dtype=np.float64),
        "midstream_deficit_bcm": np.array(ts_mid_def, dtype=np.float64),
        "power_mw": np.array([ts_p0, ts_p1, ts_p2], dtype=np.float64),
        "energy_twh": np.array([ts_e0, ts_e1, ts_e2], dtype=np.float64),
        "dead_pool_flag": np.array([ts_dp0, ts_dp1, ts_dp2], dtype=np.int32),
        "irrigation_delivered_bcm": np.array(ts_irr_del, dtype=np.float64),
        "irrigation_deficit_bcm": np.array(ts_irr_def, dtype=np.float64),
        "mass_error_bcm": np.array([ts_err0, ts_err1, ts_err2], dtype=np.float64),
        # Nested summary dict (includes scalar irrigation_deficit_bcm)
        "summary": {**summary, "irrigation_deficit_bcm": irr_def_tot},
        # Top-level summary metrics
        **summary,
    }
    return result
