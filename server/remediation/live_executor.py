"""WP4 allowlisted live Docker remediation executor (no shell=True, execute-once)."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import yaml

from server.remediation.audit import RemediationAuditStore, publish_envelope
from shared.subjects import AUTOSRE_EXECUTION_LIVE

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_POLICY_PATH = PROJECT_ROOT / "config" / "policy.yaml"
DEFAULT_COMPOSE_FILE = PROJECT_ROOT / "laptop1" / "docker-compose.yml"

ALLOWED_ACTIONS = {
    "recover_chaos",
    "restart_service",
    "set_resources",
    "postgres_setting",
    "network.reconnect",
    "chaos.rollback",
}

ALLOWED_TARGETS = {
    "api-gateway",
    "auth-service",
    "order-service",
    "payment-service",
    "postgres-db",
    "redis",
    "rabbitmq",
}

DEFAULT_TARGET_ALIASES = {
    "user-service": "auth-service",
    "redis-cache": "redis",
}


def _load_cfg(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    if config is not None:
        return config
    if not DEFAULT_POLICY_PATH.is_file():
        return {}
    with DEFAULT_POLICY_PATH.open("r", encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


def _resolve_target(raw_target: Any, aliases: Dict[str, str], allowed: Set[str]) -> Optional[str]:
    if not isinstance(raw_target, str):
        return None
    cand = raw_target.strip().lower()
    cand = aliases.get(cand, cand)
    return cand if cand in allowed else None


def _parse_memory_mb(raw_mem: Any) -> Optional[int]:
    """Parse memory string like '256m', '512Mi', '1g', '2G' into MiB."""
    if raw_mem is None:
        return None
    s = str(raw_mem).strip().lower()
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(m|mb|mi|g|gb|gi)?", s)
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2) or "m"
    if unit.startswith("g"):
        return int(round(val * 1024))
    return int(round(val))


def _parse_timeout_ms(raw_val: Any) -> Optional[int]:
    """Parse statement_timeout value like '5000', '5000ms', '30s' into milliseconds."""
    if raw_val is None:
        return None
    s = str(raw_val).strip().lower()
    m = re.fullmatch(r"(\d+)\s*(ms|s)?", s)
    if not m:
        return None
    val = int(m.group(1))
    unit = m.group(2) or "ms"
    return val * 1000 if unit == "s" else val


def _map_single_intent(
    intent: Dict[str, Any],
    aliases: Dict[str, str],
    allowed_targets: Set[str],
    cfg: Dict[str, Any],
) -> Dict[str, Any]:
    intent_type = str(intent.get("intent_type") or intent.get("type") or intent.get("action") or "").strip().lower()
    params = intent.get("parameters") or intent.get("params") or {}
    if not isinstance(params, dict):
        params = {}

    raw_target = (
        (intent.get("target_ref") or {}).get("canonical_name")
        if isinstance(intent.get("target_ref"), dict)
        else None
    ) or intent.get("target") or intent.get("service") or params.get("target")
    target = _resolve_target(raw_target, aliases, allowed_targets)

    # 1. recover_chaos
    if intent_type in ("recover_chaos", "chaos.recover", "chaos_recover"):
        fault_name = str(params.get("fault_name") or intent.get("fault_name") or "").strip()
        if target and fault_name:
            return {"type": "recover_chaos", "target": target, "fault_name": fault_name}
        return {"type": "manual_step", "reason": "recover_chaos missing allowed target or fault_name", "raw": intent}

    # 2. restart_service
    if intent_type in ("restart_service", "container.restart", "service.restart", "restart_container"):
        if target:
            return {"type": "restart_service", "target": target}
        return {"type": "manual_step", "reason": f"disallowed or missing target '{raw_target}'", "raw": intent}

    # 3. set_resources
    if intent_type in ("set_resources", "container.resources.update", "update_resources"):
        if not target:
            return {"type": "manual_step", "reason": f"disallowed or missing target '{raw_target}'", "raw": intent}
        res_bounds = cfg.get("resource_bounds", {})
        cpu_min = float(res_bounds.get("cpu_min", 0.25))
        cpu_max = float(res_bounds.get("cpu_max", 2.0))
        mem_min = int(res_bounds.get("memory_mb_min", 256))
        mem_max = int(res_bounds.get("memory_mb_max", 2048))

        raw_cpu = params.get("cpu") if params.get("cpu") is not None else params.get("cpus")
        raw_mem = params.get("memory") if params.get("memory") is not None else params.get("mem_limit")

        step: Dict[str, Any] = {"type": "set_resources", "target": target}
        if raw_cpu is not None:
            try:
                cpu_val = float(raw_cpu)
            except (TypeError, ValueError):
                return {"type": "manual_step", "reason": f"invalid cpu '{raw_cpu}'", "raw": intent}
            if not (cpu_min <= cpu_val <= cpu_max):
                return {"type": "manual_step", "reason": f"cpu {cpu_val} outside [{cpu_min}, {cpu_max}]", "raw": intent}
            step["cpu"] = str(cpu_val)
        if raw_mem is not None:
            mem_mb = _parse_memory_mb(raw_mem)
            if mem_mb is None or not (mem_min <= mem_mb <= mem_max):
                return {"type": "manual_step", "reason": f"memory '{raw_mem}' outside [{mem_min}m, {mem_max}m]", "raw": intent}
            step["memory"] = f"{mem_mb}m"
        if "cpu" not in step and "memory" not in step:
            return {"type": "manual_step", "reason": "set_resources requires cpu or memory", "raw": intent}
        return step

    # 4. postgres_setting
    if intent_type in ("postgres_setting", "postgres.setting.update", "update_postgres_setting"):
        pg_target = target or "postgres-db"
        if pg_target != "postgres-db":
            return {"type": "manual_step", "reason": f"postgres_setting only allowed on postgres-db, got '{pg_target}'", "raw": intent}
        setting_name = str(params.get("setting_name") or "").strip().lower()
        value = params.get("value")
        pg_cfg = cfg.get("postgres_settings", {})
        if setting_name == "max_connections":
            mc_cfg = pg_cfg.get("max_connections", {})
            mc_min = int(mc_cfg.get("min", 100))
            mc_max = int(mc_cfg.get("max", 500))
            try:
                num = int(str(value).strip())
            except (TypeError, ValueError):
                return {"type": "manual_step", "reason": f"invalid max_connections '{value}'", "raw": intent}
            if not (mc_min <= num <= mc_max):
                return {"type": "manual_step", "reason": f"max_connections {num} outside [{mc_min}, {mc_max}]", "raw": intent}
            return {
                "type": "postgres_setting",
                "target": "postgres-db",
                "setting_name": "max_connections",
                "value": str(num),
            }
        if setting_name == "statement_timeout":
            st_cfg = pg_cfg.get("statement_timeout_ms", {})
            st_min = int(st_cfg.get("min", 1000))
            st_max = int(st_cfg.get("max", 300000))
            ms = _parse_timeout_ms(value)
            if ms is None or not (st_min <= ms <= st_max):
                return {"type": "manual_step", "reason": f"statement_timeout '{value}' outside [{st_min}ms, {st_max}ms]", "raw": intent}
            return {
                "type": "postgres_setting",
                "target": "postgres-db",
                "setting_name": "statement_timeout",
                "value": f"{ms}ms",
            }
        return {"type": "manual_step", "reason": f"disallowed postgres setting '{setting_name}'", "raw": intent}

    return {"type": "manual_step", "reason": f"unmapped intent_type '{intent_type or 'UNKNOWN'}'", "raw": intent}


def plan_from_result(
    result: Dict[str, Any],
    chaos_context: Optional[Dict[str, Any]] = None,
    config: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    """
    Map a Laptop 2 result + optional chaos_context into a strict allowlist plan.
    Any unmappable or out-of-bounds action becomes a `manual_step` (never executed).
    """
    cfg = _load_cfg(config)
    aliases = dict(DEFAULT_TARGET_ALIASES)
    aliases.update({str(k).lower(): str(v).lower() for k, v in (cfg.get("target_aliases") or {}).items()})
    allowed_targets = set(cfg.get("allowed_targets") or ALLOWED_TARGETS)

    steps: List[Dict[str, Any]] = []

    if chaos_context and chaos_context.get("fault_name") and chaos_context.get("target"):
        steps.append(
            _map_single_intent(
                {
                    "intent_type": "recover_chaos",
                    "target": chaos_context["target"],
                    "parameters": {"fault_name": chaos_context["fault_name"]},
                },
                aliases,
                allowed_targets,
                cfg,
            )
        )

    phase3 = result.get("phase_3") or result.get("phase3") or result.get("phase3_decision") or {}
    if not isinstance(phase3, dict):
        phase3 = {}
    winning = phase3.get("winning_proposal") or phase3.get("selected_action") or {}
    if not isinstance(winning, dict):
        winning = {}
    intent = (
        result.get("intent")
        or result.get("proposed_action")
        or phase3.get("selected_intent")
        or winning.get("intent")
        or phase3.get("intent")
        or result.get("remediation")
    )

    if isinstance(intent, dict) and (intent.get("intent_type") or intent.get("type") or intent.get("action")):
        steps.append(_map_single_intent(intent, aliases, allowed_targets, cfg))
    elif not steps:
        action_cmds = winning.get("action_commands") or result.get("action_commands") or []
        if isinstance(action_cmds, list) and action_cmds:
            for cmd in action_cmds:
                if isinstance(cmd, dict):
                    steps.append(_map_single_intent(cmd, aliases, allowed_targets, cfg))
                else:
                    steps.append({"type": "manual_step", "reason": "free-form command requires manual execution", "raw": cmd})
        else:
            steps.append({"type": "manual_step", "reason": "no structured intent present in result", "raw": result.get("remediation")})

    return steps


class LiveExecutor:
    """Executes allowlisted remediation steps once per action_id using subprocess.run([...])."""

    def __init__(
        self,
        *,
        compose_file: Path = DEFAULT_COMPOSE_FILE,
        audit_store: Optional[RemediationAuditStore] = None,
        runner: Any = subprocess.run,
    ) -> None:
        self.compose_file = Path(compose_file)
        self.audit_store = audit_store
        self._runner = runner
        self._lock = threading.Lock()
        self._executed_action_ids: Set[str] = set()
        self._applied_pg_settings: List[Dict[str, Any]] = []

    def resolve_compose_containers(self) -> Dict[str, str]:
        """Resolve compose service -> container name via `docker compose ps --format json`."""
        cmd = [
            "docker",
            "compose",
            "-f",
            str(self.compose_file),
            "ps",
            "--format",
            "json",
        ]
        proc = self._runner(cmd, capture_output=True, text=True, timeout=15, check=False)
        if proc.returncode != 0 or not (proc.stdout or "").strip():
            return {}
        stdout = proc.stdout.strip()
        records: List[Dict[str, Any]] = []
        if stdout.startswith("["):
            try:
                parsed = json.loads(stdout)
                if isinstance(parsed, list):
                    records = [r for r in parsed if isinstance(r, dict)]
            except json.JSONDecodeError:
                records = []
        else:
            for line in stdout.splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                    if isinstance(rec, dict):
                        records.append(rec)
                except json.JSONDecodeError:
                    continue

        mapping: Dict[str, str] = {}
        for rec in records:
            svc = rec.get("Service") or rec.get("service")
            name = rec.get("Name") or rec.get("name") or rec.get("Names")
            if svc and name:
                mapping[str(svc)] = str(name)
        return mapping

    def has_executed(self, action_id: str) -> bool:
        with self._lock:
            return action_id in self._executed_action_ids

    def _psql_scalar(self, container_name: str, sql: str) -> Optional[str]:
        cmd = [
            "docker",
            "exec",
            container_name,
            "psql",
            "-U",
            "postgres",
            "-d",
            "postgres",
            "-tAc",
            sql,
        ]
        proc = self._runner(cmd, capture_output=True, text=True, timeout=15, check=False)
        if proc.returncode != 0:
            return None
        val = (proc.stdout or "").strip()
        return val.splitlines()[0].strip() if val else None

    @staticmethod
    def _pg_values_match(setting_name: str, requested: str, observed: Optional[str]) -> bool:
        if observed is None:
            return False
        req = str(requested).strip().lower()
        obs = str(observed).strip().lower()
        if req == obs:
            return True
        if setting_name == "statement_timeout":
            req_ms = _parse_timeout_ms(req)
            obs_ms = _parse_timeout_ms(obs)
            return req_ms is not None and obs_ms is not None and req_ms == obs_ms
        return False

    def rollback_postgres_settings(self) -> List[Dict[str, Any]]:
        """Restore any modified Postgres settings via ALTER SYSTEM RESET (+ restart if postmaster)."""
        with self._lock:
            pending = list(self._applied_pg_settings)
            self._applied_pg_settings.clear()
        results: List[Dict[str, Any]] = []
        needs_restart_containers: Set[str] = set()
        for item in pending:
            container_name = item["container"]
            setting_name = item["setting_name"]
            cmd_reset = [
                "docker",
                "exec",
                container_name,
                "psql",
                "-U",
                "postgres",
                "-d",
                "postgres",
                "-c",
                f"ALTER SYSTEM RESET {setting_name};",
            ]
            proc_reset = self._runner(cmd_reset, capture_output=True, text=True, timeout=20, check=False)
            self._psql_scalar(container_name, "SELECT pg_reload_conf();")
            if item.get("pg_context") == "postmaster" and item.get("restarted"):
                needs_restart_containers.add(item.get("target", "postgres-db"))
            results.append({
                "setting_name": setting_name,
                "original_value": item.get("original_value"),
                "reset_returncode": proc_reset.returncode,
            })
        for target in needs_restart_containers:
            self._runner(
                ["docker", "compose", "-f", str(self.compose_file), "restart", target],
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )
        return results

    def _run_step(self, step: Dict[str, Any], container_map: Dict[str, str]) -> Dict[str, Any]:
        stype = step.get("type")
        if stype not in ALLOWED_ACTIONS:
            return {"type": stype, "status": "SKIPPED_MANUAL_STEP", "reason": step.get("reason", "not allowlisted")}

        target = str(step.get("target") or "")
        if target not in ALLOWED_TARGETS:
            return {"type": stype, "target": target, "status": "REJECTED_TARGET"}

        container_name = container_map.get(target, target)

        if stype == "network.reconnect":
            network = str(step.get("network") or "laptop1_default")
            if not network.startswith("laptop1_"):
                return {"type": stype, "target": target, "network": network, "status": "REJECTED_NETWORK"}
            cmd = ["docker", "network", "connect", network, container_name]
            proc = self._runner(cmd, capture_output=True, text=True, timeout=30, check=False)
            return {
                "type": stype,
                "target": target,
                "network": network,
                "status": "SUCCEEDED" if proc.returncode == 0 else "FAILED",
                "returncode": proc.returncode,
                "stderr": (proc.stderr or "")[-500:],
            }

        if stype == "chaos.rollback":
            fault_name = str(step.get("fault_name") or "http_latency")
            cmd = [
                sys.executable,
                str(PROJECT_ROOT / "laptop1" / "chaos_orchestrator.py"),
                "--recover",
                "--fault",
                fault_name,
                "--target",
                target,
            ]
            proc = self._runner(cmd, cwd=str(PROJECT_ROOT), capture_output=True, text=True, timeout=30, check=False)
            return {
                "type": stype,
                "target": target,
                "fault_name": fault_name,
                "status": "SUCCEEDED" if proc.returncode == 0 else "FAILED",
                "returncode": proc.returncode,
                "stderr": (proc.stderr or "")[-500:],
            }

        if stype == "recover_chaos":
            fault_name = str(step.get("fault_name") or "")
            cmd = [
                sys.executable,
                str(PROJECT_ROOT / "laptop1" / "chaos_orchestrator.py"),
                "--recover",
                "--fault",
                fault_name,
                "--target",
                target,
            ]
            proc = self._runner(cmd, cwd=str(PROJECT_ROOT), capture_output=True, text=True, timeout=30, check=False)
            return {
                "type": stype,
                "target": target,
                "fault_name": fault_name,
                "status": "SUCCEEDED" if proc.returncode == 0 else "FAILED",
                "returncode": proc.returncode,
                "stdout": (proc.stdout or "")[-500:],
                "stderr": (proc.stderr or "")[-500:],
            }

        if stype == "restart_service":
            cmd = ["docker", "compose", "-f", str(self.compose_file), "restart", target]
            proc = self._runner(cmd, capture_output=True, text=True, timeout=45, check=False)
            return {
                "type": stype,
                "target": target,
                "container": container_name,
                "status": "SUCCEEDED" if proc.returncode == 0 else "FAILED",
                "returncode": proc.returncode,
                "stderr": (proc.stderr or "")[-500:],
            }

        if stype == "set_resources":
            cmd = ["docker", "update"]
            if "cpu" in step:
                cmd.extend(["--cpus", str(step["cpu"])])
            if "memory" in step:
                cmd.extend(["--memory", str(step["memory"])])
            cmd.append(container_name)
            proc = self._runner(cmd, capture_output=True, text=True, timeout=30, check=False)
            return {
                "type": stype,
                "target": target,
                "container": container_name,
                "status": "SUCCEEDED" if proc.returncode == 0 else "FAILED",
                "returncode": proc.returncode,
                "stderr": (proc.stderr or "")[-500:],
            }

        if stype == "postgres_setting":
            setting_name = step["setting_name"]
            value = step["value"]
            original_value = self._psql_scalar(container_name, f"SHOW {setting_name};")
            pg_context = (
                self._psql_scalar(
                    container_name,
                    f"SELECT context FROM pg_settings WHERE name = '{setting_name}';",
                )
                or ""
            ).lower()

            sql = f"ALTER SYSTEM SET {setting_name} = '{value}';"
            cmd_set = [
                "docker",
                "exec",
                container_name,
                "psql",
                "-U",
                "postgres",
                "-d",
                "postgres",
                "-c",
                sql,
            ]
            proc_set = self._runner(cmd_set, capture_output=True, text=True, timeout=20, check=False)
            if proc_set.returncode != 0:
                return {
                    "type": stype,
                    "target": target,
                    "container": container_name,
                    "setting_name": setting_name,
                    "value": value,
                    "original_value": original_value,
                    "pg_context": pg_context,
                    "status": "FAILED",
                    "returncode": proc_set.returncode,
                    "stderr": (proc_set.stderr or "")[-500:],
                }

            restarted = False
            if pg_context == "postmaster" and step.get("restart_on_postmaster"):
                proc_restart = self._runner(
                    ["docker", "compose", "-f", str(self.compose_file), "restart", target],
                    capture_output=True,
                    text=True,
                    timeout=45,
                    check=False,
                )
                restarted = proc_restart.returncode == 0
                proc_reload_rc = proc_restart.returncode
                reload_stderr = proc_restart.stderr or ""
            else:
                cmd_reload = [
                    "docker",
                    "exec",
                    container_name,
                    "psql",
                    "-U",
                    "postgres",
                    "-d",
                    "postgres",
                    "-c",
                    "SELECT pg_reload_conf();",
                ]
                proc_reload = self._runner(cmd_reload, capture_output=True, text=True, timeout=20, check=False)
                proc_reload_rc = proc_reload.returncode
                reload_stderr = proc_reload.stderr or ""

            verified_value = self._psql_scalar(container_name, f"SHOW {setting_name};")
            changed = self._pg_values_match(setting_name, value, verified_value)

            with self._lock:
                self._applied_pg_settings.append({
                    "target": target,
                    "container": container_name,
                    "setting_name": setting_name,
                    "original_value": original_value,
                    "pg_context": pg_context,
                    "restarted": restarted,
                })

            if changed and proc_reload_rc == 0:
                step_status = "SUCCEEDED"
            elif pg_context == "postmaster":
                step_status = "PENDING_RESTART"
            else:
                step_status = "FAILED"

            return {
                "type": stype,
                "target": target,
                "container": container_name,
                "setting_name": setting_name,
                "value": value,
                "original_value": original_value,
                "verified_value": verified_value,
                "pg_context": pg_context,
                "restarted": restarted,
                "status": step_status,
                "returncode": proc_reload_rc,
                "stdout": (proc_set.stdout or "")[-300:],
                "stderr": reload_stderr[-300:],
            }

        return {"type": stype, "status": "SKIPPED_MANUAL_STEP"}

    async def execute_plan(
        self,
        *,
        action_id: str,
        plan: List[Dict[str, Any]],
        incident_id: str = "",
        correlation_id: str = "",
        run_id: Optional[str] = None,
        publisher: Any = None,
        root_event_id: Optional[str] = None,
        parent_event_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Execute allowlisted plan once per action_id, publish autosre.execution.live.v1."""
        with self._lock:
            if action_id in self._executed_action_ids:
                return {
                    "action_id": action_id,
                    "status": "ALREADY_EXECUTED",
                    "steps": [],
                }
            self._executed_action_ids.add(action_id)

        container_map = self.resolve_compose_containers()
        step_results: List[Dict[str, Any]] = []
        any_failed = False
        executed_count = 0

        for step in plan:
            res = self._run_step(step, container_map)
            step_results.append(res)
            if res["status"] == "SUCCEEDED":
                executed_count += 1
            elif res["status"] in ("FAILED", "REJECTED_TARGET"):
                any_failed = True

        has_pending_restart = any(s.get("status") == "PENDING_RESTART" for s in step_results)
        overall_status = (
            "FAILED"
            if any_failed
            else (
                "PENDING_RESTART"
                if has_pending_restart and executed_count == 0
                else ("EXECUTED" if executed_count > 0 else "NO_EXECUTABLE_STEPS")
            )
        )
        payload = {
            "action_id": action_id,
            "incident_id": incident_id,
            "correlation_id": correlation_id,
            "status": overall_status,
            "steps": step_results,
        }

        if self.audit_store is not None:
            self.audit_store.record(
                event_type=AUTOSRE_EXECUTION_LIVE,
                correlation_id=correlation_id or None,
                action_id=action_id,
                payload=payload,
                run_id=run_id,
            )

        if publisher is not None:
            from shared.event_envelope import build_event_envelope

            envelope = build_event_envelope(
                event_type=AUTOSRE_EXECUTION_LIVE,
                root_event_id=root_event_id or f"evt_{uuid.uuid4().hex}",
                parent_event_id=parent_event_id,
                correlation_id=correlation_id or f"corr_{uuid.uuid4().hex}",
                incident_id=incident_id or "unknown",
                phase="REMEDIATION",
                component="live_executor",
                status=overall_status,
                payload=payload,
                engine="laptop1",
            )
            await publish_envelope(publisher, AUTOSRE_EXECUTION_LIVE, envelope)

        return payload
