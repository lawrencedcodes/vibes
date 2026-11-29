"""Swarm Pareto frontier merger and representative policy selector.

Combines independent feasible non-dominated archives produced by:
  - ``opt/nsga2_solver.py`` -> ``data/pareto_nsga2.json``
  - ``opt/de_sa_solver.py`` -> ``data/pareto_de.json``

Performs exact constraint re-verification (CV <= 0), objective-space
deduplication, exact 3D non-dominated sorting over
``[-mean_twh, mean_deficit_pct, mean_evap_bcm]``, featured policy selection
(``cooperative_balanced``, ``energy_first``, ``drought_shield``), and
well-spaced farthest-point sampling along the combined Pareto frontier.

Outputs ``data/pareto_policies.json``.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from opt.policy import evaluate_policy_across_scenarios  # noqa: E402
from sim.basin_physics import (  # noqa: E402
    INIT_TOTAL_STORAGE_BCM,
    StaticBaselinePolicy,
    simulate,
)
from sim.scenarios import SCENARIO_KEYS, load_scenarios  # noqa: E402

DATA_DIR = REPO_ROOT / "data"
NSGA2_PATH = DATA_DIR / "pareto_nsga2.json"
DE_SA_PATH = DATA_DIR / "pareto_de.json"
INFLOWS_PATH = DATA_DIR / "inflows.json"
OUTPUT_PATH = DATA_DIR / "pareto_policies.json"


def run_solvers_parallel() -> None:
    """Run ``opt/nsga2_solver.py`` and ``opt/de_sa_solver.py`` in parallel subprocesses."""
    nsga2_cmd = [sys.executable, str(REPO_ROOT / "opt" / "nsga2_solver.py")]
    de_sa_cmd = [sys.executable, str(REPO_ROOT / "opt" / "de_sa_solver.py")]

    print("[solve_swarm] Launching NSGA-II and MO-DE/SA solvers in parallel...")
    t0 = time.perf_counter()
    p_nsga2 = subprocess.Popen(nsga2_cmd, cwd=str(REPO_ROOT))
    p_de_sa = subprocess.Popen(de_sa_cmd, cwd=str(REPO_ROOT))

    rc_nsga2 = p_nsga2.wait()
    rc_de_sa = p_de_sa.wait()
    elapsed = time.perf_counter() - t0

    if rc_nsga2 != 0 or rc_de_sa != 0:
        raise RuntimeError(
            f"Parallel solver run failed (nsga2 rc={rc_nsga2}, de_sa rc={rc_de_sa})."
        )
    print(f"[solve_swarm] Both solvers completed successfully in {elapsed:.1f}s.")


def _compact_scenario_summary(res: dict[str, Any]) -> dict[str, Any]:
    """Extract clean JSON-serializable scalar metrics for one scenario."""
    return {
        "total_twh": float(res["total_twh"]),
        "twh_by_reservoir": [float(x) for x in res["twh_by_reservoir"]],
        "irrigation_deficit_pct": float(res["irrigation_deficit_pct"]),
        "irrigation_deficit_bcm": float(res["total_irrigation_deficit_bcm"]),
        "total_evap_bcm": float(res["total_evap_bcm"]),
        "evap_by_reservoir": [float(x) for x in res["evap_by_reservoir"]],
        "dead_pool_months": int(res["dead_pool_months"]),
        "dead_pool_by_reservoir": [int(x) for x in res["dead_pool_by_reservoir"]],
        "terminal_storage_bcm": float(res["terminal_storage_bcm"]),
        "terminal_storage_by_reservoir": [float(x) for x in res["terminal_storage_by_reservoir"]],
        "midstream_deficit_pct": float(res["midstream_deficit_pct"]),
        "peak_monthly_deficit_pct": float(res["peak_monthly_deficit_pct"]),
    }


def evaluate_baseline(scenarios: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Simulate ``StaticBaselinePolicy`` across all scenarios for reference."""
    policy = StaticBaselinePolicy()
    per_scenario: dict[str, dict[str, Any]] = {}
    for key in SCENARIO_KEYS:
        res = simulate(scenarios[key]["inflow_bcm"], policy, return_timeseries=False)
        per_scenario[key] = _compact_scenario_summary(res)

    mean_twh = float(np.mean([per_scenario[k]["total_twh"] for k in SCENARIO_KEYS]))
    mean_def_pct = float(np.mean([per_scenario[k]["irrigation_deficit_pct"] for k in SCENARIO_KEYS]))
    mean_evap = float(np.mean([per_scenario[k]["total_evap_bcm"] for k in SCENARIO_KEYS]))
    total_dp = int(sum(per_scenario[k]["dead_pool_months"] for k in SCENARIO_KEYS))

    return {
        "id": "baseline",
        "label": "Static Uncoordinated Baseline",
        "role": "baseline",
        "featured_key": "baseline",
        "solver": "static_rule",
        "objectives": [-mean_twh, mean_def_pct, mean_evap],
        "mean_metrics": {
            "total_twh": mean_twh,
            "irrigation_deficit_pct": mean_def_pct,
            "total_evap_bcm": mean_evap,
            "dead_pool_months": total_dp,
        },
        "per_scenario": per_scenario,
    }


