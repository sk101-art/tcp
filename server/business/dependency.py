"""Topology dependency propagation and blast-radius computation."""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional

import yaml

from server.business.presets import get_preset

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_TOPOLOGY_PATH = PROJECT_ROOT / "config" / "topology_dependencies.yaml"


def load_topology(path: Path = DEFAULT_TOPOLOGY_PATH) -> Dict[str, Any]:
    if not path.exists():
        return {"services": {}}
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if isinstance(data, dict) and isinstance(data.get("services"), dict):
        return data
    return {"services": {}}


def _route_shares(
    deps: List[Dict[str, Any]],
    traffic_weights: Optional[Dict[str, float]] = None,
) -> Dict[str, float]:
    """Compute route traffic share per dependency using measured/profile traffic or preset."""
    preset_fields = get_preset("smb_ecommerce")["fields"]
    weights: Dict[str, float] = {}
    for d in deps:
        tgt = str(d.get("target") or "")
        if not tgt:
            continue
        w = float((traffic_weights or {}).get(tgt) or 0.0)
        if w <= 0.0:
            w = float((preset_fields.get(f"traffic.{tgt}") or {}).get("expected") or 1.0)
        weights[tgt] = w
    total = sum(weights.values()) or 1.0
    return {k: v / total for k, v in weights.items()}


def propagate_degradation(
    direct_d: Dict[str, float],
    health_by_service: Optional[Dict[str, str]] = None,
    topology: Optional[Dict[str, Any]] = None,
    traffic_weights: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """Propagate degradation from dependencies to callers and summarize blast radius."""
    topo = topology or load_topology()
    services = topo.get("services") or {}
    health_map = health_by_service or {}

    all_nodes = set(services.keys()) | set(direct_d.keys())
    effective: Dict[str, float] = {n: max(0.0, min(1.0, float(direct_d.get(n, 0.0)))) for n in all_nodes}

    # Iterative fixed-point propagation over dependency DAG
    for _ in range(len(all_nodes) + 2):
        changed = False
        for caller, spec in services.items():
            deps = spec.get("depends_on") or []
            if spec.get("mode") == "route_share" and deps:
                shares = _route_shares(deps, traffic_weights=traffic_weights)
                route_sum = 0.0
                for dep in deps:
                    target = str(dep.get("target") or "")
                    coupling = float(dep.get("coupling") or 1.0)
                    if target:
                        route_sum += effective.get(target, 0.0) * coupling * shares.get(target, 0.0)
                new_val = max(effective.get(caller, 0.0), min(1.0, route_sum))
                if new_val > effective.get(caller, 0.0) + 1e-9:
                    effective[caller] = new_val
                    changed = True
            else:
                for dep in deps:
                    target = str(dep.get("target") or "")
                    coupling = float(dep.get("coupling") or 1.0)
                    if not target:
                        continue
                    propagated = effective.get(target, 0.0) * coupling
                    if propagated > effective.get(caller, 0.0) + 1e-9:
                        effective[caller] = max(0.0, min(1.0, propagated))
                        changed = True
        if not changed:
            break

    active_edges: List[Dict[str, Any]] = []
    affected_flows: List[Dict[str, Any]] = []
    seen_flows: set[str] = set()

    for caller, spec in services.items():
        deps = spec.get("depends_on") or []
        is_route = spec.get("mode") == "route_share"
        shares = _route_shares(deps, traffic_weights=traffic_weights) if is_route else {}
        for dep in deps:
            target = str(dep.get("target") or "")
            coupling = float(dep.get("coupling") or 1.0)
            flow = str(dep.get("flow") or f"{caller} -> {target}")
            t_eff = effective.get(target, 0.0)
            if t_eff > 0.0:
                weight = shares.get(target, 1.0) if is_route else 1.0
                propagated = round(t_eff * coupling * weight, 4)
                active_edges.append({
                    "from": caller,
                    "to": target,
                    "coupling": coupling,
                    "route_share": round(weight, 4),
                    "flow": flow,
                    "propagated_d": propagated,
                })
                if flow not in seen_flows:
                    seen_flows.add(flow)
                    t_health = health_map.get(target, "degraded")
                    verb = "blocked" if t_eff >= 0.99 else "degraded"
                    affected_flows.append({
                        "flow": flow,
                        "status": verb,
                        "degradation": round(t_eff * coupling, 4),
                        "gateway_share": round(weight, 4) if is_route else None,
                        "cause_service": target,
                        "reason": f"{flow} {verb} because {target} is {t_health}",
                    })

    for svc, d_val in effective.items():
        if d_val > 0.0 and not any(f["cause_service"] == svc for f in affected_flows):
            h = health_map.get(svc, "degraded")
            verb = "blocked" if d_val >= 0.99 else "degraded"
            affected_flows.append({
                "flow": svc,
                "status": verb,
                "degradation": round(d_val, 4),
                "cause_service": svc,
                "reason": f"{svc} {verb} ({h})",
            })

    return {
        "direct_d": {k: round(v, 4) for k, v in direct_d.items()},
        "effective_d": {k: round(v, 4) for k, v in effective.items()},
        "edges": active_edges,
        "affected_flows": affected_flows,
    }
