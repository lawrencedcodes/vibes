"""Multi-Objective Differential Evolution + Simulated Annealing (MO-DE/SA)
optimizer for the 58-parameter Eastern Nile RBF reservoir control policy.

Algorithm overview (independent algorithmic family from NSGA-II):
  - Stage 1: Multi-Objective Differential Evolution (MOEA/D-DE + SHADE)
    combining DE/rand/1/bin and DE/current-to-pbest/1/bin with neighborhood
    mating (delta=0.85), success-history adaptive (F, CR) memory, polynomial
    mutation, Deb's feasibility-first selection, augmented Tchebycheff
    scalarization over a diverse 3D weight-vector lattice, and an external
    feasible Pareto archive pruned iteratively by crowding distance (cap=150).
  - Stage 2: Multi-Objective Simulated Annealing (MOSA) local polish on
    12 selected archive members (objective extremes, balanced knee, pairwise
    trade-offs, and mega-drought-dominating candidates) using adaptive
    structured coordinate/block/cascade Gaussian perturbations and Pareto +
    Boltzmann acceptance into the global archive.

Outputs feasible non-dominated Pareto front to ``data/pareto_de.json``.
"""

from __future__ import annotations

import json
import math
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

# Ensure repository root is importable when invoked as `python opt/de_sa_solver.py`
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from opt.policy import (  # noqa: E402
    N_PARAMS,
    PARAM_LOWER,
    PARAM_UPPER,
    evaluate_policy_across_scenarios,
)
from sim.scenarios import SCENARIO_KEYS, load_scenarios  # noqa: E402

SOLVER_NAME: str = "de_sa"
DEFAULT_SEED: int = 1337
DEFAULT_OUTPUT_PATH: Path = _REPO_ROOT / "data" / "pareto_de.json"

PARAM_SPAN: np.ndarray = PARAM_UPPER - PARAM_LOWER

# StaticBaselinePolicy reference metrics on mega_drought (for dominance reporting)
BASELINE_MEGA_DROUGHT = {
    "total_twh": 464.63,
    "irrigation_deficit_pct": 2.45,
    "total_evap_bcm": 247.32,
    "dead_pool_months": 16,
}

# Constraint normalization scales for Deb's aggregate constraint violation
_CV_SCALES = np.array([1.0, 10.0, 1.0], dtype=np.float64)

# Minimum normalization spans for objectives [-mean_twh, mean_def_pct, mean_evap_bcm]
_MIN_OBJ_SPAN = np.array([12.0, 0.4, 12.0], dtype=np.float64)

# Structured parameter blocks for Stage 2 MOSA perturbations
_RBF_UNIT_BLOCKS: tuple[np.ndarray, ...] = tuple(
    np.array(
        list(range(k * 5, (k + 1) * 5))
        + list(range(20 + k * 5, 20 + (k + 1) * 5))
        + list(range(40 + k * 3, 40 + (k + 1) * 3)),
        dtype=np.int64,
    )
    for k in range(4)
)
_RESERVOIR_OUTPUT_BLOCKS: tuple[np.ndarray, ...] = (
    # Reservoir 0 (GERD): 4 weights + bias + tau
    np.array([40, 43, 46, 49, 52, 55], dtype=np.int64),
    # Reservoir 1 (Roseires): 4 weights + bias + tau
    np.array([41, 44, 47, 50, 53, 56], dtype=np.int64),
    # Reservoir 2 (High Aswan): 4 weights + bias + tau
    np.array([42, 45, 48, 51, 54, 57], dtype=np.int64),
)
# Coordinated GERD + High Aswan cascade block (upstream highland storage <-> downstream delivery)
_CASCADE_GERD_ASWAN_BLOCK: np.ndarray = np.array(
    [40, 42, 43, 45, 46, 48, 49, 51, 52, 54, 55, 57], dtype=np.int64
)
_OUTPUT_HEAD_BLOCK: np.ndarray = np.arange(40, 58, dtype=np.int64)


@dataclass
class Candidate:
    """Evaluated policy candidate in normalized [0, 1]^58 and physical parameter space."""

    u: np.ndarray  # normalized parameters in [0, 1]^N_PARAMS
    params: np.ndarray  # physical parameters in [PARAM_LOWER, PARAM_UPPER]
    objectives: np.ndarray  # shape (3,): [-mean_twh, mean_def_pct, mean_evap_bcm]
    constraints: np.ndarray  # shape (3,): g <= 0
    cv: float  # scalarized constraint violation (0.0 iff feasible)
    per_scenario: dict[str, dict[str, Any]]

    @property
    def feasible(self) -> bool:
        return self.cv <= 0.0


def _u_to_params(u: np.ndarray) -> np.ndarray:
    return PARAM_LOWER + np.clip(u, 0.0, 1.0) * PARAM_SPAN


def _constraint_violation(g: np.ndarray) -> float:
    if g[0] <= 0.0 and g[1] <= 0.0 and g[2] <= 0.0:
        return 0.0
    pos = np.maximum(g, 0.0)
    return float(np.sum(pos / _CV_SCALES))


def _dominates(f_a: np.ndarray, f_b: np.ndarray) -> bool:
    """True iff f_a Pareto-dominates f_b (all objectives minimized)."""
    return (
        f_a[0] <= f_b[0]
        and f_a[1] <= f_b[1]
        and f_a[2] <= f_b[2]
        and (f_a[0] < f_b[0] or f_a[1] < f_b[1] or f_a[2] < f_b[2])
    )