def _strictly_dominates_baseline_md(
    per_scenario: dict[str, dict[str, Any]],
    baseline_md: dict[str, Any],
) -> bool:
    """Return True iff policy strictly beats baseline on all 4 mega-drought metrics."""
    md = per_scenario["mega_drought"]
    return bool(
        md["total_twh"] > baseline_md["total_twh"]
        and md["irrigation_deficit_pct"] < baseline_md["irrigation_deficit_pct"]
        and md["total_evap_bcm"] < baseline_md["total_evap_bcm"]
        and md["dead_pool_months"] == 0
        and md["dead_pool_months"] < baseline_md["dead_pool_months"]
    )


def _beats_baseline_mean(
    mean_metrics: dict[str, Any],
    baseline_mean: dict[str, Any],
) -> bool:
    """Return True iff policy strictly beats baseline on 3-scenario mean objectives."""
    return bool(
        mean_metrics["total_twh"] > baseline_mean["total_twh"]
        and mean_metrics["irrigation_deficit_pct"] < baseline_mean["irrigation_deficit_pct"]
        and mean_metrics["total_evap_bcm"] < baseline_mean["total_evap_bcm"]
    )


def exact_nondominated_indices(objectives: np.ndarray) -> list[int]:
    """Exact O(N^2) 3D non-dominated sorting (all objectives minimized).

    Returns indices of points that are not strictly dominated by any other point.
    Assumes exact duplicates have already been removed.
    """
    n = objectives.shape[0]
    if n == 0:
        return []
    keep = np.ones(n, dtype=bool)
    for i in range(n):
        if not keep[i]:
            continue
        # Point j dominates point i iff objs[j] <= objs[i] in all dims and < in at least one
        le = np.all(objectives <= objectives[i], axis=1)
        lt = np.any(objectives < objectives[i], axis=1)
        dom = le & lt
        dom[i] = False
        if np.any(dom):
            keep[i] = False
    return [i for i in range(n) if keep[i]]


def deduplicate_candidates(
    candidates: list[dict[str, Any]],
    tol: tuple[float, float, float] = (1e-3, 1e-4, 1e-3),
) -> list[dict[str, Any]]:
    """Deduplicate near-identical candidates in objective space.

    When two candidates fall within ``tol`` on all 3 objectives, keeps the one
    with lower sum of normalized objectives (preferring any dominating point).
    """
    if not candidates:
        return []

    objs = np.array([c["objectives"] for c in candidates], dtype=np.float64)
    o_min = objs.min(axis=0)
    o_span = np.where(objs.max(axis=0) > o_min, objs.max(axis=0) - o_min, 1.0)
    norm_sum = np.sum((objs - o_min) / o_span, axis=1)

    # Sort best-first so better representative is kept on near-ties
    order = np.argsort(norm_sum, kind="mergesort")
    kept_indices: list[int] = []
    kept_objs: list[np.ndarray] = []
    tol_arr = np.asarray(tol, dtype=np.float64)

    for idx in order:
        o = objs[idx]
        is_dup = False
        for ko in kept_objs:
            if np.all(np.abs(o - ko) <= tol_arr):
                is_dup = True
                break
        if not is_dup:
            kept_indices.append(int(idx))
            kept_objs.append(o)

    return [candidates[i] for i in kept_indices]


