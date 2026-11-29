"""Multi-objective NSGA-II optimizer for the 58-parameter Eastern Nile RBF control policy.

Optimizes ``RBFControlPolicy`` from ``opt/policy.py`` across all three 20-year
hydrology scenarios (``normal``, ``mega_drought``, ``whiplash``) using ``pymoo``'s
NSGA-II with stratified Latin Hypercube Sampling (LHS + physically grounded
upstream-storage-banking seeds), Simulated Binary Crossover (SBX), Polynomial
Mutation (PM), and an external archive of all feasible non-dominated solutions
discovered across generations.

Objectives (all minimized):
  1. ``-mean_twh``: negative mean 20-year hydropower generation (TWh)
  2. ``mean_deficit_pct``: mean downstream irrigation deficit (%)
  3. ``mean_evap_bcm``: mean 20-year total basin evaporation loss (BCM)

Constraints (all ``g <= 0``):
  - ``g[0]``: total dead-pool months across all 3 scenarios <= 0
  - ``g[1]``: 0.85 * 171.5 - normal_terminal_storage_bcm <= 0
  - ``g[2]``: normal_midstream_deficit_pct - 5.0 <= 0
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
from pymoo.algorithms.moo.nsga2 import NSGA2
from pymoo.core.problem import Problem
from pymoo.core.sampling import Sampling
from pymoo.operators.crossover.sbx import SBX
from pymoo.operators.mutation.pm import PM
from pymoo.operators.sampling.lhs import LHS
from pymoo.optimize import minimize
from pymoo.termination import get_termination
from pymoo.util.nds.non_dominated_sorting import NonDominatedSorting

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from opt.policy import (  # noqa: E402
    N_PARAMS,
    PARAM_LOWER,
    PARAM_UPPER,
    evaluate_policy_across_scenarios,
)
from sim.scenarios import SCENARIO_KEYS, load_scenarios  # noqa: E402

DEFAULT_OUTPUT_PATH: Path = REPO_ROOT / "data" / "pareto_nsga2.json"

# StaticBaselinePolicy reference metrics on mega_drought for dominance reporting
BASELINE_MEGA_DROUGHT_REF: dict[str, float] = {
    "total_twh": 464.63,
    "irrigation_deficit_pct": 2.45,
    "total_evap_bcm": 247.32,
    "dead_pool_months": 0,
}

PER_SCENARIO_EXPORT_KEYS: tuple[str, ...] = (
    "total_twh",
    "irrigation_deficit_pct",
    "irrigation_deficit_bcm",
    "total_evap_bcm",
    "dead_pool_months",
    "terminal_storage_bcm",
    "midstream_deficit_pct",
    "peak_monthly_deficit_pct",
)


def _build_physical_seed_policies() -> np.ndarray:
    """Construct 6 stationary, scenario-agnostic initial RBF policy seeds.

    Each seed encodes basic Eastern Nile cascade physics (banking storage
    upstream in cooler/higher-head GERD, regulating Roseires above dead pool,
    tracking downstream irrigation demand at High Aswan, and coordinating
    upstream releases when downstream storage is drawn down).
    """
    specs = [
        # (b0, b1, b2, t0, t1, t2, c1_s2, w0_g, w1_g, w2_g, w1_a)
        (-1.8, -1.3, 0.58, 0.04, 0.15, 0.03, 0.40, 1.8, 2.0, -1.5,  0.1),  # high-head GERD + low-evap
        (-1.6, -1.3, 0.62, 0.04, 0.15, 0.02, 0.45, 1.8, 2.0, -1.4,  0.2),  # balanced drought-support
        (-1.3, -1.3, 0.60, 0.04, 0.15, 0.02, 0.50, 1.6, 2.0, -1.0,  0.3),  # low-deficit drought buffer
        (-1.9, -1.4, 0.66, 0.04, 0.15, 0.03, 0.35, 1.9, 2.0, -1.7, -0.1),  # max-energy / min-evap
        (-1.5, -1.2, 0.56, 0.05, 0.15, 0.03, 0.48, 1.5, 2.0, -0.8,  0.2),  # conservative storage
        (-1.7, -1.2, 0.70, 0.04, 0.15, 0.04, 0.32, 1.8, 1.8, -1.6, -0.2),  # aggressive evap reduction
    ]
    seeds: list[np.ndarray] = []
    for b0, b1, b2, t0, t1, t2, c1_s2, w0_g, w1_g, w2_g, w1_a in specs:
        p = np.zeros(N_PARAMS, dtype=np.float64)
        # RBF centers (4 x 5: s0/74, s1/7.4, s2/162, sin, cos)
        p[0:5]   = [0.95, 0.70, 0.50,  0.0,  0.0]   # High GERD -> turbine release
        p[5:10]  = [0.60, 0.70, c1_s2, 0.0,  0.0]   # Low Aswan -> GERD drought support
        p[10:15] = [0.60, 0.70, 0.72,  0.0,  0.0]   # High Aswan -> hold water upstream in GERD
        p[15:20] = [0.55, 0.70, 0.50, -0.5, -0.85]  # Monsoon season modulation
        # RBF widths (4 x 5)
        p[20:25] = [0.25, 1.80, 1.80, 2.00, 2.00]
        p[25:30] = [1.80, 1.80, 0.32, 2.00, 2.00]
        p[30:35] = [1.80, 1.80, 0.35, 2.00, 2.00]
        p[35:40] = [1.80, 1.80, 1.80, 1.20, 1.20]
        # RBF weights (4 x 3)
        p[40:43] = [w0_g,  0.0,  0.0]
        p[43:46] = [w1_g, -0.3, w1_a]
        p[46:49] = [w2_g,  0.0,  0.0]
        p[49:52] = [0.15, -0.1,  0.0]
        # Biases (3)
        p[52:55] = [b0, b1, b2]
        # Dead-pool safety buffers tau (3)
        p[55:58] = [t0, t1, t2]
        seeds.append(np.clip(p, PARAM_LOWER, PARAM_UPPER))
    return np.asarray(seeds, dtype=np.float64)


class StratifiedLHSSampling(Sampling):
    """Latin Hypercube Sampling augmented with a small set of physical policy seeds."""

    def __init__(self, seeds: np.ndarray | None = None) -> None:
        super().__init__()
        self.seeds = seeds if seeds is not None else _build_physical_seed_policies()
        self._lhs = LHS()

    def _do(self, problem: Problem, n_samples: int, **kwargs: Any) -> np.ndarray:
        n_seeds = min(self.seeds.shape[0], n_samples)
        n_lhs = n_samples - n_seeds
        if n_lhs <= 0:
            return self.seeds[:n_samples].copy()
        X_lhs = self._lhs._do(problem, n_lhs, **kwargs)
        X_seeds = np.clip(self.seeds[:n_seeds], problem.xl, problem.xu)
        return np.vstack([X_seeds, X_lhs])


def _extract_non_dominated_indices(F: np.ndarray) -> np.ndarray:
    """Return indices of the non-dominated front (rank 0) for minimized objectives F."""
    if F.shape[0] == 0:
        return np.empty(0, dtype=np.int64)
    nds = NonDominatedSorting()
    front0 = nds.do(F, only_non_dominated_front=True)
    return np.asarray(front0, dtype=np.int64)


def _deduplicate_objectives(
    X: np.ndarray,
    F: np.ndarray,
    decimals: int = 8,
) -> tuple[np.ndarray, np.ndarray]:
    """Remove duplicate solutions with identical objective vectors up to ``decimals``."""
    if F.shape[0] <= 1:
        return X, F
    rounded = np.round(F, decimals=decimals)
    _, unique_idx = np.unique(rounded, axis=0, return_index=True)
    unique_idx = np.sort(unique_idx)
    return X[unique_idx], F[unique_idx]


def _crowding_distance(F: np.ndarray) -> np.ndarray:
    """Compute NSGA-II crowding distances for a non-dominated objective matrix F."""
    n, m = F.shape
    if n <= 2:
        return np.full(n, np.inf, dtype=np.float64)
    dist = np.zeros(n, dtype=np.float64)
    for j in range(m):
        order = np.argsort(F[:, j], kind="mergesort")
        dist[order[0]] = np.inf
        dist[order[-1]] = np.inf
        f_min = F[order[0], j]
        f_max = F[order[-1], j]
        span = f_max - f_min
        if span <= 1e-12:
            continue
        for k in range(1, n - 1):
            dist[order[k]] += (F[order[k + 1], j] - F[order[k - 1], j]) / span
    return dist


def _prune_by_crowding(
    X: np.ndarray,
    F: np.ndarray,
    max_size: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Prune a non-dominated set to ``max_size`` using NSGA-II crowding distance."""
    if X.shape[0] <= max_size:
        return X, F
    keep = np.arange(X.shape[0], dtype=np.int64)
    while keep.size > max_size:
        cd = _crowding_distance(F[keep])
        excess = keep.size - max_size
        batch_drop = max(1, excess // 4)
        finite_count = int(np.sum(np.isfinite(cd)))
        if finite_count > 0:
            batch_drop = min(batch_drop, finite_count)
        drop_local = np.argpartition(cd, batch_drop - 1)[:batch_drop]
        keep = np.delete(keep, drop_local)
    return X[keep], F[keep]


class FeasibleParetoArchive:
    """External archive retaining all feasible non-dominated solutions across generations."""

    def __init__(self, dedup_decimals: int = 8) -> None:
        self.dedup_decimals = dedup_decimals
        self.X: np.ndarray = np.empty((0, N_PARAMS), dtype=np.float64)
        self.F: np.ndarray = np.empty((0, 3), dtype=np.float64)

    def update(self, X_batch: np.ndarray, F_batch: np.ndarray, G_batch: np.ndarray) -> None:
        feas_mask = np.all(G_batch <= 0.0, axis=1)
        if not np.any(feas_mask):
            return
        X_feas = X_batch[feas_mask]
        F_feas = F_batch[feas_mask]

        if self.X.shape[0] == 0:
            X_comb = X_feas
            F_comb = F_feas
        else:
            X_comb = np.vstack([self.X, X_feas])
            F_comb = np.vstack([self.F, F_feas])

        front_idx = _extract_non_dominated_indices(F_comb)
        X_nd = X_comb[front_idx]
        F_nd = F_comb[front_idx]
        self.X, self.F = _deduplicate_objectives(X_nd, F_nd, decimals=self.dedup_decimals)


class ReservoirControlProblem(Problem):
    """pymoo batch Problem wrapping ``evaluate_policy_across_scenarios``."""

    def __init__(
        self,
        scenarios: dict[str, dict[str, Any]],
        archive: FeasibleParetoArchive,
    ) -> None:
        super().__init__(
            n_var=N_PARAMS,
            n_obj=3,
            n_ieq_constr=3,
            xl=PARAM_LOWER.copy(),
            xu=PARAM_UPPER.copy(),
        )
        self.scenarios = scenarios
        self.archive = archive
        self.n_evals: int = 0
        self.n_feasible_evals: int = 0

    def _evaluate(self, X: np.ndarray, out: dict[str, Any], *args: Any, **kwargs: Any) -> None:
        n = X.shape[0]
        F = np.empty((n, 3), dtype=np.float64)
        G = np.empty((n, 3), dtype=np.float64)
        X_clipped = np.clip(X, PARAM_LOWER, PARAM_UPPER)

        for i in range(n):
            obj, constr, _ = evaluate_policy_across_scenarios(X_clipped[i], self.scenarios)
            F[i] = obj
            G[i] = constr

        self.n_evals += n
        self.n_feasible_evals += int(np.sum(np.all(G <= 0.0, axis=1)))
        self.archive.update(X_clipped, F, G)

        out["F"] = F
        out["G"] = G


def _format_per_scenario(per_scenario_raw: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    formatted: dict[str, dict[str, Any]] = {}
    for sc_key in SCENARIO_KEYS:
        raw = per_scenario_raw[sc_key]
        entry: dict[str, Any] = {}
        for k in PER_SCENARIO_EXPORT_KEYS:
            val = raw[k]
            entry[k] = int(val) if k == "dead_pool_months" else float(val)
        formatted[sc_key] = entry
    return formatted


def dominates_baseline_mega_drought(sol: dict[str, Any]) -> bool:
    """Return True if solution strictly dominates StaticBaselinePolicy on mega_drought."""
    md = sol["per_scenario"]["mega_drought"]
    return (
        md["total_twh"] > BASELINE_MEGA_DROUGHT_REF["total_twh"]
        and md["irrigation_deficit_pct"] < BASELINE_MEGA_DROUGHT_REF["irrigation_deficit_pct"]
        and md["total_evap_bcm"] < BASELINE_MEGA_DROUGHT_REF["total_evap_bcm"]
        and md["dead_pool_months"] == 0
    )


def run_nsga2(
    *,
    pop_size: int = 120,
    n_gen: int = 150,
    seed: int = 42,
    sbx_prob: float = 0.9,
    sbx_eta: float = 12.0,
    pm_prob: float = 0.95,
    pm_prob_var: float = 1.5 / N_PARAMS,
    pm_eta: float = 15.0,
    use_physical_seeds: bool = True,
    max_archive: int | None = 250,
    output_path: str | Path = DEFAULT_OUTPUT_PATH,
    verbose: bool = True,
) -> dict[str, Any]:
    """Run NSGA-II across all 3 scenarios, save ``data/pareto_nsga2.json``, and return payload."""
    scenarios = load_scenarios()
    archive = FeasibleParetoArchive(dedup_decimals=8)
    problem = ReservoirControlProblem(scenarios=scenarios, archive=archive)

    sampling: Sampling = StratifiedLHSSampling() if use_physical_seeds else LHS()
    algorithm = NSGA2(
        pop_size=pop_size,
        sampling=sampling,
        crossover=SBX(prob=sbx_prob, eta=sbx_eta),
        mutation=PM(prob=pm_prob, prob_var=pm_prob_var, eta=pm_eta),
        eliminate_duplicates=True,
    )
    termination = get_termination("n_gen", n_gen)

    t0 = time.perf_counter()
    res = minimize(
        problem,
        algorithm,
        termination,
        seed=seed,
        save_history=False,
        verbose=False,
    )
    runtime_sec = time.perf_counter() - t0

    # Also merge res.opt feasible individuals into the external archive (belt-and-suspenders)
    if res.opt is not None and len(res.opt) > 0:
        X_opt = np.clip(np.atleast_2d(res.opt.get("X")), PARAM_LOWER, PARAM_UPPER)
        F_opt = np.atleast_2d(res.opt.get("F"))
        G_opt = np.atleast_2d(res.opt.get("G"))
        if G_opt.ndim == 2 and G_opt.shape[0] == X_opt.shape[0]:
            archive.update(X_opt, F_opt, G_opt)

    X_nd = archive.X
    F_nd = archive.F
    raw_nd_count = int(X_nd.shape[0])

    if max_archive is not None and X_nd.shape[0] > max_archive:
        X_nd, F_nd = _prune_by_crowding(X_nd, F_nd, max_size=max_archive)

    # Sort deterministically by mean_twh descending (objectives[0] ascending), then deficit ascending
    order = (
        np.lexsort((F_nd[:, 2], F_nd[:, 1], F_nd[:, 0]))
        if F_nd.shape[0] > 0
        else np.empty(0, dtype=np.int64)
    )
    X_nd = X_nd[order]
    F_nd = F_nd[order]

    # Re-evaluate every exported solution to guarantee 100% consistency & strict feasibility
    solutions: list[dict[str, Any]] = []
    for x in X_nd:
        x_clipped = np.clip(x, PARAM_LOWER, PARAM_UPPER)
        obj, constr, per_sc_raw = evaluate_policy_across_scenarios(x_clipped, scenarios)
        if not np.all(constr <= 0.0):
            raise RuntimeError(f"Exported solution violated constraints: {constr}")

        per_sc = _format_per_scenario(per_sc_raw)
        total_dp = int(sum(per_sc[k]["dead_pool_months"] for k in SCENARIO_KEYS))
        sol = {
            "solver": "nsga2",
            "params": [float(v) for v in x_clipped],
            "objectives": [float(obj[0]), float(obj[1]), float(obj[2])],
            "mean_metrics": {
                "total_twh": float(-obj[0]),
                "irrigation_deficit_pct": float(obj[1]),
                "total_evap_bcm": float(obj[2]),
                "dead_pool_months": total_dp,
            },
            "per_scenario": per_sc,
        }
        solutions.append(sol)

    # Final dominance verification on exported solutions
    if solutions:
        F_final = np.array([s["objectives"] for s in solutions], dtype=np.float64)
        nd_check = _extract_non_dominated_indices(F_final)
        if nd_check.size != len(solutions):
            solutions = [solutions[i] for i in nd_check]

    payload: dict[str, Any] = {
        "solver": "nsga2",
        "seed": int(seed),
        "n_evals": int(problem.n_evals),
        "runtime_sec": round(float(runtime_sec), 3),
        "solutions": solutions,
    }

    out_path = Path(output_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    if verbose:
        _print_summary(
            payload=payload,
            raw_nd_count=raw_nd_count,
            n_feasible_evals=problem.n_feasible_evals,
            out_path=out_path,
        )

    return payload


def _print_summary(
    *,
    payload: dict[str, Any],
    raw_nd_count: int,
    n_feasible_evals: int,
    out_path: Path,
) -> None:
    sols = payload["solutions"]
    n_sols = len(sols)
    n_evals = payload["n_evals"]
    runtime = payload["runtime_sec"]
    ms_per_eval = 1000.0 * runtime / max(n_evals, 1)

    print("=" * 84)
    print(
        f"NSGA-II Complete | seed={payload['seed']} | evals={n_evals} "
        f"(feasible={n_feasible_evals}, {100.0 * n_feasible_evals / max(n_evals, 1):.1f}%) | "
        f"runtime={runtime:.2f}s ({ms_per_eval:.2f} ms/eval)"
    )
    print(f"Non-dominated feasible archive: raw={raw_nd_count}, exported={n_sols} -> {out_path}")

    if n_sols == 0:
        print("WARNING: No feasible solutions found!")
        return

    twhs = [s["mean_metrics"]["total_twh"] for s in sols]
    defs = [s["mean_metrics"]["irrigation_deficit_pct"] for s in sols]
    evaps = [s["mean_metrics"]["total_evap_bcm"] for s in sols]

    print(
        f"Mean 3-Scenario Ranges:\n"
        f"  total_twh              : [{min(twhs):.2f}, {max(twhs):.2f}] TWh\n"
        f"  irrigation_deficit_pct : [{min(defs):.3f}, {max(defs):.3f}] %\n"
        f"  total_evap_bcm         : [{min(evaps):.2f}, {max(evaps):.2f}] BCM"
    )

    dom_md = [s for s in sols if dominates_baseline_mega_drought(s)]
    print(
        f"Mega-Drought StaticBaselinePolicy Dominance "
        f"(twh>{BASELINE_MEGA_DROUGHT_REF['total_twh']}, "
        f"def<{BASELINE_MEGA_DROUGHT_REF['irrigation_deficit_pct']}%, "
        f"evap<{BASELINE_MEGA_DROUGHT_REF['total_evap_bcm']}, dp=0): "
        f"{len(dom_md)}/{n_sols} solutions"
    )

    best_twh = max(sols, key=lambda s: s["mean_metrics"]["total_twh"])
    best_def = min(sols, key=lambda s: s["mean_metrics"]["irrigation_deficit_pct"])
    best_evap = min(sols, key=lambda s: s["mean_metrics"]["total_evap_bcm"])

    for label, s in [
        ("Max Mean Energy ", best_twh),
        ("Min Mean Deficit", best_def),
        ("Min Mean Evap   ", best_evap),
    ]:
        mm = s["mean_metrics"]
        md = s["per_scenario"]["mega_drought"]
        nm = s["per_scenario"]["normal"]
        print(
            f"  {label}: mean(twh={mm['total_twh']:.2f}, def={mm['irrigation_deficit_pct']:.3f}%, "
            f"evap={mm['total_evap_bcm']:.2f}) | "
            f"mega_drought(twh={md['total_twh']:.2f}, def={md['irrigation_deficit_pct']:.3f}%, "
            f"evap={md['total_evap_bcm']:.2f}, dp={md['dead_pool_months']}) | "
            f"normal(termS={nm['terminal_storage_bcm']:.1f}, midDef={nm['midstream_deficit_pct']:.2f}%)"
        )

    if dom_md:
        best_md_twh = max(dom_md, key=lambda s: s["per_scenario"]["mega_drought"]["total_twh"])
        best_md_def = min(dom_md, key=lambda s: s["per_scenario"]["mega_drought"]["irrigation_deficit_pct"])
        best_md_evap = min(dom_md, key=lambda s: s["per_scenario"]["mega_drought"]["total_evap_bcm"])
        for label, s in [
            ("MD Dom Max-TWh  ", best_md_twh),
            ("MD Dom Min-Def  ", best_md_def),
            ("MD Dom Min-Evap ", best_md_evap),
        ]:
            mm = s["mean_metrics"]
            md = s["per_scenario"]["mega_drought"]
            print(
                f"  {label}: mean(twh={mm['total_twh']:.2f}, def={mm['irrigation_deficit_pct']:.3f}%, "
                f"evap={mm['total_evap_bcm']:.2f}) | "
                f"mega_drought(twh={md['total_twh']:.2f}, def={md['irrigation_deficit_pct']:.3f}%, "
                f"evap={md['total_evap_bcm']:.2f}, dp={md['dead_pool_months']})"
            )
    print("=" * 84)


def main() -> None:
    run_nsga2(
        pop_size=120,
        n_gen=150,
        seed=42,
        sbx_prob=0.9,
        sbx_eta=12.0,
        pm_prob=0.95,
        pm_prob_var=1.5 / N_PARAMS,
        pm_eta=15.0,
        use_physical_seeds=True,
        max_archive=250,
        output_path=DEFAULT_OUTPUT_PATH,
        verbose=True,
    )


if __name__ == "__main__":
    main()
