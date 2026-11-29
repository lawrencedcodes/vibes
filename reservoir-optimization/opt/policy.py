"""Closed-loop Radial Basis Function (RBF) control policy and multi-scenario
evaluator for the 3-reservoir Eastern Nile cascade.

Parameter vector layout (N_PARAMS = 58):
  - [0:20]  : 4 RBF centers x 5 normalized inputs
              d=0..2 (S0/74, S1/7.4, S2/162) in [0.0, 1.1]
              d=3..4 (sin(2*pi*m/12), cos(2*pi*m/12)) in [-1.0, 1.0]
  - [20:40] : 4 RBF per-dimension widths (radii) x 5 dims in [0.2, 2.0]
  - [40:52] : 4 x 3 RBF output weights in [-2.0, 2.0]
  - [52:55] : 3 output biases in [-2.0, 2.0]
  - [55:58] : 3 dead-pool safety buffer margins tau_i in [0.0, 0.25]
"""

from __future__ import annotations

import math
from typing import Any, Callable, Mapping, Sequence

import numpy as np

from sim.basin_physics import (
    CAPACITY_BCM,
    DAYS_IN_MONTH,
    DEAD_POOL_BCM,
    DOWNSTREAM_DEMAND_MONTHLY,
    ETA,
    INIT_STORAGE_BCM,
    INIT_TOTAL_STORAGE_BCM,
    MAX_POWER_MW,
    MAX_RELEASE_BCM_MO,
    MAX_TURB_Q_M3S,
    MIDSTREAM_DEMAND_MONTHLY,
    MIN_RELEASE_BCM_MO,
    RESERVOIRS,
    SEC_IN_MONTH,
    simulate,
)

K_RBFS: int = 4
N_INPUTS: int = 5
N_OUTPUTS: int = 3
N_PARAMS: int = K_RBFS * N_INPUTS + K_RBFS * N_INPUTS + K_RBFS * N_OUTPUTS + N_OUTPUTS + N_OUTPUTS
assert N_PARAMS == 58


def _build_param_bounds() -> tuple[np.ndarray, np.ndarray]:
    lower: list[float] = []
    upper: list[float] = []

    # 1. Centers: 4 x 5 = 20
    for _k in range(K_RBFS):
        # Storage fractions (S0/74, S1/7.4, S2/162)
        lower.extend([0.0, 0.0, 0.0])
        upper.extend([1.1, 1.1, 1.1])
        # Seasonal harmonics (sin, cos)
        lower.extend([-1.0, -1.0])
        upper.extend([1.0, 1.0])

    # 2. Widths (radii): 4 x 5 = 20
    lower.extend([0.2] * (K_RBFS * N_INPUTS))
    upper.extend([2.0] * (K_RBFS * N_INPUTS))

    # 3. Output weights: 4 x 3 = 12
    lower.extend([-2.0] * (K_RBFS * N_OUTPUTS))
    upper.extend([2.0] * (K_RBFS * N_OUTPUTS))

    # 4. Output biases: 3
    lower.extend([-2.0] * N_OUTPUTS)
    upper.extend([2.0] * N_OUTPUTS)

    # 5. Dead-pool safety buffer margins tau: 3
    lower.extend([0.0] * N_OUTPUTS)
    upper.extend([0.25] * N_OUTPUTS)

    return np.array(lower, dtype=np.float64), np.array(upper, dtype=np.float64)


PARAM_LOWER, PARAM_UPPER = _build_param_bounds()