def select_featured_policies(
    frontier: list[dict[str, Any]],
    baseline: dict[str, Any],
) -> dict[str, int]:
    """Select 3 distinct featured policy indices from the merged Pareto frontier."""
    if len(frontier) < 3:
        raise RuntimeError(f"Merged Pareto frontier has only {len(frontier)} points; need >= 3.")

    objs = np.array([c["objectives"] for c in frontier], dtype=np.float64)
    o_min = objs.min(axis=0)
    o_max = objs.max(axis=0)
    o_span = np.where(o_max > o_min, o_max - o_min, 1.0)
    norm_objs = (objs - o_min) / o_span
    utopia_dist = np.linalg.norm(norm_objs, axis=1)

    base_md = baseline["per_scenario"]["mega_drought"]
    base_mean = baseline["mean_metrics"]

    # 1. cooperative_balanced: strictly dominates baseline on mega_drought AND 3-scen mean
    cb_pool = [
        i
        for i, c in enumerate(frontier)
        if _strictly_dominates_baseline_md(c["per_scenario"], base_md)
        and _beats_baseline_mean(c["mean_metrics"], base_mean)
    ]
    if not cb_pool:
        # Fallback: strictly dominates baseline on mega_drought
        cb_pool = [
            i
            for i, c in enumerate(frontier)
            if _strictly_dominates_baseline_md(c["per_scenario"], base_md)
        ]
    if not cb_pool:
        raise RuntimeError(
            "No policy on merged Pareto frontier strictly dominates baseline on mega_drought!"
        )
    cb_idx = min(cb_pool, key=lambda i: float(utopia_dist[i]))

    # 2. energy_first: highest mean_twh with mean_deficit_pct <= 2.5% and 0 dead-pool months
    ef_pool = [
        i
        for i, c in enumerate(frontier)
        if i != cb_idx
        and c["mean_metrics"]["irrigation_deficit_pct"] <= 2.5
        and c["mean_metrics"]["dead_pool_months"] == 0
    ]
    if not ef_pool:
        ef_pool = [i for i in range(len(frontier)) if i != cb_idx]
    ef_idx = max(ef_pool, key=lambda i: frontier[i]["mean_metrics"]["total_twh"])

    # 3. drought_shield: lowest mega_drought irrigation_deficit_pct (tie-break: lowest mean deficit, lowest evap)
    ds_pool = [
        i
        for i, c in enumerate(frontier)
        if i not in (cb_idx, ef_idx) and c["mean_metrics"]["dead_pool_months"] == 0
    ]
    ds_idx = min(
        ds_pool,
        key=lambda i: (
            frontier[i]["per_scenario"]["mega_drought"]["irrigation_deficit_pct"],
            frontier[i]["mean_metrics"]["irrigation_deficit_pct"],
            frontier[i]["mean_metrics"]["total_evap_bcm"],
        ),
    )

    return {
        "cooperative_balanced": cb_idx,
        "energy_first": ef_idx,
        "drought_shield": ds_idx,
    }


