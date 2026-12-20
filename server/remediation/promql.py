"""Prometheus & Actuator health snapshot queries for WP4 recovery verification."""
from __future__ import annotations

import os
import urllib.parse
import urllib.request
import json
from typing import Any, Dict, List, Optional, Set


DEFAULT_PROMETHEUS_URL = os.environ.get("PROMETHEUS_URL", "http://127.0.0.1:9090").rstrip("/")

SERVICE_ACTUATOR_PORTS = {
    "api-gateway": 8080,
    "auth-service": 8081,
    "order-service": 8082,
    "payment-service": 8083,
}


class PromQLClient:
    """Lightweight Prometheus HTTP API client using stdlib urllib."""

    def __init__(self, base_url: Optional[str] = None, timeout_s: float = 3.0) -> None:
        self.base_url = (base_url or DEFAULT_PROMETHEUS_URL).rstrip("/")
        self.timeout_s = timeout_s

    def _get_json(self, path: str) -> Optional[Dict[str, Any]]:
        url = f"{self.base_url}{path}"
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                if resp.status != 200:
                    return None
                return json.loads(resp.read().decode("utf-8"))
        except Exception:
            return None

    def discover_metrics(self) -> Set[str]:
        """Discover metric names via /api/v1/label/__name__/values."""
        data = self._get_json("/api/v1/label/__name__/values")
        if not data or data.get("status") != "success":
            return set()
        vals = data.get("data") or []
        return {str(v) for v in vals}

    def query_instant(self, promql: str) -> Optional[float]:
        """Execute an instant PromQL query and return the first scalar/vector float."""
        qs = urllib.parse.urlencode({"query": promql})
        data = self._get_json(f"/api/v1/query?{qs}")
        if not data or data.get("status") != "success":
            return None
        result = (data.get("data") or {}).get("result") or []
        if not result:
            return None
        try:
            val_pair = result[0].get("value")
            if isinstance(val_pair, (list, tuple)) and len(val_pair) >= 2:
                return float(val_pair[1])
        except (TypeError, ValueError):
            return None
        return None

    def check_actuator_health(self, service: str) -> Optional[str]:
        """Query Spring Boot /actuator/health if service has a local port."""
        port = SERVICE_ACTUATOR_PORTS.get(service)
        if not port:
            return None
        url = f"http://127.0.0.1:{port}/actuator/health"
        try:
            with urllib.request.urlopen(url, timeout=self.timeout_s) as resp:
                body = json.loads(resp.read().decode("utf-8"))
                return str(body.get("status") or ("UP" if resp.status == 200 else "DOWN")).upper()
        except Exception:
            return "DOWN"

    def collect_health_snapshot(self, service: Optional[str] = None) -> Dict[str, Any]:
        """Collect Prometheus availability, Micrometer HTTP metrics, and actuator status."""
        metrics = self.discover_metrics()
        snap: Dict[str, Any] = {
            "prometheus_reachable": bool(metrics) or self.query_instant("up") is not None,
            "discovered_metric_count": len(metrics),
            "up": self.query_instant("sum(up)"),
        }
        if "http_server_requests_seconds_count" in metrics:
            snap["http_requests_rate_1m"] = self.query_instant(
                "sum(rate(http_server_requests_seconds_count[1m]))"
            )
            snap["http_5xx_rate_1m"] = self.query_instant(
                'sum(rate(http_server_requests_seconds_count{status=~"5.."}[1m]))'
            )
        if "http_server_requests_seconds_sum" in metrics and "http_server_requests_seconds_count" in metrics:
            snap["http_avg_latency_s"] = self.query_instant(
                "sum(rate(http_server_requests_seconds_sum[1m])) / clamp_min(sum(rate(http_server_requests_seconds_count[1m])), 1e-6)"
            )
        if service and service in SERVICE_ACTUATOR_PORTS:
            snap["actuator_health"] = self.check_actuator_health(service)
        return snap