def _dominates_baseline_mega_drought(cand: Candidate) -> bool:
    md = cand.per_scenario["mega_drought"]
    return (
        md["total_twh"] > BASELINE_MEGA_DROUGHT["total_twh"]
        and md["irrigation_deficit_pct"] < BASELINE_MEGA_DROUGHT["irrigation_deficit_pct"]
        and md["total_evap_bcm"] < BASELINE_MEGA_DROUGHT["total_evap_bcm"]
        and md["dead_pool_months"] == 0
    )


def _mega_drought_margin_score(cand: Candidate) -> float:
    """Lower is better; negative values indicate strict dominance over baseline on mega_drought."""
    md = cand.per_scenario["mega_drought"]
    d_twh = (BASELINE_MEGA_DROUGHT["total_twh"] - md["total_twh"]) / 20.0
    d_def = (md["irrigation_deficit_pct"] - BASELINE_MEGA_DROUGHT["irrigation_deficit_pct"]) / 1.0
    d_evap = (md["total_evap_bcm"] - BASELINE_MEGA_DROUGHT["total_evap_bcm"]) / 20.0
    return max(d_twh, d_def, d_evap) + 0.12 * (d_twh + d_def + d_evap)


def _compute_crowding_distances(objs: np.ndarray) -> np.ndarray:
    """Standard crowding distance on an (N, M) objective matrix."""
    n, m = objs.shape
    if n == 0:
        return np.empty(0, dtype=np.float64)
    if n <= 2:
        return np.full(n, np.inf, dtype=np.float64)

    dist = np.zeros(n, dtype=np.float64)
    for j in range(m):
        order = np.argsort(objs[:, j], kind="mergesort")
        dist[order[0]] = np.inf
        dist[order[-1]] = np.inf
        span = objs[order[-1], j] - objs[order[0], j]
        if span <= 1e-12:
            continue
        inv_span = 1.0 / span
        for k in range(1, n - 1):
            if math.isinf(dist[order[k]]):
                continue
            dist[order[k]] += (objs[order[k + 1], j] - objs[order[k - 1], j]) * inv_span
    return dist


class ParetoArchive:
    """External archive of feasible Pareto-non-dominated solutions with
    iterative crowding-distance pruning when size exceeds ``max_size``.
    """

    def __init__(self, max_size: int = 150) -> None:
        self.max_size = max_size
        self.members: list[Candidate] = []
        self._objs: np.ndarray = np.empty((0, 3), dtype=np.float64)
        self._dirty: bool = False

    def __len__(self) -> int:
        return len(self.members)

    def _sync_objs(self) -> np.ndarray:
        if self._dirty or len(self._objs) != len(self.members):
            if self.members:
                self._objs = np.vstack([c.objectives for c in self.members])
            else:
                self._objs = np.empty((0, 3), dtype=np.float64)
            self._dirty = False
        return self._objs

    def try_add(self, cand: Candidate) -> bool:
        """Insert ``cand`` if feasible and not dominated by any archive member."""
        if not cand.feasible:
            return False

        f = cand.objectives
        if not self.members:
            self.members.append(cand)
            self._dirty = True
            return True

        objs = self._sync_objs()
        # Reject if any existing member dominates or is virtually identical to cand
        le_all = np.all(objs <= f, axis=1)
        if np.any(le_all):
            lt_any = np.any(objs < f, axis=1)
            if np.any(le_all & lt_any):
                return False
            if np.any(np.max(np.abs(objs - f), axis=1) < 1e-9):
                return False

        # Remove any existing members dominated by cand
        dom_by_new = np.all(f <= objs, axis=1) & np.any(f < objs, axis=1)
        if np.any(dom_by_new):
            keep_idx = np.flatnonzero(~dom_by_new)
            self.members = [self.members[i] for i in keep_idx]
        self.members.append(cand)
        self._dirty = True
        return True

    def prune(self) -> None:
        """Iteratively remove the most crowded interior member until size <= max_size."""
        if len(self.members) <= self.max_size:
            return

        objs = self._sync_objs()
        keep = list(range(len(self.members)))
        while len(keep) > self.max_size:
            sub_objs = objs[keep]
            cd = _compute_crowding_distances(sub_objs)
            worst_pos = int(np.argmin(cd))
            keep.pop(worst_pos)

        self.members = [self.members[i] for i in keep]
        self._dirty = True

    def normalization_bounds(self) -> tuple[np.ndarray, np.ndarray]:
        """Return utopian reference ``(z_utop, scale)`` from archive for Tchebycheff scalarization.

        Offsets ``z_utop`` strictly below ``z_min`` by ``0.25 * scale`` so that
        ``(f - z_utop) / scale`` remains strictly positive everywhere on the front
        and extreme/near-ideal improvements always drive ``max_j w_j * norm_j``.
        """
        if not self.members:
            z_min = np.array([-530.0, 0.0, 220.0], dtype=np.float64)
            scale = np.array([50.0, 2.5, 60.0], dtype=np.float64)
            return z_min - 0.25 * scale, scale
        objs = self._sync_objs()
        z_min = np.min(objs, axis=0)
        if len(objs) >= 6:
            z_max = np.percentile(objs, 85, axis=0)
        else:
            z_max = np.max(objs, axis=0)
        span = np.maximum(z_max - z_min, _MIN_OBJ_SPAN)
        # Keep deficit resolution crisp in the critical 0%-3% range
        span[1] = min(span[1], 3.0)
        z_utop = z_min - 0.25 * span
        return z_utop, span

    def objectives_matrix(self) -> np.ndarray:
        return self._sync_objs()


