"""Independent physics verifier and web dashboard dataset exporter.

Independently re-simulates ``StaticBaselinePolicy`` and every selected policy in
``data/pareto_policies.json`` across all three 240-month hydrology scenarios
(``normal``, ``mega_drought``, ``whiplash``) via ``sim.basin_physics.simulate``.

Audits at every month t = 0..239 and every reservoir i = 0..2:
  1. Mass-balance residual < 1e-6 BCM
  2. Storage bounds: -1e-9 <= S <= capacity + 1e-9
  3. Release bounds: -1e-9 <= R <= min(max_release, phys_cap) + 1e-9
  4. Spill non-negativity: Spill >= -1e-9
  5. Turbine power bounds: 0 <= P_mw <= max_power_mw + 1e-6 and P_mw == 0 when dead_pool_flag == 1
  6. Pareto feasibility: dead_pool_months == 0 across all scenarios,
     normal terminal storage >= 0.85 * 171.5 BCM, normal midstream deficit <= 5.0%
  7. Hard-gate assertion: ``cooperative_balanced`` strictly outperforms ``baseline``
     on ``mega_drought`` across all 4 metrics.

Exports verified timeseries and metadata to ``web/public/simulation_data.json``.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from opt.policy import RBFControlPolicy  # noqa: E402
from sim.basin_physics import (  # noqa: E402
    CAPACITY_BCM,
    DEAD_POOL_BCM,
    DOWNSTREAM_DEMAND_MONTHLY,
    INIT_STORAGE_BCM,
    INIT_TOTAL_STORAGE_BCM,
    MAX_POWER_MW,
    MAX_RELEASE_BCM_MO,
    MIDSTREAM_DEMAND_MONTHLY,
    MIN_RELEASE_BCM_MO,
    N_RESERVOIRS,
    RESERVOIRS,
    StaticBaselinePolicy,
    T,
    simulate,
)
from sim.scenarios import SCENARIO_KEYS, load_scenarios  # noqa: E402

INFLOWS_PATH = REPO_ROOT / "data" / "inflows.json"
PARETO_POLICIES_PATH = REPO_ROOT / "data" / "pareto_policies.json"
OUTPUT_JSON_PATH = REPO_ROOT / "web" / "public" / "simulation_data.json"

MASS_BAL_TOL = 1e-6
BOUND_TOL = 1e-9
POWER_TOL = 1e-6
NORMAL_TERM_STORAGE_MIN = 0.85 * INIT_TOTAL_STORAGE_BCM  # 0.85 * 171.5 = 145.775 BCM
NORMAL_MIDSTREAM_DEFICIT_MAX = 5.0  # %


def _round_list_1d(arr: np.ndarray, decimals: int = 3) -> list[float]:
    return [round(float(x), decimals) for x in arr.tolist()]


def _round_list_2d(arr: np.ndarray, decimals: int = 3) -> list[list[float]]:
    return [[round(float(x), decimals) for x in row] for row in arr.tolist()]


def _int_list_2d(arr: np.ndarray) -> list[list[int]]:
    return [[int(x) for x in row] for row in arr.tolist()]


def audit_simulation(
    inflows: np.ndarray,
    sim_res: dict[str, Any],
    *,
    policy_id: str,
    scenario_key: str,
) -> tuple[float, int, list[str]]:
    """Independently verify every physics invariant at every month t=0..239 and reservoir i=0..2."""
    storage_end = np.asarray(sim_res["storage_bcm"], dtype=np.float64)
    storage_start = np.asarray(sim_res["storage_start_bcm"], dtype=np.float64)
    release = np.asarray(sim_res["release_bcm"], dtype=np.float64)
    spill = np.asarray(sim_res["spill_bcm"], dtype=np.float64)
    evap = np.asarray(sim_res["evap_bcm"], dtype=np.float64)
    offtake = np.asarray(sim_res["offtake_bcm"], dtype=np.float64)
    power_mw = np.asarray(sim_res["power_mw"], dtype=np.float64)
    dp_flag = np.asarray(sim_res["dead_pool_flag"], dtype=np.int32)

    if storage_end.shape != (N_RESERVOIRS, T):
        raise AssertionError(
            f"[{policy_id}/{scenario_key}] Expected storage shape {(N_RESERVOIRS, T)}, got {storage_end.shape}"
        )

    max_mass_err = 0.0
    violations = 0
    messages: list[str] = []

    def _record_violation(msg: str) -> None:
        nonlocal violations
        violations += 1
        if len(messages) < 10:
            messages.append(f"[{policy_id}/{scenario_key}] {msg}")

    for t in range(T):
        for i in range(N_RESERVOIRS):
            s_prev = INIT_STORAGE_BCM[i] if t == 0 else float(storage_end[i, t - 1])
            s_start_reported = float(storage_start[i, t])
            s_next = float(storage_end[i, t])
            inflow_it = float(inflows[i, t])
            q_up = 0.0 if i == 0 else (float(release[i - 1, t]) + float(spill[i - 1, t]))
            off_it = float(offtake[t]) if i == 1 else 0.0
            r_it = float(release[i, t])
            e_it = float(evap[i, t])
            sp_it = float(spill[i, t])
            p_it = float(power_mw[i, t])
            dp_it = int(dp_flag[i, t])

            # Check storage continuity between t-1 and t
            if abs(s_prev - s_start_reported) > 1e-12:
                _record_violation(
                    f"t={t} res={i}: storage_start mismatch ({s_start_reported} vs {s_prev})"
                )

            # 1. Mass-balance residual: |S[i,t+1] - (S[i,t] + I + Q_up - Offtake - R - E - Spill)| < 1e-6
            expected_s_next = s_prev + inflow_it + q_up - off_it - r_it - e_it - sp_it
            mass_err = abs(s_next - expected_s_next)
            if mass_err > max_mass_err:
                max_mass_err = mass_err
            if mass_err >= MASS_BAL_TOL:
                _record_violation(f"t={t} res={i}: mass balance error {mass_err:.3e} >= {MASS_BAL_TOL}")

            # 2. Storage bounds: -1e-9 <= S <= capacity + 1e-9
            cap_i = CAPACITY_BCM[i]
            if s_prev < -BOUND_TOL or s_prev > cap_i + BOUND_TOL:
                _record_violation(f"t={t} res={i}: S_start={s_prev:.6f} out of [0, {cap_i}]")
            if s_next < -BOUND_TOL or s_next > cap_i + BOUND_TOL:
                _record_violation(f"t={t} res={i}: S_end={s_next:.6f} out of [0, {cap_i}]")

            # 3. Release bounds: -1e-9 <= R <= min(max_release, phys_cap) + 1e-9
            avail = s_prev + inflow_it + q_up - e_it - off_it
            dp_i = DEAD_POOL_BCM[i]
            min_r_i = MIN_RELEASE_BCM_MO[i]
            max_r_i = MAX_RELEASE_BCM_MO[i]
            phys_cap = max(0.0, avail - dp_i) + min(avail, dp_i, min_r_i)
            r_upper = min(max_r_i, phys_cap)
            if r_it < -BOUND_TOL or r_it > r_upper + BOUND_TOL:
                _record_violation(
                    f"t={t} res={i}: R={r_it:.6f} out of [0, {r_upper:.6f}] (avail={avail:.6f})"
                )

            # 4. Spill non-negative: Spill >= -1e-9
            if sp_it < -BOUND_TOL:
                _record_violation(f"t={t} res={i}: Spill={sp_it:.6f} < 0")

            # 5. Turbine power bounds & dead-pool turbine shutdown
            max_p_i = MAX_POWER_MW[i]
            expected_dp = 1 if (s_prev < dp_i or s_next < dp_i) else 0
            if dp_it != expected_dp:
                _record_violation(
                    f"t={t} res={i}: dead_pool_flag={dp_it} != expected {expected_dp}"
                )
            if p_it < 0.0 or p_it > max_p_i + POWER_TOL:
                _record_violation(f"t={t} res={i}: P_mw={p_it:.6f} out of [0, {max_p_i}]")
            if dp_it == 1 and p_it != 0.0:
                _record_violation(f"t={t} res={i}: dead_pool_flag==1 but P_mw={p_it:.6f} != 0.0")

    return max_mass_err, violations, messages


def _format_summary(
    sim_res: dict[str, Any],
    *,
    baseline_evap_bcm: float,
    max_mass_err: float,
    violations: int,
) -> dict[str, Any]:
    """Build clean scalar summary dict for one policy-scenario run."""
    evap = float(sim_res["total_evap_bcm"])
    return {
        "total_twh": round(float(sim_res["total_twh"]), 4),
        "twh_by_reservoir": [round(float(x), 4) for x in sim_res["twh_by_reservoir"]],
        "total_irrigation_deficit_bcm": round(float(sim_res["total_irrigation_deficit_bcm"]), 4),
        "irrigation_deficit_bcm": round(float(sim_res["total_irrigation_deficit_bcm"]), 4),
        "irrigation_deficit_pct": round(float(sim_res["irrigation_deficit_pct"]), 4),
        "total_evap_bcm": round(evap, 4),
        "evap_by_reservoir": [round(float(x), 4) for x in sim_res["evap_by_reservoir"]],
        "evap_saved_vs_baseline_bcm": round(float(baseline_evap_bcm - evap), 4),
        "dead_pool_months": int(sim_res["dead_pool_months"]),
        "dead_pool_reservoir_months": int(sim_res["dead_pool_reservoir_months"]),
        "dead_pool_by_reservoir": [int(x) for x in sim_res["dead_pool_by_reservoir"]],
        "terminal_storage_bcm": round(float(sim_res["terminal_storage_bcm"]), 4),
        "terminal_storage_by_reservoir": [
            round(float(x), 4) for x in sim_res["terminal_storage_by_reservoir"]
        ],
        "peak_monthly_deficit_pct": round(float(sim_res["peak_monthly_deficit_pct"]), 4),
        "midstream_deficit_pct": round(float(sim_res["midstream_deficit_pct"]), 4),
        "total_midstream_deficit_bcm": round(float(sim_res["total_midstream_deficit_bcm"]), 4),
        "max_mass_error_bcm": float(max_mass_err),
        "violations": int(violations),
    }


def _format_timeseries(sim_res: dict[str, Any]) -> dict[str, Any]:
    """Extract and round timeseries arrays to 3 decimals for compact JSON export."""
    return {
        "storage_bcm": _round_list_2d(sim_res["storage_bcm"], 3),
        "release_bcm": _round_list_2d(sim_res["release_bcm"], 3),
        "spill_bcm": _round_list_2d(sim_res["spill_bcm"], 3),
        "evap_bcm": _round_list_2d(sim_res["evap_bcm"], 3),
        "power_mw": _round_list_2d(sim_res["power_mw"], 3),
        "energy_twh": _round_list_2d(sim_res["energy_twh"], 3),
        "dead_pool_flag": _int_list_2d(sim_res["dead_pool_flag"]),
        "offtake_bcm": _round_list_1d(sim_res["offtake_bcm"], 3),
        "irrigation_delivered_bcm": _round_list_1d(sim_res["irrigation_delivered_bcm"], 3),
        "irrigation_deficit_bcm": _round_list_1d(sim_res["irrigation_deficit_bcm"], 3),
    }


def print_comparison_table(
    policies_by_id: dict[str, dict[str, Any]],
    audit_map: dict[tuple[str, str], tuple[float, int]],
) -> None:
    """Print aligned comparison table for baseline and the 3 featured policies."""
    featured_order = [
        ("baseline", "Static Baseline"),
        ("cooperative_balanced", "Cooperative Balanced"),
        ("energy_first", "Energy-First"),
        ("drought_shield", "Drought-Shield"),
    ]
    base_pol = policies_by_id["baseline"]

    header = (
        f"{'Policy':<21s} | {'Scenario':<12s} | {'Total TWh':>9s} | "
        f"{'Irrig Deficit (%)':>17s} | {'Evap Saved vs Base (BCM)':>24s} | "
        f"{'Dead-Pool Mos':>13s} | {'Max Mass Err (BCM)':>18s} | {'Violations':>10s}"
    )
    sep = "-" * len(header)
    print("\n" + sep)
    print(header)
    print(sep)

    for pid, display_name in featured_order:
        pol = policies_by_id[pid]
        for sc_key in SCENARIO_KEYS:
            s = pol["scenarios"][sc_key]["summary"]
            base_evap = base_pol["scenarios"][sc_key]["summary"]["total_evap_bcm"]
            evap_saved = base_evap - s["total_evap_bcm"]
            max_err, viols = audit_map[(pid, sc_key)]
            print(
                f"{display_name:<21s} | {sc_key:<12s} | {s['total_twh']:9.2f} | "
                f"{s['irrigation_deficit_pct']:16.3f}% | {evap_saved:+24.2f} | "
                f"{s['dead_pool_months']:13d} | {max_err:18.3e} | {viols:10d}"
            )
        print(sep)


def verify_and_export(
    pareto_path: Path = PARETO_POLICIES_PATH,
    inflows_path: Path = INFLOWS_PATH,
    output_path: Path = OUTPUT_JSON_PATH,
) -> dict[str, Any]:
    """Run full independent audit of baseline + all Pareto policies and export JSON."""
    with inflows_path.open("r", encoding="utf-8") as f:
        inflows_raw = json.load(f)
    with pareto_path.open("r", encoding="utf-8") as f:
        pareto_data = json.load(f)

    scenarios = load_scenarios(inflows_path)

    global_max_mass_err = 0.0
    total_violations = 0
    all_violation_msgs: list[str] = []
    audit_map: dict[tuple[str, str], tuple[float, int]] = {}

    # 1. Simulate and audit StaticBaselinePolicy first
    base_policy_fn = StaticBaselinePolicy()
    base_sim_by_sc: dict[str, dict[str, Any]] = {}
    base_evap_by_sc: dict[str, float] = {}
    base_scenarios_export: dict[str, dict[str, Any]] = {}

    for sc_key in SCENARIO_KEYS:
        inflows_arr = scenarios[sc_key]["inflow_bcm"]
        sim_res = simulate(inflows_arr, base_policy_fn, return_timeseries=True)
        max_err, viols, msgs = audit_simulation(
            inflows_arr, sim_res, policy_id="baseline", scenario_key=sc_key
        )
        global_max_mass_err = max(global_max_mass_err, max_err)
        total_violations += viols
        all_violation_msgs.extend(msgs)
        audit_map[("baseline", sc_key)] = (max_err, viols)

        base_sim_by_sc[sc_key] = sim_res
        base_evap_by_sc[sc_key] = float(sim_res["total_evap_bcm"])
        base_scenarios_export[sc_key] = {
            "summary": _format_summary(
                sim_res,
                baseline_evap_bcm=base_evap_by_sc[sc_key],
                max_mass_err=max_err,
                violations=viols,
            ),
            "timeseries": _format_timeseries(sim_res),
        }

    baseline_export = {
        "id": "baseline",
        "name": "Static Uncoordinated Baseline",
        "role": "baseline",
        "featured_key": "baseline",
        "solver": "static_rule",
        "is_pareto": False,
        "strictly_dominates_baseline_md": False,
        "mean_metrics": {
            "total_twh": round(
                float(np.mean([base_sim_by_sc[k]["total_twh"] for k in SCENARIO_KEYS])), 4
            ),
            "irrigation_deficit_pct": round(
                float(np.mean([base_sim_by_sc[k]["irrigation_deficit_pct"] for k in SCENARIO_KEYS])),
                4,
            ),
            "total_evap_bcm": round(
                float(np.mean([base_sim_by_sc[k]["total_evap_bcm"] for k in SCENARIO_KEYS])), 4
            ),
            "dead_pool_months": int(
                sum(base_sim_by_sc[k]["dead_pool_months"] for k in SCENARIO_KEYS)
            ),
        },
        "scenarios": base_scenarios_export,
    }

    exported_policies: list[dict[str, Any]] = [baseline_export]
    policies_by_id: dict[str, dict[str, Any]] = {"baseline": baseline_export}
    raw_sim_by_policy_id: dict[str, dict[str, dict[str, Any]]] = {"baseline": base_sim_by_sc}

    base_md = base_sim_by_sc["mega_drought"]

    # 2. Simulate and audit every Pareto policy independently
    for p_entry in pareto_data["policies"]:
        pid = str(p_entry["id"])
        rbf_policy = RBFControlPolicy(p_entry["params"])
        sc_export: dict[str, dict[str, Any]] = {}
        sc_raw: dict[str, dict[str, Any]] = {}

        for sc_key in SCENARIO_KEYS:
            inflows_arr = scenarios[sc_key]["inflow_bcm"]
            sim_res = simulate(inflows_arr, rbf_policy, return_timeseries=True)
            max_err, viols, msgs = audit_simulation(
                inflows_arr, sim_res, policy_id=pid, scenario_key=sc_key
            )

            # Check #6: Pareto policy feasibility constraints
            if int(sim_res["dead_pool_months"]) != 0:
                viols += 1
                msgs.append(
                    f"[{pid}/{sc_key}] Pareto policy breached dead pool: "
                    f"dead_pool_months={sim_res['dead_pool_months']}"
                )
            if sc_key == "normal":
                term_s = float(sim_res["terminal_storage_bcm"])
                if term_s < NORMAL_TERM_STORAGE_MIN - BOUND_TOL:
                    viols += 1
                    msgs.append(
                        f"[{pid}/normal] terminal_storage={term_s:.4f} < {NORMAL_TERM_STORAGE_MIN:.4f}"
                    )
                mid_def = float(sim_res["midstream_deficit_pct"])
                if mid_def > NORMAL_MIDSTREAM_DEFICIT_MAX + BOUND_TOL:
                    viols += 1
                    msgs.append(
                        f"[{pid}/normal] midstream_deficit_pct={mid_def:.4f}% > {NORMAL_MIDSTREAM_DEFICIT_MAX}%"
                    )

            global_max_mass_err = max(global_max_mass_err, max_err)
            total_violations += viols
            all_violation_msgs.extend(msgs)
            audit_map[(pid, sc_key)] = (max_err, viols)

            sc_raw[sc_key] = sim_res
            sc_export[sc_key] = {
                "summary": _format_summary(
                    sim_res,
                    baseline_evap_bcm=base_evap_by_sc[sc_key],
                    max_mass_err=max_err,
                    violations=viols,
                ),
                "timeseries": _format_timeseries(sim_res),
            }

        md_raw = sc_raw["mega_drought"]
        strictly_dom_md = bool(
            md_raw["total_twh"] > base_md["total_twh"]
            and md_raw["irrigation_deficit_pct"] < base_md["irrigation_deficit_pct"]
            and md_raw["total_evap_bcm"] < base_md["total_evap_bcm"]
            and md_raw["dead_pool_months"] == 0
            and md_raw["dead_pool_months"] < base_md["dead_pool_months"]
        )

        pol_export = {
            "id": pid,
            "name": str(p_entry["label"]),
            "role": str(p_entry["role"]),
            "featured_key": p_entry.get("featured_key"),
            "solver": str(p_entry["solver"]),
            "is_pareto": True,
            "strictly_dominates_baseline_md": strictly_dom_md,
            "mean_metrics": {
                "total_twh": round(
                    float(np.mean([sc_raw[k]["total_twh"] for k in SCENARIO_KEYS])), 4
                ),
                "irrigation_deficit_pct": round(
                    float(np.mean([sc_raw[k]["irrigation_deficit_pct"] for k in SCENARIO_KEYS])), 4
                ),
                "total_evap_bcm": round(
                    float(np.mean([sc_raw[k]["total_evap_bcm"] for k in SCENARIO_KEYS])), 4
                ),
                "dead_pool_months": int(sum(sc_raw[k]["dead_pool_months"] for k in SCENARIO_KEYS)),
            },
            "scenarios": sc_export,
        }
        exported_policies.append(pol_export)
        policies_by_id[pid] = pol_export
        raw_sim_by_policy_id[pid] = sc_raw

    # Print comparison table BEFORE raising assertions so diagnostics are always visible
    print_comparison_table(policies_by_id, audit_map)

    n_pols = len(exported_policies)
    n_checks = n_pols * len(SCENARIO_KEYS) * T * N_RESERVOIRS
    print(
        f"[verify] Audited {n_pols} policies x {len(SCENARIO_KEYS)} scenarios x {T} months x "
        f"{N_RESERVOIRS} reservoirs = {n_checks:,} state transitions."
    )
    print(
        f"[verify] Global Max Mass-Balance Residual: {global_max_mass_err:.3e} BCM | "
        f"Total Constraint Violations: {total_violations}"
    )

    # Check #7: Zero violations across all checks
    if total_violations != 0:
        for m in all_violation_msgs[:20]:
            print(f"  VIOLATION: {m}", file=sys.stderr)
        raise AssertionError(f"Audit failed with {total_violations} constraint violations!")

    # HARD GATE ASSERTION: cooperative_balanced strictly outperforms baseline on mega_drought
    if "cooperative_balanced" not in raw_sim_by_policy_id:
        raise AssertionError("Missing 'cooperative_balanced' featured policy!")

    cb_md = raw_sim_by_policy_id["cooperative_balanced"]["mega_drought"]
    assert cb_md["total_twh"] > base_md["total_twh"], (
        f"HARD GATE FAILED: cooperative_balanced mega_drought TWh "
        f"({cb_md['total_twh']:.4f}) <= baseline ({base_md['total_twh']:.4f})"
    )
    assert cb_md["irrigation_deficit_pct"] < base_md["irrigation_deficit_pct"], (
        f"HARD GATE FAILED: cooperative_balanced mega_drought deficit "
        f"({cb_md['irrigation_deficit_pct']:.4f}%) >= baseline ({base_md['irrigation_deficit_pct']:.4f}%)"
    )
    assert cb_md["total_evap_bcm"] < base_md["total_evap_bcm"], (
        f"HARD GATE FAILED: cooperative_balanced mega_drought evap "
        f"({cb_md['total_evap_bcm']:.4f}) >= baseline ({base_md['total_evap_bcm']:.4f})"
    )
    assert cb_md["dead_pool_months"] == 0 and cb_md["dead_pool_months"] < base_md["dead_pool_months"], (
        f"HARD GATE FAILED: cooperative_balanced mega_drought dead_pool_months="
        f"{cb_md['dead_pool_months']} vs baseline={base_md['dead_pool_months']}"
    )
    print(
        "[verify] HARD GATE PASSED: cooperative_balanced strictly dominates baseline on mega_drought "
        f"(+{cb_md['total_twh'] - base_md['total_twh']:.2f} TWh, "
        f"{cb_md['irrigation_deficit_pct'] - base_md['irrigation_deficit_pct']:+.3f}% deficit, "
        f"{base_md['total_evap_bcm'] - cb_md['total_evap_bcm']:+.2f} BCM evap saved, "
        f"0 vs {base_md['dead_pool_months']} dead-pool months)."
    )

    # 3. Assemble web/public/simulation_data.json payload
    inflows_meta = inflows_raw["metadata"]
    scenarios_meta: dict[str, Any] = {}
    scenarios_inflows: dict[str, list[list[float]]] = {}
    for sc_key in SCENARIO_KEYS:
        sc = inflows_raw["scenarios"][sc_key]
        scenarios_meta[sc_key] = {
            "name": sc["name"],
            "description": sc["description"],
            "annual_mean_bcm": float(sc["annual_mean_bcm"]),
            "drought_mean_bcm": float(sc["drought_mean_bcm"]),
            "annual_min_bcm": float(sc.get("annual_min_bcm", 0.0)),
            "annual_max_bcm": float(sc.get("annual_max_bcm", 0.0)),
            "annual_cv_pct": float(sc.get("annual_cv_pct", 0.0)),
            "regime_bands": sc["regime_bands"],
            "stress_windows": sc.get("stress_windows", []),
        }
        scenarios_inflows[sc_key] = _round_list_2d(scenarios[sc_key]["inflow_bcm"], 3)

    src_stats = pareto_data["solver_stats"]
    solver_stats = {
        "nsga2_evals": int(src_stats["nsga2_evals"]),
        "nsga2_runtime_sec": round(float(src_stats["nsga2_runtime_sec"]), 3),
        "nsga2_pareto_count": int(src_stats["nsga2_pareto_count"]),
        "de_sa_evals": int(src_stats["de_sa_evals"]),
        "de_sa_runtime_sec": round(float(src_stats["de_sa_runtime_sec"]), 3),
        "de_sa_pareto_count": int(src_stats["de_sa_pareto_count"]),
        "merged_pareto_total": int(src_stats["merged_pareto_total"]),
        "merged_from_nsga2": int(src_stats["merged_from_nsga2"]),
        "merged_from_de_sa": int(src_stats["merged_from_de_sa"]),
        "exported_pareto_count": int(src_stats["exported_pareto_count"]),
        "max_mass_balance_error_bcm": float(global_max_mass_err),
        "total_constraint_violations": int(total_violations),
    }

    web_payload = {
        "metadata": {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "horizon_months": int(inflows_meta["horizon_months"]),
            "start_ym": str(inflows_meta["start_ym"]),
            "end_ym": str(inflows_meta["end_ym"]),
            "months_labels": list(inflows_meta["months_labels"]),
            "reservoirs": RESERVOIRS,
            "midstream_demand_monthly": list(MIDSTREAM_DEMAND_MONTHLY),
            "downstream_demand_monthly": list(DOWNSTREAM_DEMAND_MONTHLY),
            "scenarios": scenarios_meta,
            "solver_stats": solver_stats,
        },
        "scenarios_inflows": scenarios_inflows,
        "policies": exported_policies,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as f:
        json.dump(web_payload, f, separators=(",", ":"))

    size_bytes = output_path.stat().st_size
    size_mb = size_bytes / (1024.0 * 1024.0)
    print(f"[verify] Exported verified dataset -> {output_path} ({size_bytes:,} bytes / {size_mb:.2f} MB)")
    return web_payload


if __name__ == "__main__":
    verify_and_export()