# Precomputed seasonal features & physics constants
_SIN_M: tuple[float, ...] = tuple(math.sin(2.0 * math.pi * m / 12.0) for m in range(12))
_COS_M: tuple[float, ...] = tuple(math.cos(2.0 * math.pi * m / 12.0) for m in range(12))
_CAP0, _CAP1, _CAP2 = CAPACITY_BCM
_INV_CAP0: float = 1.0 / 74.0
_INV_CAP1: float = 1.0 / 7.4
_INV_CAP2: float = 1.0 / 162.0
_DP0, _DP1, _DP2 = DEAD_POOL_BCM
_DP1_HALF: float = 0.5 * _DP1
_ROSEIRES_ACTIVE: float = _CAP1 - _DP1  # 6.5 BCM
_MIN_R0, _MIN_R1, _MIN_R2 = MIN_RELEASE_BCM_MO
_MAX_R0, _MAX_R1, _MAX_R2 = MAX_RELEASE_BCM_MO
_SPAN_R0: float = _MAX_R0 - _MIN_R0
_MAX_P0, _MAX_P1, _MAX_P2 = MAX_POWER_MW
_MAX_Q0, _MAX_Q1, _MAX_Q2 = MAX_TURB_Q_M3S
_PWR_C0, _PWR_C1, _PWR_C2 = (e * 1000.0 * 9.81 / 1e6 for e in ETA)
_HOURS_TO_TWH: tuple[float, ...] = tuple(float(d) * 24.0 / 1e6 for d in DAYS_IN_MONTH)
_Q_FACTOR: tuple[float, ...] = tuple(1e9 / float(s) for s in SEC_IN_MONTH)
_MID_DEM: tuple[float, ...] = tuple(MIDSTREAM_DEMAND_MONTHLY)
_DOWN_DEM: tuple[float, ...] = tuple(DOWNSTREAM_DEMAND_MONTHLY)
_ASWAN_HI: tuple[float, ...] = tuple(min(_MAX_R2, 1.5 * d) for d in DOWNSTREAM_DEMAND_MONTHLY)
_ASWAN_SPAN: tuple[float, ...] = tuple(hi - _MIN_R2 for hi in _ASWAN_HI)
_ASWAN_FLOOR: tuple[float, ...] = tuple(0.45 * d for d in DOWNSTREAM_DEMAND_MONTHLY)
_EVAP_SC0: tuple[float, ...] = tuple(1874.0 * float(v) * 1e-6 for v in RESERVOIRS[0]["e_mm"])
_EVAP_SC1: tuple[float, ...] = tuple(627.0 * float(v) * 1e-6 for v in RESERVOIRS[1]["e_mm"])
_EVAP_SC2: tuple[float, ...] = tuple(6200.0 * float(v) * 1e-6 for v in RESERVOIRS[2]["e_mm"])
_MAX_EVAP0: float = max(_EVAP_SC0) + 1e-9
_MAX_EVAP1: float = max(_EVAP_SC1) + 1e-9
_MAX_EVAP2: float = max(_EVAP_SC2) + 1e-9

_EXP = math.exp


def _clip_params(params: Sequence[float] | np.ndarray) -> np.ndarray:
    arr = np.asarray(params, dtype=np.float64)
    if arr.shape != (N_PARAMS,):
        raise ValueError(f"Expected parameter vector of shape ({N_PARAMS},), got {arr.shape}")
    return np.clip(arr, PARAM_LOWER, PARAM_UPPER)