def farthest_point_sample(
    frontier: list[dict[str, Any]],
    seed_indices: list[int],
    total_count: int = 20,
    min_per_solver: int = 6,
) -> list[int]:
    """Select well-spaced representative points along the 3D normalized Pareto frontier.

    Uses greedy farthest-point sampling (max-min Euclidean distance in normalized
    objective space) starting from ``seed_indices``, while guaranteeing balanced
    representation from both ``nsga2`` and ``de_sa`` whenever available on the frontier.
    """
    n = len(frontier)
    target = min(total_count, n)
    selected = list(seed_indices)
    selected_set = set(selected)

    objs = np.array([c["objectives"] for c in frontier], dtype=np.float64)
    o_min = objs.min(axis=0)
    o_max = objs.max(axis=0)
    o_span = np.where(o_max > o_min, o_max - o_min, 1.0)
    norm_objs = (objs - o_min) / o_span

    # Precompute min distance from every point to the currently selected set
    min_dists = np.full(n, np.inf, dtype=np.float64)
    for s_idx in selected:
        d = np.linalg.norm(norm_objs - norm_objs[s_idx], axis=1)
        min_dists = np.minimum(min_dists, d)
        min_dists[s_idx] = -1.0

    # Ensure each solver present on the frontier gets adequate representation
    solvers_present = {c["solver"] for c in frontier}

    while len(selected) < target:
        remaining_slots = target - len(selected)
        counts = {s: sum(1 for idx in selected if frontier[idx]["solver"] == s) for s in solvers_present}

        # Check if any solver needs reserved slots to hit min_per_solver
        restricted_solver: str | None = None
        for s in sorted(solvers_present):
            avail_s = sum(1 for i, c in enumerate(frontier) if i not in selected_set and c["solver"] == s)
            needed = max(0, min(min_per_solver, counts[s] + avail_s) - counts[s])
            if needed >= remaining_slots and avail_s > 0:
                restricted_solver = s
                break

        best_idx = -1
        best_dist = -1.0
        for i in range(n):
            if i in selected_set:
                continue
            if restricted_solver is not None and frontier[i]["solver"] != restricted_solver:
                continue
            if min_dists[i] > best_dist:
                best_dist = float(min_dists[i])
                best_idx = i

        if best_idx < 0:
            break

        selected.append(best_idx)
        selected_set.add(best_idx)
        d = np.linalg.norm(norm_objs - norm_objs[best_idx], axis=1)
        min_dists = np.minimum(min_dists, d)
        min_dists[best_idx] = -1.0

    return selected