def _build_weight_vectors(n_pop: int) -> np.ndarray:
    """Construct ``n_pop`` diverse 3D weight vectors on the simplex.

    Combines a uniform Das-Dennis simplex lattice (H=10 -> 66 vectors) with
    14 targeted trade-off vectors emphasizing Max-Energy, Min-Deficit/Drought-Shield,
    Min-Evaporation, Balanced Compromise, and mega-drought dominance corridors.
    """
    h = 10
    lattice: list[list[float]] = []
    for i in range(h + 1):
        for j in range(h + 1 - i):
            k = h - i - j
            lattice.append([i / h, j / h, k / h])

    extra = [
        # Extreme anchors
        [0.98, 0.01, 0.01],
        [0.01, 0.98, 0.01],
        [0.01, 0.01, 0.98],
        # High-energy + low-deficit corridor (key for dominating baseline on mega_drought)
        [0.52, 0.44, 0.04],
        [0.45, 0.48, 0.07],
        [0.36, 0.56, 0.08],
        [0.25, 0.68, 0.07],
        # Balanced compromise sweet spots
        [0.38, 0.40, 0.22],
        [0.34, 0.34, 0.32],
        [0.44, 0.36, 0.20],
        [0.30, 0.46, 0.24],
        # Low-deficit + low-evap drought-shield corridor
        [0.12, 0.56, 0.32],
        [0.10, 0.44, 0.46],
        # High-energy + low-evap highland-storage corridor
        [0.52, 0.10, 0.38],
    ]

    weights = np.array(lattice + extra, dtype=np.float64)
    if len(weights) > n_pop:
        weights = weights[:n_pop]
    elif len(weights) < n_pop:
        rng_w = np.random.default_rng(7919)
        pad = rng_w.dirichlet(np.ones(3), size=n_pop - len(weights))
        weights = np.vstack([weights, pad])

    weights = np.maximum(weights, 1e-3)
    weights /= np.sum(weights, axis=1, keepdims=True)
    return weights


def _tchebycheff_score(
    f: np.ndarray,
    w: np.ndarray,
    z_min: np.ndarray,
    scale: np.ndarray,
    rho: float = 0.02,
) -> float:
    """Augmented Tchebycheff scalarization (lower is better)."""
    norm = (f - z_min) / scale
    weighted = w * norm
    return float(np.max(weighted) + rho * np.sum(weighted))


def _tchebycheff_batch(
    objs: np.ndarray,
    w: np.ndarray,
    z_min: np.ndarray,
    scale: np.ndarray,
    rho: float = 0.02,
) -> np.ndarray:
    norm = (objs - z_min) / scale
    weighted = norm * w
    return np.max(weighted, axis=1) + rho * np.sum(weighted, axis=1)