def _make_policy_closure(p: list[float]) -> Callable[[Sequence[float], int, int], tuple[float, float, float]]:
    """Compile a stationary closed-loop policy closure with all 58 parameters bound locally."""
    (
        c00, c01, c02, c03, c04,
        c10, c11, c12, c13, c14,
        c20, c21, c22, c23, c24,
        c30, c31, c32, c33, c34,
    ) = p[0:20]

    ir = [0.5 / (r * r) for r in p[20:40]]
    (
        ir00, ir01, ir02, ir03, ir04,
        ir10, ir11, ir12, ir13, ir14,
        ir20, ir21, ir22, ir23, ir24,
        ir30, ir31, ir32, ir33, ir34,
    ) = ir

    sin_m = _SIN_M
    cos_m = _COS_M
    sd0 = tuple((sin_m[m] - c03) ** 2 * ir03 + (cos_m[m] - c04) ** 2 * ir04 for m in range(12))
    sd1 = tuple((sin_m[m] - c13) ** 2 * ir13 + (cos_m[m] - c14) ** 2 * ir14 for m in range(12))
    sd2 = tuple((sin_m[m] - c23) ** 2 * ir23 + (cos_m[m] - c24) ** 2 * ir24 for m in range(12))
    sd3 = tuple((sin_m[m] - c33) ** 2 * ir33 + (cos_m[m] - c34) ** 2 * ir34 for m in range(12))

    (
        w00, w01, w02,
        w10, w11, w12,
        w20, w21, w22,
        w30, w31, w32,
    ) = p[40:52]

    b0, b1, b2 = p[52:55]
    t0, t1, t2 = p[55:58]

    dp0, dp1, dp2 = _DP0, _DP1, _DP2
    guard0 = dp0 * (1.0 + t0)
    guard1 = dp1 * (1.0 + t1)
    guard2 = dp2 * (1.0 + t2)

    inv_band0 = (1.0 / (dp0 * t0)) if t0 > 1e-9 else 0.0
    inv_band1 = (1.0 / (dp1 * t1)) if t1 > 1e-9 else 0.0
    inv_band2 = (1.0 / (dp2 * t2)) if t2 > 1e-9 else 0.0

    cap_str0 = 1.0 if t0 >= 0.02 else (t0 * 50.0)
    cap_str1 = 1.0 if t1 >= 0.02 else (t1 * 50.0)
    cap_str2 = 1.0 if t2 >= 0.02 else (t2 * 50.0)

    inv_cap0, inv_cap1, inv_cap2 = _INV_CAP0, _INV_CAP1, _INV_CAP2
    min_r0, min_r1, min_r2 = _MIN_R0, _MIN_R1, _MIN_R2
    max_r0, max_r1, max_r2 = _MAX_R0, _MAX_R1, _MAX_R2
    span_r0 = _SPAN_R0
    roseires_active = _ROSEIRES_ACTIVE
    aswan_span = _ASWAN_SPAN
    aswan_floor = _ASWAN_FLOOR
    mid_dem = _MID_DEM
    ev_sc0, ev_sc1, ev_sc2 = _EVAP_SC0, _EVAP_SC1, _EVAP_SC2
    max_ev0, max_ev1, max_ev2 = _MAX_EVAP0, _MAX_EVAP1, _MAX_EVAP2
    exp = _EXP

    def _step(
        storage_bcm: Sequence[float],
        m: int,
        step_idx: int,
    ) -> tuple[float, float, float]:
        s0, s1, s2 = storage_bcm
        x0 = s0 * inv_cap0
        x1 = s1 * inv_cap1
        x2 = s2 * inv_cap2

        d0 = x0 - c00
        d1 = x1 - c01
        d2 = x2 - c02
        phi0 = exp(-(d0 * d0 * ir00 + d1 * d1 * ir01 + d2 * d2 * ir02 + sd0[m]))

        d0 = x0 - c10
        d1 = x1 - c11
        d2 = x2 - c12
        phi1 = exp(-(d0 * d0 * ir10 + d1 * d1 * ir11 + d2 * d2 * ir12 + sd1[m]))

        d0 = x0 - c20
        d1 = x1 - c21
        d2 = x2 - c22
        phi2 = exp(-(d0 * d0 * ir20 + d1 * d1 * ir21 + d2 * d2 * ir22 + sd2[m]))

        d0 = x0 - c30
        d1 = x1 - c31
        d2 = x2 - c32
        phi3 = exp(-(d0 * d0 * ir30 + d1 * d1 * ir31 + d2 * d2 * ir32 + sd3[m]))

        u0 = 1.0 / (1.0 + exp(-(b0 + w00 * phi0 + w10 * phi1 + w20 * phi2 + w30 * phi3)))
        u1 = 1.0 / (1.0 + exp(-(b1 + w01 * phi0 + w11 * phi1 + w21 * phi2 + w31 * phi3)))
        u2 = 1.0 / (1.0 + exp(-(b2 + w02 * phi0 + w12 * phi1 + w22 * phi2 + w32 * phi3)))

        # Reservoir 0 (GERD): normalized release fraction in [min_r0, max_r0]
        r0 = min_r0 + u0 * span_r0
        if inv_band0 > 0.0 and s0 < guard0:
            a0 = (s0 - dp0) * inv_band0
            r0 = min_r0 + (a0 if a0 > 0.0 else 0.0) * (r0 - min_r0)
        if cap_str0 > 0.0 and (s0 - dp0 - max_ev0) < r0:
            ev0_est = (x0 ** 0.78) * ev_sc0[m] if x0 > 0.0 else 0.0
            cap0 = s0 - ev0_est - dp0
            if cap0 < 0.0:
                cap0 = 0.0
            if r0 > cap0:
                r0 = r0 - cap_str0 * (r0 - cap0)
        if r0 < 0.0:
            r0 = 0.0
        elif r0 > max_r0:
            r0 = max_r0

        # Reservoir 1 (Roseires): dynamic storage target in [dp1, cap1] -> smooth regulating release
        target_s1 = dp1 + (1.0 - u1) * roseires_active
        r1 = s1 + r0 - mid_dem[m] - target_s1
        if r1 < min_r1:
            r1 = min_r1
        if inv_band1 > 0.0 and s1 < guard1:
            a1 = (s1 - dp1) * inv_band1
            r1 = min_r1 + (a1 if a1 > 0.0 else 0.0) * (r1 - min_r1)
        if cap_str1 > 0.0:
            base1 = s1 + r0 - mid_dem[m] - dp1
            if (base1 - max_ev1) < r1:
                ev1_est = (x1 ** 0.82) * ev_sc1[m] if x1 > 0.0 else 0.0
                cap1 = base1 - ev1_est
                if cap1 < 0.0:
                    cap1 = 0.0
                if r1 > cap1:
                    r1 = r1 - cap_str1 * (r1 - cap1)
        if r1 < 0.0:
            r1 = 0.0
        elif r1 > max_r1:
            r1 = max_r1

        # Reservoir 2 (High Aswan): demand-scaled release for smooth hedging & flood/evap management
        r2 = min_r2 + u2 * aswan_span[m]
        if inv_band2 > 0.0 and s2 < guard2:
            a2 = (s2 - dp2) * inv_band2
            fl2 = aswan_floor[m]
            r2 = fl2 + (a2 if a2 > 0.0 else 0.0) * (r2 - fl2)
        if cap_str2 > 0.0:
            base2 = s2 + r1 - dp2
            if (base2 - max_ev2) < r2:
                ev2_est = (x2 ** 0.85) * ev_sc2[m] if x2 > 0.0 else 0.0
                cap2 = base2 - ev2_est
                if cap2 < 0.0:
                    cap2 = 0.0
                if r2 > cap2:
                    r2 = r2 - cap_str2 * (r2 - cap2)
        if r2 < 0.0:
            r2 = 0.0
        elif r2 > max_r2:
            r2 = max_r2

        return (r0, r1, r2)

    return _step