def merge_and_select(
    nsga2_path: Path = NSGA2_PATH,
    de_sa_path: Path = DE_SA_PATH,
    inflows_path: Path = INFLOWS_PATH,
    output_path: Path = OUTPUT_PATH,
    total_pareto_count: int = 20,
) -> dict[str, Any]:
    """Load solver archives, verify feasibility, merge exact Pareto frontier, and export."""
    scenarios = load_scenarios(inflows_path)
    baseline = evaluate_baseline(scenarios)
    base_md = baseline["per_scenario"]["mega_drought"]

    with nsga2_path.open("r", encoding="utf-8") as f:
        nsga2_data = json.load(f)
    with de_sa_path.open("r", encoding="utf-8") as f:
        de_sa_data = json.load(f)

    nsga2_raw = len(nsga2_data["solutions"])
    de_sa_raw = len(de_sa_data["solutions"])

    raw_candidates: list[dict[str, Any]] = []
    rejected_infeasible = 0

    for solver_tag, archive in [("nsga2", nsga2_data), ("de_sa", de_sa_data)]:
        for sol in archive["solutions"]:
            params = [float(x) for x in sol["params"]]
            objs, cons, per_sc = evaluate_policy_across_scenarios(
                params, scenarios, return_timeseries=False
            )
            cv = float(np.sum(np.maximum(0.0, cons)))
            if cv > 0.0:
                rejected_infeasible += 1
                continue

            compact_ps = {k: _compact_scenario_summary(per_sc[k]) for k in SCENARIO_KEYS}
            mean_twh = float(-objs[0])
            mean_def_pct = float(objs[1])
            mean_evap = float(objs[2])
            total_dp = int(sum(compact_ps[k]["dead_pool_months"] for k in SCENARIO_KEYS))

            raw_candidates.append(
                {
                    "solver": solver_tag,
                    "params": params,
                    "objectives": [float(objs[0]), float(objs[1]), float(objs[2])],
                    "constraints": [float(c) for c in cons],
                    "mean_metrics": {
                        "total_twh": mean_twh,
                        "irrigation_deficit_pct": mean_def_pct,
                        "total_evap_bcm": mean_evap,
                        "dead_pool_months": total_dp,
                    },
                    "per_scenario": compact_ps,
                    "strictly_dominates_baseline_md": _strictly_dominates_baseline_md(
                        compact_ps, base_md
                    ),
                }
            )

    deduped = deduplicate_candidates(raw_candidates)
    dedup_objs = np.array([c["objectives"] for c in deduped], dtype=np.float64)
    nd_indices = exact_nondominated_indices(dedup_objs)
    frontier = [deduped[i] for i in nd_indices]

    # Sort frontier deterministically by descending mean_twh for reproducible indexing
    frontier.sort(key=lambda c: (-c["mean_metrics"]["total_twh"], c["mean_metrics"]["irrigation_deficit_pct"]))

    merged_pareto_total = len(frontier)
    merged_from_nsga2 = sum(1 for c in frontier if c["solver"] == "nsga2")
    merged_from_de_sa = sum(1 for c in frontier if c["solver"] == "de_sa")

    featured_map = select_featured_policies(frontier, baseline)
    seed_indices = [
        featured_map["cooperative_balanced"],
        featured_map["energy_first"],
        featured_map["drought_shield"],
    ]

    selected_indices = farthest_point_sample(
        frontier,
        seed_indices=seed_indices,
        total_count=total_pareto_count,
        min_per_solver=6,
    )

    featured_meta = {
        featured_map["cooperative_balanced"]: (
            "cooperative_balanced",
            "Cooperative Balanced",
            "cooperative_balanced",
        ),
        featured_map["energy_first"]: (
            "energy_first",
            "Energy-First",
            "energy_first",
        ),
        featured_map["drought_shield"]: (
            "drought_shield",
            "Drought-Shield",
            "drought_shield",
        ),
    }

    # Order selected policies: 3 featured first, then remaining Pareto points sorted by mean_twh descending
    extra_indices = [i for i in selected_indices if i not in featured_meta]
    extra_indices.sort(key=lambda i: -frontier[i]["mean_metrics"]["total_twh"])

    selected_policies: list[dict[str, Any]] = []
    for f_key in ("cooperative_balanced", "energy_first", "drought_shield"):
        idx = featured_map[f_key]
        pid, label, fkey = featured_meta[idx]
        c = frontier[idx]
        selected_policies.append(
            {
                "id": pid,
                "label": label,
                "role": "featured",
                "featured_key": fkey,
                "solver": c["solver"],
                "strictly_dominates_baseline_md": c["strictly_dominates_baseline_md"],
                "params": c["params"],
                "objectives": c["objectives"],
                "mean_metrics": c["mean_metrics"],
                "per_scenario": c["per_scenario"],
            }
        )

    for rank, idx in enumerate(extra_indices, start=1):
        c = frontier[idx]
        selected_policies.append(
            {
                "id": f"pareto_{rank:02d}",
                "label": f"Pareto Frontier #{rank:02d}",
                "role": "pareto",
                "featured_key": None,
                "solver": c["solver"],
                "strictly_dominates_baseline_md": c["strictly_dominates_baseline_md"],
                "params": c["params"],
                "objectives": c["objectives"],
                "mean_metrics": c["mean_metrics"],
                "per_scenario": c["per_scenario"],
            }
        )

    exported_from_nsga2 = sum(1 for p in selected_policies if p["solver"] == "nsga2")
    exported_from_de_sa = sum(1 for p in selected_policies if p["solver"] == "de_sa")

    solver_stats = {
        "nsga2_raw": nsga2_raw,
        "de_sa_raw": de_sa_raw,
        "rejected_infeasible": rejected_infeasible,
        "deduped_feasible_total": len(deduped),
        "nsga2_evals": int(nsga2_data.get("n_evals", 0)),
        "nsga2_runtime_sec": float(nsga2_data.get("runtime_sec", 0.0)),
        "nsga2_pareto_count": nsga2_raw,
        "de_sa_evals": int(de_sa_data.get("n_evals", 0)),
        "de_sa_runtime_sec": float(de_sa_data.get("runtime_sec", 0.0)),
        "de_sa_pareto_count": de_sa_raw,
        "merged_pareto_total": merged_pareto_total,
        "merged_from_nsga2": merged_from_nsga2,
        "merged_from_de_sa": merged_from_de_sa,
        "exported_pareto_count": len(selected_policies),
        "exported_from_nsga2": exported_from_nsga2,
        "exported_from_de_sa": exported_from_de_sa,
    }

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "init_total_storage_bcm": INIT_TOTAL_STORAGE_BCM,
        "solver_stats": solver_stats,
        "baseline": baseline,
        "featured_policy_ids": {
            "cooperative_balanced": "cooperative_balanced",
            "energy_first": "energy_first",
            "drought_shield": "drought_shield",
        },
        "policies": selected_policies,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print("=" * 88)
    print(f"[solve_swarm] Merged Pareto Frontier -> {output_path}")
    print(
        f"  Raw archives       : NSGA-II={nsga2_raw} ({solver_stats['nsga2_evals']} evals, "
        f"{solver_stats['nsga2_runtime_sec']:.1f}s), DE/SA={de_sa_raw} "
        f"({solver_stats['de_sa_evals']} evals, {solver_stats['de_sa_runtime_sec']:.1f}s)"
    )
    print(
        f"  Feasible / Deduped : {len(raw_candidates)} feasible ({rejected_infeasible} rejected), "
        f"{len(deduped)} unique"
    )
    print(
        f"  Combined Frontier  : {merged_pareto_total} true Pareto points "
        f"(NSGA-II={merged_from_nsga2}, DE/SA={merged_from_de_sa})"
    )
    print(
        f"  Exported Selection : {len(selected_policies)} policies "
        f"(3 featured + {len(extra_indices)} representative; "
        f"NSGA-II={exported_from_nsga2}, DE/SA={exported_from_de_sa})"
    )
    print("-" * 88)
    for pol in [baseline] + selected_policies[:3]:
        mm = pol["mean_metrics"]
        md = pol["per_scenario"]["mega_drought"]
        print(
            f"  {pol['id']:<21s} ({pol['solver']:<11s}) | "
            f"Mean: TWh={mm['total_twh']:6.2f}, Def={mm['irrigation_deficit_pct']:5.3f}%, "
            f"Evap={mm['total_evap_bcm']:6.2f}, DP={mm['dead_pool_months']:2d} | "
            f"MD: TWh={md['total_twh']:6.2f}, Def={md['irrigation_deficit_pct']:5.3f}%, "
            f"Evap={md['total_evap_bcm']:6.2f}, DP={md['dead_pool_months']:2d}"
        )
    print("=" * 88)
    return payload


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Merge NSGA-II and MO-DE/SA Pareto archives and select representative policies."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--merge-only",
        action="store_true",
        help="Skip running solvers and merge existing data/pareto_nsga2.json and data/pareto_de.json.",
    )
    mode.add_argument(
        "--run-solvers",
        action="store_true",
        help="Run opt/nsga2_solver.py and opt/de_sa_solver.py in parallel before merging.",
    )
    parser.add_argument(
        "--count",
        type=int,
        default=20,
        help="Total number of Pareto policies to export (3 featured + remaining representative). Default: 20.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    if args.run_solvers:
        run_solvers_parallel()
    elif not args.merge_only:
        # Default: merge-only if both archives already exist, else run solvers
        if not (NSGA2_PATH.exists() and DE_SA_PATH.exists()):
            run_solvers_parallel()
    else:
        if not (NSGA2_PATH.exists() and DE_SA_PATH.exists()):
            raise FileNotFoundError(
                f"--merge-only requested, but missing solver outputs: {NSGA2_PATH} / {DE_SA_PATH}"
            )

    merge_and_select(total_pareto_count=args.count)


if __name__ == "__main__":
    main()
