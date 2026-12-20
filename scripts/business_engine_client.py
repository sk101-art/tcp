#!/usr/bin/env python3
"""
Business Impact Engine Integration Client

Minimal, non-blocking client for Auto-SRE to query Business Engine.
Failures are logged but never crash the incident pipeline.
"""

import os
import json
import urllib.request
import urllib.error
from datetime import datetime
from typing import Optional, Dict, Any


class BusinessEngineClient:
    """Lightweight, stdlib-only HTTP client for Business Impact Engine."""

    def __init__(self):
        self.engine_url = os.getenv(
            "BUSINESS_ENGINE_URL",
            "http://127.0.0.1:8095"
        ).rstrip("/")
        self.timeout = int(os.getenv("BUSINESS_ENGINE_TIMEOUT_SECONDS", "5"))
        self.enabled = os.getenv("BUSINESS_ENGINE_ENABLED", "true").lower() in ("true", "1", "yes")

    def calculate_incident_impact(
        self,
        incident_id: str,
        correlation_id: str,
        fault_type: str,
        severity: str,
        service_type: str,
        degraded_count: int,
        total_count: int,
        incident_start_utc: str,
        auto_sre_elapsed_minutes: float,
        incident_context: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        POST incident data to Business Engine for impact calculation.

        Args:
            incident_id: Unique incident identifier
            correlation_id: End-to-end trace correlation ID
            fault_type: Type of fault (e.g., payment_gateway_timeout)
            severity: HIGH, CRITICAL, MEDIUM, LOW
            service_type: PAYMENT, ORDER, AUTH, API_GATEWAY, REDIS, POSTGRESQL
            degraded_count: Number of degraded containers
            total_count: Total container count
            incident_start_utc: ISO 8601 start time
            auto_sre_elapsed_minutes: Time auto-SRE took to resolve
            incident_context: Optional dict with root_cause, resolution_action, etc.

        Returns:
            Calculation result dict if successful, None if failed (logged only).
        """
        if not self.enabled:
            return None

        payload = {
            "incident_id": incident_id,
            "correlation_id": correlation_id,
            "fault_type": fault_type,
            "severity": severity,
            "service_type": service_type,
            "degraded_count": degraded_count,
            "total_count": total_count,
            "incident_start_utc": incident_start_utc,
            "calculation_time_utc": datetime.utcnow().isoformat() + "Z",
            "auto_sre_elapsed_minutes": auto_sre_elapsed_minutes,
            "incident_context": incident_context or {},
        }

        try:
            req = urllib.request.Request(
                f"{self.engine_url}/api/v1/impact/calculate",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )

            with urllib.request.urlopen(req, timeout=self.timeout) as response:
                if response.status == 200:
                    result = json.loads(response.read().decode("utf-8"))
                    return result
                else:
                    print(
                        f"[WARNING] Business Engine returned {response.status} for {incident_id}"
                    )
                    return None

        except urllib.error.URLError as e:
            print(
                f"[WARNING] Could not reach Business Engine at {self.engine_url}: {e}"
            )
            return None
        except json.JSONDecodeError as e:
            print(
                f"[WARNING] Business Engine response was not valid JSON for {incident_id}: {e}"
            )
            return None
        except Exception as e:
            print(
                f"[WARNING] Unexpected error calling Business Engine for {incident_id}: {e}"
            )
            return None

    def get_business_profile(self) -> Optional[Dict[str, Any]]:
        """Retrieve currently configured business profile."""
        if not self.enabled:
            return None

        try:
            with urllib.request.urlopen(
                f"{self.engine_url}/api/v1/business-profile",
                timeout=self.timeout,
            ) as response:
                if response.status == 200:
                    return json.loads(response.read().decode("utf-8"))
                else:
                    return None
        except Exception as e:
            print(f"[WARNING] Could not fetch business profile: {e}")
            return None

    def get_incident_impact(self, incident_id: str) -> Optional[Dict[str, Any]]:
        """Retrieve latest impact calculation for an incident."""
        if not self.enabled:
            return None

        try:
            with urllib.request.urlopen(
                f"{self.engine_url}/api/v1/incidents/{incident_id}/impact/latest",
                timeout=self.timeout,
            ) as response:
                if response.status == 200:
                    return json.loads(response.read().decode("utf-8"))
                else:
                    return None
        except Exception as e:
            print(f"[WARNING] Could not fetch impact for {incident_id}: {e}")
            return None

    def health_check(self) -> bool:
        """Quick liveness check."""
        if not self.enabled:
            return True

        try:
            with urllib.request.urlopen(
                f"{self.engine_url}/healthz",
                timeout=self.timeout,
            ) as response:
                return response.status == 200
        except Exception:
            return False


# Module-level convenience function
def post_incident_impact(
    incident_id: str,
    correlation_id: str,
    fault_type: str,
    severity: str,
    service_type: str,
    degraded_count: int,
    total_count: int,
    incident_start_utc: str,
    auto_sre_elapsed_minutes: float,
    incident_context: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """
    Convenience wrapper for single-call impact calculation.
    Safe for async use; never raises exceptions.
    """
    client = BusinessEngineClient()
    return client.calculate_incident_impact(
        incident_id=incident_id,
        correlation_id=correlation_id,
        fault_type=fault_type,
        severity=severity,
        service_type=service_type,
        degraded_count=degraded_count,
        total_count=total_count,
        incident_start_utc=incident_start_utc,
        auto_sre_elapsed_minutes=auto_sre_elapsed_minutes,
        incident_context=incident_context,
    )