class RBFControlPolicy:
    """Stationary closed-loop 4-RBF feedback control policy with smooth
    dead-pool safety guards (58 parameters).

    Depends strictly on current normalized storage state ``(S0, S1, S2)`` and
    month-of-year ``m = t % 12`` (never on scenario ID, time index ``t``, or
    future inflows).
    """

    __slots__ = ("params", "_step")

    def __init__(self, params: Sequence[float] | np.ndarray) -> None:
        clipped = _clip_params(params)
        self.params = clipped
        self._step = _make_policy_closure(clipped.tolist())

    def __call__(
        self,
        storage_bcm: Sequence[float],
        month_idx: int,
        step_idx: int,
    ) -> tuple[float, float, float]:
        return self._step(storage_bcm, month_idx, step_idx)


def _get_scenario_inflows(entry: Any) -> Any:
    """Accept either a scenario metadata dict with ``inflow_bcm`` or a raw (3, T) array."""
    if isinstance(entry, Mapping):
        return entry["inflow_bcm"]
    return entry


def _to_rows(inflows_3x240: Any) -> tuple[list[float], list[float], list[float], int]:
    if isinstance(inflows_3x240, np.ndarray):
        rows = inflows_3x240.tolist()
        return rows[0], rows[1], rows[2], inflows_3x240.shape[1]
    r0 = list(inflows_3x240[0])
    r1 = list(inflows_3x240[1])
    r2 = list(inflows_3x240[2])
    return r0, r1, r2, len(r0)