def _lhs_initial_population(n_pop: int, rng: np.random.Generator) -> np.ndarray:
    """Latin Hypercube Sampling in [0, 1]^N_PARAMS plus physically diverse seeded starts."""
    n_seeded = min(14, n_pop // 5)
    n_lhs = n_pop - n_seeded

    u_lhs = np.empty((n_lhs, N_PARAMS), dtype=np.float64)
    for d in range(N_PARAMS):
        perm = rng.permutation(n_lhs)
        u_lhs[:, d] = (perm + rng.random(n_lhs)) / n_lhs

    # Physically diverse seeded regimes in [0, 1]^58:
    # (b0_u, b1_u, b2_u, tau0_u, tau1_u, tau2_u)
    # Note: tau_u >= 0.08 => tau >= 0.02 => full dead-pool cap_str=1.0 while minimizing unnecessary hedging.
    regime_specs = [
        (0.26, 0.45, 0.78, 0.35, 0.25, 0.12),  # High GERD head + tight Aswan delivery
        (0.32, 0.42, 0.82, 0.40, 0.25, 0.10),  # Max-delivery + high head (mega-drought sweet spot)
        (0.20, 0.40, 0.72, 0.45, 0.30, 0.14),  # Highland storage (low evap) + strong delivery
        (0.38, 0.50, 0.85, 0.30, 0.20, 0.09),  # Min-deficit irrigation priority
        (0.22, 0.38, 0.60, 0.65, 0.55, 0.35),  # Conservative drought shield
        (0.42, 0.52, 0.72, 0.28, 0.25, 0.15),  # Max-energy balanced
        (0.16, 0.48, 0.58, 0.40, 0.30, 0.22),  # Min-evaporation highland retention
        (0.30, 0.35, 0.76, 0.50, 0.35, 0.16),  # Drought-resilient balanced
        (0.24, 0.55, 0.68, 0.30, 0.25, 0.18),  # Flexible midstream buffer
        (0.36, 0.44, 0.66, 0.45, 0.35, 0.20),  # Energy-tilted compromise
        (0.28, 0.45, 0.88, 0.55, 0.30, 0.10),  # Ultra-low deficit anchor
        (0.14, 0.50, 0.50, 0.50, 0.40, 0.28),  # Ultra-low evaporation anchor
        (0.34, 0.48, 0.74, 0.22, 0.22, 0.12),  # Tight guard all reservoirs
        (0.28, 0.50, 0.70, 0.40, 0.40, 0.25),  # Neutral balanced anchor
    ]

    u_seed = rng.uniform(0.15, 0.85, size=(n_seeded, N_PARAMS))
    for idx in range(n_seeded):
        b0, b1, b2, t0, t1, t2 = regime_specs[idx % len(regime_specs)]
        u_seed[idx, 40:52] = np.clip(0.5 + rng.normal(0.0, 0.14, size=12), 0.05, 0.95)
        u_seed[idx, 52:55] = np.clip(
            np.array([b0, b1, b2]) + rng.normal(0.0, 0.03, size=3), 0.02, 0.98
        )
        u_seed[idx, 55:58] = np.clip(
            np.array([t0, t1, t2]) + rng.normal(0.0, 0.03, size=3), 0.08, 0.98
        )

    return np.vstack([u_lhs, u_seed])


def _repair_bounds_jade(v: np.ndarray, parent: np.ndarray) -> np.ndarray:
    """JADE midpoint bound repair into [0, 1]^N_PARAMS."""
    low_mask = v < 0.0
    if np.any(low_mask):
        v[low_mask] = 0.5 * parent[low_mask]
    high_mask = v > 1.0
    if np.any(high_mask):
        v[high_mask] = 0.5 * (1.0 + parent[high_mask])
    return np.clip(v, 0.0, 1.0)


def _repair_bounds_reflect(v: np.ndarray) -> np.ndarray:
    """Reflective bound repair into [0, 1]^N_PARAMS for SA proposals."""
    low = v < 0.0
    if np.any(low):
        v[low] = -v[low]
    high = v > 1.0
    if np.any(high):
        v[high] = 2.0 - v[high]
    return np.clip(v, 0.0, 1.0)


def _polynomial_mutation(
    u: np.ndarray,
    rng: np.random.Generator,
    pm: float = 1.5 / N_PARAMS,
    eta_m: float = 20.0,
) -> np.ndarray:
    """Standard bounded polynomial mutation in [0, 1]^N_PARAMS (MOEA/D-DE style)."""
    mask = rng.random(N_PARAMS) < pm
    if not np.any(mask):
        return u

    out = u.copy()
    idx = np.flatnonzero(mask)
    y = out[idx]
    r = rng.random(len(idx))
    inv_eta = 1.0 / (eta_m + 1.0)

    low = r < 0.5
    delta = np.empty_like(y)

    if np.any(low):
        yl = y[low]
        rl = r[low]
        xy = 1.0 - yl
        val = 2.0 * rl + (1.0 - 2.0 * rl) * (xy ** (eta_m + 1.0))
        delta[low] = (val**inv_eta) - 1.0

    high = ~low
    if np.any(high):
        yh = y[high]
        rh = r[high]
        xy = 1.0 - yh
        val = 2.0 * (1.0 - rh) + 2.0 * (rh - 0.5) * (yh ** (eta_m + 1.0))
        delta[high] = 1.0 - (val**inv_eta)

    out[idx] = np.clip(y + delta, 0.0, 1.0)
    return out


def _deb_prefers(
    trial: Candidate,
    target: Candidate,
    w: np.ndarray,
    z_min: np.ndarray,
    scale: np.ndarray,
) -> bool:
    """Deb's feasibility-first comparison with Pareto + augmented Tchebycheff tie-break."""
    if trial.feasible and not target.feasible:
        return True
    if not trial.feasible and target.feasible:
        return False
    if not trial.feasible and not target.feasible:
        return trial.cv < target.cv

    # Both feasible: strict Pareto dominance first
    if _dominates(trial.objectives, target.objectives):
        return True
    if _dominates(target.objectives, trial.objectives):
        return False

    return _tchebycheff_score(trial.objectives, w, z_min, scale) < _tchebycheff_score(
        target.objectives, w, z_min, scale
    )


def _select_mosa_seeds(
    archive: ParetoArchive,
    n_seeds: int = 12,
) -> list[tuple[Candidate, np.ndarray, str]]:
    """Select ~12 diverse archive members for Stage 2 MOSA local polish."""
    members = archive.members
    if not members:
        return []

    objs = archive.objectives_matrix()
    z_min, scale = archive.normalization_bounds()

    selected_info: list[tuple[Candidate, np.ndarray, str]] = []
    used: set[int] = set()

    def _add_idx(idx: int, w: np.ndarray, label: str) -> None:
        if idx not in used:
            used.add(idx)
            w_norm = np.maximum(w, 1e-3)
            w_norm = w_norm / np.sum(w_norm)
            selected_info.append((members[idx], w_norm, label))

    # 1. Three objective extremes
    _add_idx(int(np.argmin(objs[:, 0])), np.array([0.92, 0.04, 0.04]), "max_energy")

    min_def = float(np.min(objs[:, 1]))
    near_min_def = np.flatnonzero(objs[:, 1] <= min_def + 0.05)
    if len(near_min_def) > 1:
        sub_scores = _tchebycheff_batch(
            objs[near_min_def], np.array([0.55, 0.10, 0.35]), z_min, scale
        )
        best_def_idx = int(near_min_def[int(np.argmin(sub_scores))])
    else:
        best_def_idx = int(np.argmin(objs[:, 1]))
    _add_idx(best_def_idx, np.array([0.06, 0.88, 0.06]), "min_deficit")
    _add_idx(int(np.argmin(objs[:, 2])), np.array([0.04, 0.04, 0.92]), "min_evap")

    # 2. Best mega_drought-dominating (or closest) candidates (up to 4 diverse seeds)
    md_scores = np.array([_mega_drought_margin_score(c) for c in members], dtype=np.float64)
    md_order = np.argsort(md_scores)
    md_weights = [
        np.array([0.48, 0.44, 0.08]),
        np.array([0.55, 0.35, 0.10]),
        np.array([0.36, 0.52, 0.12]),
        np.array([0.40, 0.36, 0.24]),
    ]
    md_added = 0
    for idx in md_order:
        if md_added >= 4:
            break
        if int(idx) not in used:
            _add_idx(int(idx), md_weights[md_added], f"mega_drought_{md_added + 1}")
            md_added += 1

    # 3. Balanced knee and pairwise trade-off targets
    tradeoff_specs = [
        (np.array([0.34, 0.33, 0.33]), "balanced_knee"),
        (np.array([0.46, 0.46, 0.08]), "energy_deficit_knee"),
        (np.array([0.08, 0.46, 0.46]), "deficit_evap_knee"),
        (np.array([0.48, 0.08, 0.44]), "energy_evap_knee"),
    ]
    for w_vec, label in tradeoff_specs:
        if len(selected_info) >= n_seeds:
            break
        scores = _tchebycheff_batch(objs, w_vec, z_min, scale)
        for idx in np.argsort(scores):
            if int(idx) not in used:
                _add_idx(int(idx), w_vec, label)
                break

    # 4. Fill remaining slots with highest crowding-distance interior solutions
    if len(selected_info) < n_seeds:
        cd = _compute_crowding_distances(objs)
        finite_cd = np.where(np.isinf(cd), -1.0, cd)
        for idx in np.argsort(-finite_cd):
            if len(selected_info) >= n_seeds:
                break
            if int(idx) not in used:
                norm_pos = np.clip((objs[int(idx)] - z_min) / scale, 0.05, 2.0)
                w_local = 1.0 / norm_pos
                _add_idx(int(idx), w_local, f"crowded_gap_{len(selected_info) + 1}")

    return selected_info[:n_seeds]


def _propose_sa_move(
    u: np.ndarray,
    sigma: float,
    rng: np.random.Generator,
) -> np.ndarray:
    """Structured adaptive Gaussian coordinate/block/cascade perturbation in [0, 1]^58."""
    v = u.copy()
    r = rng.random()

    if r < 0.30:
        # Per-reservoir output block (weights + bias + tau for GERD, Roseires, or Aswan)
        block = _RESERVOIR_OUTPUT_BLOCKS[int(rng.integers(0, 3))]
        v[block] += rng.normal(0.0, sigma, size=len(block))
    elif r < 0.48:
        # Coordinated GERD + Aswan cascade move (coupled upstream storage <-> downstream hedging)
        k_sub = int(rng.integers(4, 9))
        idx = rng.choice(_CASCADE_GERD_ASWAN_BLOCK, size=k_sub, replace=False)
        v[idx] += rng.normal(0.0, sigma * 0.95, size=k_sub)
    elif r < 0.70:
        # Single RBF unit block (centers + widths + output weights)
        block = _RBF_UNIT_BLOCKS[int(rng.integers(0, 4))]
        if rng.random() < 0.5:
            k_sub = int(rng.integers(3, 8))
            idx = rng.choice(block, size=k_sub, replace=False)
        else:
            idx = block
        v[idx] += rng.normal(0.0, sigma * 1.15, size=len(idx))
    elif r < 0.90:
        # Sparse coordinate perturbation (1 to 4 random coordinates)
        k_coords = int(rng.integers(1, 5))
        idx = rng.choice(N_PARAMS, size=k_coords, replace=False)
        v[idx] += rng.normal(0.0, sigma * 1.30, size=k_coords)
    else:
        # Output head & safety margin joint tweak
        k_sub = int(rng.integers(3, 9))
        idx = rng.choice(_OUTPUT_HEAD_BLOCK, size=k_sub, replace=False)
        v[idx] += rng.normal(0.0, sigma * 0.90, size=k_sub)

    return _repair_bounds_reflect(v)


def _format_solution_record(cand: Candidate) -> dict[str, Any]:
    """Serialize a feasible archive Candidate to the exact required JSON schema."""
    per_sc_export: dict[str, dict[str, Any]] = {}
    total_dp = 0
    for sc_key in SCENARIO_KEYS:
        raw = cand.per_scenario[sc_key]
        dp_mo = int(raw["dead_pool_months"])
        total_dp += dp_mo
        per_sc_export[sc_key] = {
            "total_twh": float(raw["total_twh"]),
            "irrigation_deficit_pct": float(raw["irrigation_deficit_pct"]),
            "irrigation_deficit_bcm": float(raw["irrigation_deficit_bcm"]),
            "total_evap_bcm": float(raw["total_evap_bcm"]),
            "dead_pool_months": dp_mo,
            "terminal_storage_bcm": float(raw["terminal_storage_bcm"]),
            "midstream_deficit_pct": float(raw["midstream_deficit_pct"]),
            "peak_monthly_deficit_pct": float(raw["peak_monthly_deficit_pct"]),
        }

    obj = cand.objectives
    return {
        "solver": SOLVER_NAME,
        "params": [float(x) for x in cand.params],
        "objectives": [float(obj[0]), float(obj[1]), float(obj[2])],
        "mean_metrics": {
            "total_twh": float(-obj[0]),
            "irrigation_deficit_pct": float(obj[1]),
            "total_evap_bcm": float(obj[2]),
            "dead_pool_months": int(total_dp),
        },
        "per_scenario": per_sc_export,
    }


def run_de_sa(
    seed: int = DEFAULT_SEED,
    n_pop: int = 80,
    n_generations: int = 135,
    archive_cap: int = 150,
    n_mosa_seeds: int = 12,
    mosa_steps_per_seed: int = 400,
    output_path: str | Path = DEFAULT_OUTPUT_PATH,
    verbose: bool = True,
) -> dict[str, Any]:
    """Run two-stage MO-DE/SA and write feasible Pareto front to ``output_path``."""
    t_start = time.perf_counter()
    rng = np.random.default_rng(seed)
    scenarios = load_scenarios()

    n_evals = 0

    def evaluate_u(u_vec: np.ndarray) -> Candidate:
        nonlocal n_evals
        u_clipped = np.clip(u_vec, 0.0, 1.0)
        p = _u_to_params(u_clipped)
        objs, g, per_sc = evaluate_policy_across_scenarios(p, scenarios)
        n_evals += 1
        return Candidate(
            u=u_clipped,
            params=p,
            objectives=objs,
            constraints=g,
            cv=_constraint_violation(g),
            per_scenario=per_sc,
        )

    # ------------------------------------------------------------------
    # Stage 1: Multi-Objective Differential Evolution
    #          (MOEA/D-DE neighborhood mating + SHADE adaptive F/CR)
    # ------------------------------------------------------------------
    weights = _build_weight_vectors(n_pop)

    # Precompute T=14 nearest weight neighbors (excluding self)
    w_dists = np.linalg.norm(weights[:, None, :] - weights[None, :, :], axis=2)
    n_neighbors = min(14, n_pop - 1)
    neighbors = np.argsort(w_dists, axis=1)[:, 1 : n_neighbors + 1]

    archive = ParetoArchive(max_size=archive_cap)
    u_init = _lhs_initial_population(n_pop, rng)
    pop: list[Candidate] = []
    for i in range(n_pop):
        c = evaluate_u(u_init[i])
        pop.append(c)
        archive.try_add(c)
    archive.prune()

    # SHADE circular history memory (H = 6 slots) for (F, CR)
    hist_size = 6
    mem_f = np.full(hist_size, 0.50, dtype=np.float64)
    mem_cr = np.full(hist_size, 0.65, dtype=np.float64)
    mem_ptr = 0

    if verbose:
        print(
            f"[MO-DE/SA] Init done: evals={n_evals}, archive={len(archive)}, "
            f"feas_pop={sum(1 for c in pop if c.feasible)}/{n_pop}"
        )

    for gen in range(n_generations):
        z_min, scale = archive.normalization_bounds()
        arch_members = archive.members
        n_arch = len(arch_members)
        arch_objs = archive.objectives_matrix() if n_arch > 0 else None

        # Periodic elite sync: seed dominated/infeasible slots from best matching archive member
        if gen > 0 and gen % 20 == 0 and n_arch >= 6 and arch_objs is not None:
            for i in range(n_pop):
                tc = _tchebycheff_batch(arch_objs, weights[i], z_min, scale)
                best_arch = arch_members[int(np.argmin(tc))]
                if _deb_prefers(best_arch, pop[i], weights[i], z_min, scale):
                    pop[i] = best_arch

        progress = gen / max(1, n_generations - 1)
        p_pbest_op = 0.45 + 0.35 * progress  # 0.45 -> 0.80 DE/current-to-pbest/1/bin
        delta_local = 0.85  # MOEA/D-DE local neighborhood mating probability

        succ_f: list[float] = []
        succ_cr: list[float] = []
        succ_w: list[float] = []

        order = rng.permutation(n_pop)
        for i_raw in order:
            i = int(i_raw)
            target = pop[i]
            w_i = weights[i]

            # Sample F and CR from SHADE memory slot
            slot = int(rng.integers(0, hist_size))
            f_val = float(mem_f[slot]) + 0.10 * float(rng.standard_cauchy())
            while f_val <= 0.0:
                f_val = float(mem_f[slot]) + 0.10 * float(rng.standard_cauchy())
            f_val = min(f_val, 0.95)
            # Gentle late-stage F cooling for deeper convergence
            if progress > 0.65 and rng.random() < 0.30:
                f_val *= 0.65

            # Bimodal CR sampling: combine fine coordinate crossover, SHADE memory, and block crossover
            r_cr = rng.random()
            if r_cr < 0.25:
                cr_val = float(rng.uniform(0.06, 0.22))
            elif r_cr < 0.45:
                cr_val = float(rng.uniform(0.60, 0.95))
            else:
                cr_val = float(np.clip(rng.normal(float(mem_cr[slot]), 0.12), 0.15, 1.0))

            use_local = rng.random() < delta_local
            pool = neighbors[i] if use_local else None
            use_pbest = (n_arch >= 4) and (rng.random() < p_pbest_op)

            if use_pbest and arch_objs is not None:
                # DE/current-to-pbest/1/bin guided by subproblem i's Tchebycheff ranking
                tc_scores = _tchebycheff_batch(arch_objs, w_i, z_min, scale)
                p_top = max(2, min(n_arch, int(math.ceil(0.12 * n_arch))))
                top_indices = np.argpartition(tc_scores, p_top - 1)[:p_top]
                pbest_u = arch_members[int(rng.choice(top_indices))].u

                if pool is not None:
                    pick = rng.choice(len(pool), size=2, replace=False)
                    u_r1 = pop[int(pool[int(pick[0])])].u
                    u_r2 = pop[int(pool[int(pick[1])])].u
                else:
                    r1 = int(rng.integers(0, n_pop - 1))
                    if r1 >= i:
                        r1 += 1
                    u_r1 = pop[r1].u
                    total_pool = n_pop + n_arch
                    r2 = int(rng.integers(0, total_pool))
                    while r2 == i or r2 == r1:
                        r2 = int(rng.integers(0, total_pool))
                    u_r2 = pop[r2].u if r2 < n_pop else arch_members[r2 - n_pop].u

                donor = target.u + f_val * (pbest_u - target.u) + f_val * (u_r1 - u_r2)
            else:
                # DE/rand/1/bin (predominantly within weight neighborhood for manifold alignment)
                if pool is not None and len(pool) >= 3:
                    pick = rng.choice(len(pool), size=3, replace=False)
                    r1 = int(pool[int(pick[0])])
                    r2 = int(pool[int(pick[1])])
                    r3 = int(pool[int(pick[2])])
                else:
                    idx_choices = rng.choice(n_pop - 1, size=3, replace=False)
                    idx_choices = np.where(idx_choices >= i, idx_choices + 1, idx_choices)
                    r1, r2, r3 = int(idx_choices[0]), int(idx_choices[1]), int(idx_choices[2])
                donor = pop[r1].u + f_val * (pop[r2].u - pop[r3].u)

            donor = _repair_bounds_jade(donor, target.u)

            # Binomial crossover (always inherit at least j_rand)
            cross_mask = rng.random(N_PARAMS) < cr_val
            j_rand = int(rng.integers(0, N_PARAMS))
            cross_mask[j_rand] = True
            trial_u = np.where(cross_mask, donor, target.u)

            # MOEA/D-DE polynomial mutation for fine local exploration & diversity
            trial_u = _polynomial_mutation(trial_u, rng, pm=1.5 / N_PARAMS, eta_m=20.0)

            trial = evaluate_u(trial_u)
            entered_archive = archive.try_add(trial)

            # Compute pre-replacement score for SHADE improvement weighting
            old_t_score = (
                _tchebycheff_score(target.objectives, w_i, z_min, scale)
                if target.feasible
                else (10.0 + target.cv)
            )
            new_t_score = (
                _tchebycheff_score(trial.objectives, w_i, z_min, scale)
                if trial.feasible
                else (10.0 + trial.cv)
            )

            improved = False
            if _deb_prefers(trial, target, w_i, z_min, scale):
                pop[i] = trial
                improved = True

            # MOEA/D-DE bounded neighborhood replacement (up to nr=2 neighbors)
            n_replaced = 0
            if trial.feasible:
                nb_order = rng.permutation(neighbors[i])
                for nb_raw in nb_order:
                    nb = int(nb_raw)
                    if _deb_prefers(trial, pop[nb], weights[nb], z_min, scale):
                        pop[nb] = trial
                        n_replaced += 1
                        if n_replaced >= 2:
                            break

            if improved or entered_archive or n_replaced > 0:
                gain = max(1e-4, old_t_score - new_t_score)
                if entered_archive:
                    gain += 0.05
                succ_f.append(f_val)
                succ_cr.append(cr_val)
                succ_w.append(gain)

        # Update SHADE history memory with improvement-weighted Lehmer mean
        if succ_f:
            sf = np.asarray(succ_f, dtype=np.float64)
            scr = np.asarray(succ_cr, dtype=np.float64)
            sw = np.asarray(succ_w, dtype=np.float64)
            sw /= np.sum(sw)
            mean_wl_f = float(np.sum(sw * sf * sf) / np.sum(sw * sf))
            mean_wl_cr = float(np.sum(sw * scr))
            mem_f[mem_ptr] = float(np.clip(mean_wl_f, 0.20, 0.85))
            mem_cr[mem_ptr] = float(np.clip(mean_wl_cr, 0.20, 0.95))
            mem_ptr = (mem_ptr + 1) % hist_size

        archive.prune()

        if verbose and ((gen + 1) % 20 == 0 or gen == n_generations - 1):
            objs = archive.objectives_matrix()
            n_md_dom = sum(1 for c in archive.members if _dominates_baseline_mega_drought(c))
            elapsed = time.perf_counter() - t_start
            print(
                f"[Stage 1 DE] gen={gen + 1:3d}/{n_generations} | evals={n_evals:5d} | "
                f"arch={len(archive):3d} | md_dom={n_md_dom:3d} | "
                f"twh_max={-objs[:, 0].min():6.2f} | def_min={objs[:, 1].min():5.3f}% | "
                f"evap_min={objs[:, 2].min():6.2f} | "
                f"mF={np.mean(mem_f):.2f} mCR={np.mean(mem_cr):.2f} | {elapsed:.1f}s"
            )

    # ------------------------------------------------------------------
    # Stage 2: Multi-Objective Simulated Annealing (MOSA) local polish
    # ------------------------------------------------------------------
    mosa_seeds = _select_mosa_seeds(archive, n_seeds=n_mosa_seeds)
    t_init = 0.030
    t_final = 0.0004
    cooling_rate = (t_final / t_init) ** (1.0 / max(1, mosa_steps_per_seed - 1))

    mosa_archive_adds = 0
    if verbose:
        print(
            f"[Stage 2 MOSA] Polishing {len(mosa_seeds)} archive members "
            f"x {mosa_steps_per_seed} steps..."
        )

    for seed_idx, (seed_cand, w_local, label) in enumerate(mosa_seeds):
        current = seed_cand
        temp = t_init
        sigma = 0.050
        recent_accepts = 0
        window = 25
        z_min, scale = archive.normalization_bounds()
        cur_score = _tchebycheff_score(current.objectives, w_local, z_min, scale)
        local_adds = 0

        for step in range(mosa_steps_per_seed):
            if step > 0 and step % 75 == 0:
                z_min, scale = archive.normalization_bounds()
                cur_score = _tchebycheff_score(current.objectives, w_local, z_min, scale)

            prop_u = _propose_sa_move(current.u, sigma, rng)
            prop = evaluate_u(prop_u)

            accepted = False
            if prop.feasible:
                added = archive.try_add(prop)
                if added:
                    mosa_archive_adds += 1
                    local_adds += 1

                prop_score = _tchebycheff_score(prop.objectives, w_local, z_min, scale)
                delta = prop_score - cur_score

                if _dominates(prop.objectives, current.objectives):
                    accepted = True
                elif _dominates(current.objectives, prop.objectives):
                    deg = max(delta, 1e-6)
                    if rng.random() < math.exp(-deg / temp):
                        accepted = True
                else:
                    if delta <= 0.0:
                        accepted = True
                    else:
                        eff_delta = 0.5 * delta if added else delta
                        if rng.random() < math.exp(-eff_delta / temp):
                            accepted = True

                if accepted:
                    current = prop
                    cur_score = prop_score
                    recent_accepts += 1

            if (step + 1) % window == 0:
                acc_rate = recent_accepts / window
                if acc_rate > 0.35:
                    sigma = min(0.14, sigma * 1.18)
                elif acc_rate < 0.12:
                    sigma = max(0.003, sigma * 0.78)
                else:
                    sigma = max(0.003, sigma * 0.96)
                recent_accepts = 0

            temp *= cooling_rate

        archive.prune()
        if verbose:
            print(
                f"  [MOSA {seed_idx + 1:2d}/{len(mosa_seeds)}] {label:<20s} | "
                f"new_arch_pts={local_adds:2d} | arch={len(archive):3d} | sigma_end={sigma:.4f}"
            )

    # Final prune & sort by mean hydropower descending (objectives[0] ascending)
    archive.prune()
    final_members = sorted(archive.members, key=lambda c: float(c.objectives[0]))

    # Strict verification assertions on final archive
    for c in final_members:
        assert c.feasible, "Infeasible solution leaked into final Pareto archive!"
        assert np.all(c.constraints <= 0.0), f"Constraint violation: {c.constraints}"
    for i in range(len(final_members)):
        for j in range(len(final_members)):
            if i != j:
                assert not _dominates(
                    final_members[i].objectives, final_members[j].objectives
                ), "Dominated solution leaked into final Pareto archive!"

    runtime_sec = time.perf_counter() - t_start

    payload: dict[str, Any] = {
        "solver": SOLVER_NAME,
        "seed": int(seed),
        "n_evals": int(n_evals),
        "runtime_sec": round(float(runtime_sec), 3),
        "solutions": [_format_solution_record(c) for c in final_members],
    }

    out_path = Path(output_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    if verbose:
        objs = np.array([s["objectives"] for s in payload["solutions"]], dtype=np.float64)
        md_dom_sols = [
            s
            for s in payload["solutions"]
            if (
                s["per_scenario"]["mega_drought"]["total_twh"] > BASELINE_MEGA_DROUGHT["total_twh"]
                and s["per_scenario"]["mega_drought"]["irrigation_deficit_pct"]
                < BASELINE_MEGA_DROUGHT["irrigation_deficit_pct"]
                and s["per_scenario"]["mega_drought"]["total_evap_bcm"]
                < BASELINE_MEGA_DROUGHT["total_evap_bcm"]
                and s["per_scenario"]["mega_drought"]["dead_pool_months"] == 0
            )
        ]
        print("-" * 86)
        print(
            f"[MO-DE/SA DONE] Saved {len(payload['solutions'])} feasible non-dominated solutions "
            f"to {out_path}"
        )
        print(
            f"  Evals={n_evals} | Runtime={runtime_sec:.2f}s "
            f"({n_evals / runtime_sec:.1f} evals/s) | MOSA archive additions={mosa_archive_adds}"
        )
        print(
            f"  Mean TWh range     : [{-objs[:, 0].max():.2f}, {-objs[:, 0].min():.2f}] TWh"
        )
        print(
            f"  Mean Deficit range : [{objs[:, 1].min():.3f}%, {objs[:, 1].max():.3f}%]"
        )
        print(
            f"  Mean Evap range    : [{objs[:, 2].min():.2f}, {objs[:, 2].max():.2f}] BCM"
        )
        print(
            f"  Mega-drought strict baseline-dominating solutions: "
            f"{len(md_dom_sols)} / {len(payload['solutions'])}"
        )
        if md_dom_sols:
            best_md_twh = max(
                md_dom_sols, key=lambda s: s["per_scenario"]["mega_drought"]["total_twh"]
            )
            best_md_def = min(
                md_dom_sols,
                key=lambda s: s["per_scenario"]["mega_drought"]["irrigation_deficit_pct"],
            )
            best_md_evap = min(
                md_dom_sols, key=lambda s: s["per_scenario"]["mega_drought"]["total_evap_bcm"]
            )
            for tag, sol in [
                ("Best MD TWh ", best_md_twh),
                ("Best MD Def ", best_md_def),
                ("Best MD Evap", best_md_evap),
            ]:
                md = sol["per_scenario"]["mega_drought"]
                mm = sol["mean_metrics"]
                print(
                    f"    {tag}: MD(twh={md['total_twh']:.2f}, def={md['irrigation_deficit_pct']:.2f}%, "
                    f"evap={md['total_evap_bcm']:.2f}, dp={md['dead_pool_months']}) | "
                    f"Mean(twh={mm['total_twh']:.2f}, def={mm['irrigation_deficit_pct']:.2f}%, "
                    f"evap={mm['total_evap_bcm']:.2f})"
                )
        print("-" * 86)

    return payload


if __name__ == "__main__":
    run_de_sa()