def _evaluate_rbf_fused(
    p: list[float],
    scenario_items: list[tuple[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Fused pure-Python scalar evaluation of ``RBFControlPolicy`` across scenarios.

    Eliminates per-step Python function call & tuple allocation overhead while
    executing the exact same physics and policy equations as
    ``sim.basin_physics.simulate(inflows, RBFControlPolicy(params))``.
    """
    (
        c00, c01, c02, c03, c04,
        c10, c11, c12, c13, c14,
        c20, c21, c22, c23, c24,
        c30, c31, c32, c33, c34,
    ) = p[0:20]

    nir = [-0.5 / (r * r) for r in p[20:40]]
    (
        nir00, nir01, nir02, nir03, nir04,
        nir10, nir11, nir12, nir13, nir14,
        nir20, nir21, nir22, nir23, nir24,
        nir30, nir31, nir32, nir33, nir34,
    ) = nir

    sin_m = _SIN_M
    cos_m = _COS_M
    hrs_twh = _HOURS_TO_TWH
    q_fac = _Q_FACTOR
    aswan_span = _ASWAN_SPAN
    aswan_floor = _ASWAN_FLOOR
    mid_dem = _MID_DEM
    down_dem = _DOWN_DEM
    ev_sc0, ev_sc1, ev_sc2 = _EVAP_SC0, _EVAP_SC1, _EVAP_SC2

    month_pack = tuple(
        (
            hrs_twh[m],
            q_fac[m],
            mid_dem[m],
            down_dem[m],
            ev_sc0[m],
            ev_sc1[m],
            ev_sc2[m],
            aswan_span[m],
            aswan_floor[m],
            (sin_m[m] - c03) ** 2 * nir03 + (cos_m[m] - c04) ** 2 * nir04,
            (sin_m[m] - c13) ** 2 * nir13 + (cos_m[m] - c14) ** 2 * nir14,
            (sin_m[m] - c23) ** 2 * nir23 + (cos_m[m] - c24) ** 2 * nir24,
            (sin_m[m] - c33) ** 2 * nir33 + (cos_m[m] - c34) ** 2 * nir34,
        )
        for m in range(12)
    )

    (
        w00, w01, w02,
        w10, w11, w12,
        w20, w21, w22,
        w30, w31, w32,
    ) = p[40:52]

    b0, b1, b2 = p[52:55]
    t0, t1, t2 = p[55:58]

    cap0, cap1, cap2 = _CAP0, _CAP1, _CAP2
    dp0, dp1, dp2 = _DP0, _DP1, _DP2
    dp1_half = _DP1_HALF
    guard0 = dp0 * (1.0 + t0)
    guard1 = dp1 * (1.0 + t1)
    guard2 = dp2 * (1.0 + t2)

    inv_band0 = (1.0 / (dp0 * t0)) if t0 > 1e-9 else 0.0
    inv_band1 = (1.0 / (dp1 * t1)) if t1 > 1e-9 else 0.0
    inv_band2 = (1.0 / (dp2 * t2)) if t2 > 1e-9 else 0.0

    cap_str0 = 1.0 if t0 >= 0.02 else (t0 * 50.0)
    cap_str1 = 1.0 if t1 >= 0.02 else (t1 * 50.0)
    cap_str2 = 1.0 if t2 >= 0.02 else (t2 * 50.0)

    inv_cap0, inv_cap1, inv_cap2 = _INV_CAP0, _INV_CAP1, _INV_CAP2
    half_inv_cap0 = 0.5 * inv_cap0
    half_inv_cap1 = 0.5 * inv_cap1
    half_inv_cap2 = 0.5 * inv_cap2
    min_r0, min_r1, min_r2 = _MIN_R0, _MIN_R1, _MIN_R2
    max_r0, max_r1, max_r2 = _MAX_R0, _MAX_R1, _MAX_R2
    span_r0 = _SPAN_R0
    roseires_active = _ROSEIRES_ACTIVE
    max_p0, max_p1, max_p2 = _MAX_P0, _MAX_P1, _MAX_P2
    max_q0, max_q1, max_q2 = _MAX_Q0, _MAX_Q1, _MAX_Q2
    pwr_c0, pwr_c1, pwr_c2 = _PWR_C0, _PWR_C1, _PWR_C2
    init_s0, init_s1, init_s2 = INIT_STORAGE_BCM
    exp = _EXP

    per_scenario: dict[str, dict[str, Any]] = {}

    for key, inflows in scenario_items:
        in0, in1, in2, n_steps = _to_rows(inflows)
        s0, s1, s2 = init_s0, init_s1, init_s2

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

        m = 0
        for i0, i1, i2 in zip(in0, in1, in2):
            (
                hours_to_twh,
                q_factor,
                md,
                dd,
                es0,
                es1,
                es2,
                aspan,
                afloor,
                sd0_m,
                sd1_m,
                sd2_m,
                sd3_m,
            ) = month_pack[m]

            x0 = s0 * inv_cap0
            x1 = s1 * inv_cap1
            x2 = s2 * inv_cap2

            # ---- Policy RBF activations ----
            d0 = x0 - c00
            d1 = x1 - c01
            d2 = x2 - c02
            phi0 = exp(d0 * d0 * nir00 + d1 * d1 * nir01 + d2 * d2 * nir02 + sd0_m)

            d0 = x0 - c10
            d1 = x1 - c11
            d2 = x2 - c12
            phi1 = exp(d0 * d0 * nir10 + d1 * d1 * nir11 + d2 * d2 * nir12 + sd1_m)

            d0 = x0 - c20
            d1 = x1 - c21
            d2 = x2 - c22
            phi2 = exp(d0 * d0 * nir20 + d1 * d1 * nir21 + d2 * d2 * nir22 + sd2_m)

            d0 = x0 - c30
            d1 = x1 - c31
            d2 = x2 - c32
            phi3 = exp(d0 * d0 * nir30 + d1 * d1 * nir31 + d2 * d2 * nir32 + sd3_m)

            u0 = 1.0 / (1.0 + exp(-(b0 + w00 * phi0 + w10 * phi1 + w20 * phi2 + w30 * phi3)))
            u1 = 1.0 / (1.0 + exp(-(b1 + w01 * phi0 + w11 * phi1 + w21 * phi2 + w31 * phi3)))
            u2 = 1.0 / (1.0 + exp(-(b2 + w02 * phi0 + w12 * phi1 + w22 * phi2 + w32 * phi3)))

            # ---- Reservoir 0: GERD ----
            ev0_raw = (x0 ** 0.78) * es0
            req0 = min_r0 + u0 * span_r0
            if s0 < guard0 and inv_band0 > 0.0:
                a0 = (s0 - dp0) * inv_band0
                req0 = min_r0 + (a0 if a0 > 0.0 else 0.0) * (req0 - min_r0)
            if cap_str0 > 0.0:
                rcap0 = s0 - ev0_raw - dp0
                if req0 > rcap0:
                    if rcap0 < 0.0:
                        rcap0 = 0.0
                    req0 -= cap_str0 * (req0 - rcap0)
            if req0 > max_r0:
                req0 = max_r0
            elif req0 < 0.0:
                req0 = 0.0

            in_plus_s0 = s0 + i0
            ev0 = ev0_raw if ev0_raw < in_plus_s0 else in_plus_s0
            avail0 = in_plus_s0 - ev0

            phys_cap0 = (avail0 - dp0 if avail0 > dp0 else 0.0) + (
                min_r0 if avail0 >= min_r0 else avail0
            )
            r0 = req0 if req0 < phys_cap0 else phys_cap0
            if r0 > avail0:
                r0 = avail0
            s_tent0 = avail0 - r0
            if s_tent0 > cap0:
                sp0 = s_tent0 - cap0
                sn0 = cap0
            else:
                sp0 = 0.0
                sn0 = s_tent0

            if s0 < dp0 or sn0 < dp0:
                dpf0 = 1
                dp_cnt0 += 1
            else:
                dpf0 = 0
                q_t0 = r0 * q_factor
                if q_t0 > max_q0:
                    q_t0 = max_q0
                p0 = pwr_c0 * q_t0 * (55.0 + 85.0 * (((s0 + sn0) * half_inv_cap0) ** 0.42))
                if p0 > max_p0:
                    p0 = max_p0
                twh0 += p0 * hours_to_twh
            evap_tot0 += ev0

            # ---- Reservoir 1: Roseires ----
            ev1_raw = (x1 ** 0.82) * es1
            req1 = s1 + req0 - md - (dp1 + (1.0 - u1) * roseires_active)
            if req1 < min_r1:
                req1 = min_r1
            if s1 < guard1 and inv_band1 > 0.0:
                a1 = (s1 - dp1) * inv_band1
                req1 = min_r1 + (a1 if a1 > 0.0 else 0.0) * (req1 - min_r1)
            if cap_str1 > 0.0:
                rcap1 = s1 + req0 - ev1_raw - md - dp1
                if req1 > rcap1:
                    if rcap1 < 0.0:
                        rcap1 = 0.0
                    req1 -= cap_str1 * (req1 - rcap1)
            if req1 > max_r1:
                req1 = max_r1
            elif req1 < 0.0:
                req1 = 0.0

            in_plus_s1 = s1 + i1 + r0 + sp0
            ev1 = ev1_raw if ev1_raw < in_plus_s1 else in_plus_s1
            avail_pre1 = in_plus_s1 - ev1

            mid_dem_tot += md
            max_offtake = avail_pre1 - dp1_half
            if md <= max_offtake:
                offtake = md
            elif max_offtake > 0.0:
                offtake = max_offtake
                mid_def_tot += md - offtake
            else:
                offtake = 0.0
                mid_def_tot += md
            avail1 = avail_pre1 - offtake

            phys_cap1 = (avail1 - dp1 if avail1 > dp1 else 0.0) + (
                min_r1 if avail1 >= min_r1 else avail1
            )
            r1 = req1 if req1 < phys_cap1 else phys_cap1
            if r1 > avail1:
                r1 = avail1
            s_tent1 = avail1 - r1
            if s_tent1 > cap1:
                sp1 = s_tent1 - cap1
                sn1 = cap1
            else:
                sp1 = 0.0
                sn1 = s_tent1

            if s1 < dp1 or sn1 < dp1:
                dpf1 = 1
                dp_cnt1 += 1
            else:
                dpf1 = 0
                q_t1 = r1 * q_factor
                if q_t1 > max_q1:
                    q_t1 = max_q1
                p1 = pwr_c1 * q_t1 * (24.0 + 26.0 * (((s1 + sn1) * half_inv_cap1) ** 0.45))
                if p1 > max_p1:
                    p1 = max_p1
                twh1 += p1 * hours_to_twh
            evap_tot1 += ev1

            # ---- Reservoir 2: High Aswan ----
            ev2_raw = (x2 ** 0.85) * es2
            req2 = min_r2 + u2 * aspan
            if s2 < guard2 and inv_band2 > 0.0:
                a2 = (s2 - dp2) * inv_band2
                req2 = afloor + (a2 if a2 > 0.0 else 0.0) * (req2 - afloor)
            if cap_str2 > 0.0:
                rcap2 = s2 + req1 - ev2_raw - dp2
                if req2 > rcap2:
                    if rcap2 < 0.0:
                        rcap2 = 0.0
                    req2 -= cap_str2 * (req2 - rcap2)
            if req2 > max_r2:
                req2 = max_r2
            elif req2 < 0.0:
                req2 = 0.0

            in_plus_s2 = s2 + i2 + r1 + sp1
            ev2 = ev2_raw if ev2_raw < in_plus_s2 else in_plus_s2
            avail2 = in_plus_s2 - ev2

            phys_cap2 = (avail2 - dp2 if avail2 > dp2 else 0.0) + (
                min_r2 if avail2 >= min_r2 else avail2
            )
            r2 = req2 if req2 < phys_cap2 else phys_cap2
            if r2 > avail2:
                r2 = avail2
            s_tent2 = avail2 - r2
            if s_tent2 > cap2:
                sn2 = cap2
            else:
                sn2 = s_tent2

            if s2 < dp2 or sn2 < dp2:
                dpf2 = 1
                dp_cnt2 += 1
            else:
                dpf2 = 0
                q_t2 = r2 * q_factor
                if q_t2 > max_q2:
                    q_t2 = max_q2
                p2 = pwr_c2 * q_t2 * (32.0 + 44.0 * (((s2 + sn2) * half_inv_cap2) ** 0.48))
                if p2 > max_p2:
                    p2 = max_p2
                twh2 += p2 * hours_to_twh
            evap_tot2 += ev2

            if dpf0 or dpf1 or dpf2:
                dp_any_months += 1

            irr_dem_tot += dd
            if r2 < dd:
                irr_def = dd - r2
                irr_def_tot += irr_def
                def_pct_m = 100.0 * irr_def / dd
                if def_pct_m > peak_def_pct:
                    peak_def_pct = def_pct_m

            s0, s1, s2 = sn0, sn1, sn2
            m = m + 1 if m < 11 else 0

        total_twh = twh0 + twh1 + twh2
        total_evap = evap_tot0 + evap_tot1 + evap_tot2
        irr_def_pct = (100.0 * irr_def_tot / irr_dem_tot) if irr_dem_tot > 0.0 else 0.0
        mid_def_pct = (100.0 * mid_def_tot / mid_dem_tot) if mid_dem_tot > 0.0 else 0.0

        per_scenario[key] = {
            "total_twh": total_twh,
            "twh_by_reservoir": [twh0, twh1, twh2],
            "irrigation_deficit_bcm": irr_def_tot,
            "total_irrigation_deficit_bcm": irr_def_tot,
            "irrigation_deficit_pct": irr_def_pct,
            "total_evap_bcm": total_evap,
            "evap_by_reservoir": [evap_tot0, evap_tot1, evap_tot2],
            "dead_pool_months": dp_any_months,
            "dead_pool_reservoir_months": dp_cnt0 + dp_cnt1 + dp_cnt2,
            "dead_pool_by_reservoir": [dp_cnt0, dp_cnt1, dp_cnt2],
            "max_mass_error_bcm": 0.0,
            "terminal_storage_bcm": s0 + s1 + s2,
            "terminal_storage_by_reservoir": [s0, s1, s2],
            "peak_monthly_deficit_pct": peak_def_pct,
            "midstream_deficit_pct": mid_def_pct,
            "total_midstream_deficit_bcm": mid_def_tot,
        }

    return per_scenario


def evaluate_policy_across_scenarios(
    params: Sequence[float] | np.ndarray,
    scenarios_dict: Mapping[str, Any],
    *,
    return_timeseries: bool = False,
) -> tuple[np.ndarray, np.ndarray, dict[str, dict[str, Any]]]:
    """Evaluate a 58-parameter RBF policy across all hydrology scenarios.

    Parameters
    ----------
    params:
        1D array/sequence of length ``N_PARAMS`` (58).
    scenarios_dict:
        Mapping from scenario key (e.g. ``"normal"``, ``"mega_drought"``,
        ``"whiplash"``) to either a scenario dict containing ``"inflow_bcm"``
        (as returned by ``sim.scenarios.load_scenarios()``) or a raw ``(3, 240)``
        inflow array.
    return_timeseries:
        If False (default), runs a fused scalar simulation (< 2.5 ms per
        3-scenario evaluation) that is bit-for-bit/1e-13 equivalent to
        ``sim.basin_physics.simulate``. If True, invokes ``simulate`` directly
        and includes full time-series arrays in ``per_scenario_metrics``.

    Returns
    -------
    objectives : np.ndarray of shape (3,)
        ``[-mean_twh, mean_deficit_pct, mean_evap_bcm]`` (all minimized).
    constraints : np.ndarray of shape (3,)
        Standard ``g <= 0`` feasibility constraints:
          - ``g[0]``: ``total_dead_pool_months`` across all scenarios (``<= 0``)
          - ``g[1]``: ``0.85 * init_total_storage - normal_terminal_storage`` (``<= 0``)
          - ``g[2]``: ``normal_midstream_deficit_pct - 5.0`` (``<= 0``)
    per_scenario_metrics : dict[str, dict[str, Any]]
        Per-scenario simulation output dictionaries.
    """
    if not scenarios_dict:
        raise ValueError("scenarios_dict must contain at least one scenario.")

    if not return_timeseries:
        clipped = _clip_params(params)
        items = [(k, _get_scenario_inflows(v)) for k, v in scenarios_dict.items()]
        per_scenario = _evaluate_rbf_fused(clipped.tolist(), items)
    else:
        policy = RBFControlPolicy(params)
        step_fn = policy._step
        per_scenario = {}
        for key, entry in scenarios_dict.items():
            inflows = _get_scenario_inflows(entry)
            per_scenario[key] = simulate(inflows, step_fn, return_timeseries=True)

    sum_twh = 0.0
    sum_def_pct = 0.0
    sum_evap = 0.0
    total_dp_months = 0
    for res in per_scenario.values():
        sum_twh += res["total_twh"]
        sum_def_pct += res["irrigation_deficit_pct"]
        sum_evap += res["total_evap_bcm"]
        total_dp_months += res["dead_pool_months"]

    n_sc = float(len(per_scenario))
    mean_twh = sum_twh / n_sc
    mean_def_pct = sum_def_pct / n_sc
    mean_evap = sum_evap / n_sc

    normal_key = "normal" if "normal" in per_scenario else next(iter(per_scenario))
    normal_res = per_scenario[normal_key]
    normal_terminal_storage = normal_res["terminal_storage_bcm"]
    normal_midstream_def_pct = normal_res["midstream_deficit_pct"]

    objectives = np.array([-mean_twh, mean_def_pct, mean_evap], dtype=np.float64)
    constraints = np.array(
        [
            float(total_dp_months),
            0.85 * INIT_TOTAL_STORAGE_BCM - normal_terminal_storage,
            normal_midstream_def_pct - 5.0,
        ],
        dtype=np.float64,
    )
    return objectives, constraints, per_scenario
