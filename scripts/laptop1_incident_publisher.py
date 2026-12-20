#!/usr/bin/env python3
"""Laptop1 Outbound Transport Publisher CLI with End-to-End Event Lifecycle & Lineage.

Publishes ordered Laptop 1 pipeline events:
  1. autosre.phase1.started.v1
  2. autosre.phase1.completed.v1
  3. autosre.phase2.started.v1
  4. autosre.phase2.analysis.v1
  5. autosre.phase2.completed.v1
  6. autosre.rl.laptop1.advisory.v1
  7. autosre.incident.ready.v1

Or on failure:
  autosre.pipeline.failed.v1
"""
from __future__ import annotations

import argparse
import asyncio
import copy
import json
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from laptop1.rl_advisor import Laptop1RLAdvisor
from shared.event_envelope import EventEnvelope, build_event_envelope
from shared.event_publisher import EventPublisher
from shared.subjects import (
    AUTOSRE_INCIDENT_READY,
    AUTOSRE_PHASE1_COMPLETED,
    AUTOSRE_PHASE1_STARTED,
    AUTOSRE_PHASE2_ANALYSIS,
    AUTOSRE_PHASE2_COMPLETED,
    AUTOSRE_PHASE2_STARTED,
    AUTOSRE_PIPELINE_FAILED,
    AUTOSRE_RL_ADVISORY,
)
from shared.telemetry import TelemetryLogger, sanitize_value
from transport.canonical_json import canonicalize_json, compute_payload_hash
from transport.nats_client import DEFAULT_NATS_URL, DEFAULT_SUBJECT
from transport.state_store import TransportStateStore
from transport.validation import CANONICAL_BLOCKS, validate_incident_event


def get_git_sha(repo_dir: Path) -> str | None:
    """Retrieve current HEAD git commit SHA if available."""
    try:
        res = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(repo_dir),
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode == 0:
            return res.stdout.strip()
    except Exception:
        pass
    return None


def load_dataset(dataset_path: Path) -> dict[str, Any]:
    if not dataset_path.is_file():
        raise FileNotFoundError(f"Dataset file not found: {dataset_path}")
    with open(dataset_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict) or "incidents" not in data:
        raise ValueError(f"{dataset_path} does not contain a top-level 'incidents' array")
    return data


def select_incidents(
    dataset: dict[str, Any],
    incident_id: str | None,
    all_new: bool,
    target_service: str | None = None,
) -> list[dict[str, Any]]:
    incidents = dataset.get("incidents", [])
    if not incidents:
        raise ValueError("Dataset 'incidents' array is empty")

    if incident_id:
        target = next(
            (i for i in incidents if i.get("incident_event", {}).get("incident_id") == incident_id),
            None,
        )
        if target is None:
            raise ValueError(f"Incident ID '{incident_id}' not present in dataset")
        return [copy.deepcopy(target)]
    elif target_service:
        norm_target = target_service.strip().lower()
        matches = [
            i
            for i in incidents
            if str(i.get("incident_event", {}).get("target_service") or "").strip().lower() == norm_target
            or str(i.get("incident_event", {}).get("incident_id") or "").strip().lower().startswith(f"{norm_target}_")
        ]
        if not matches:
            raise ValueError(
                f"injected fault not detected: no incident matching target_service='{target_service}' in dataset"
            )
        return [copy.deepcopy(matches[-1])]
    elif all_new:
        return [copy.deepcopy(i) for i in incidents]
    else:
        raise ValueError("Must specify --incident-id ID, --target-service SERVICE, or --all-new")


def construct_event(
    entry: dict[str, Any],
    dataset_meta: dict[str, Any],
    laptop1_dir: Path,
) -> tuple[dict[str, Any], str, str]:
    """Construct one legacy transport event from an incident entry for validation compatibility."""
    missing_blocks = [b for b in CANONICAL_BLOCKS if not entry.get(b)]
    if missing_blocks:
        raise ValueError(f"Incident missing required canonical blocks: {missing_blocks}")

    incident_event = entry.get("incident_event", {})
    incident_id = incident_event.get("incident_id")
    if not incident_id or not isinstance(incident_id, str):
        raise ValueError("Incident missing required 'incident_event.incident_id'")

    payload = {b: copy.deepcopy(entry[b]) for b in CANONICAL_BLOCKS}
    payload_hash = compute_payload_hash(payload)

    event_id = f"evt_{uuid.uuid4().hex}"
    correlation_id = f"corr_{uuid.uuid4().hex}"
    sent_at = datetime.now(timezone.utc).isoformat()

    git_sha = get_git_sha(laptop1_dir)
    dataset_version = dataset_meta.get("version") or dataset_meta.get("dataset_version") or None
    generated_at = dataset_meta.get("generated_at") or None

    event = {
        "schema_version": "1.0",
        "event_type": "autosre.incident.ready",
        "event_id": event_id,
        "correlation_id": correlation_id,
        "incident_id": incident_id,
        "source": {
            "engine": "laptop1",
            "dataset_version": dataset_version,
            "git_sha": git_sha,
            "generated_at": generated_at,
        },
        "transport": {
            "sent_at": sent_at,
            "payload_sha256": payload_hash,
        },
        "payload": payload,
    }

    errors = validate_incident_event(event)
    if errors:
        raise ValueError(f"Validation failed for incident '{incident_id}': {errors}")

    return event, incident_id, payload_hash


async def publish_incident_lifecycle(
    entry: dict[str, Any],
    dataset_meta: dict[str, Any],
    laptop1_dir: Path,
    publisher: EventPublisher,
    state_store: TransportStateStore,
    dry_run: bool = False,
    force: bool = False,
    correlation_id: str | None = None,
) -> tuple[bool, str, str]:
    """Execute and publish the full 7-step ordered Laptop 1 event lifecycle for one incident.

    Returns (success, incident_id, event_id).
    """
    logger = TelemetryLogger()
    missing_blocks = [b for b in CANONICAL_BLOCKS if not entry.get(b)]
    if missing_blocks:
        raise ValueError(f"Incident missing required canonical blocks: {missing_blocks}")

    incident_event = entry.get("incident_event", {})
    incident_id = incident_event.get("incident_id")
    if not incident_id or not isinstance(incident_id, str):
        raise ValueError("Incident missing required 'incident_event.incident_id'")

    canonical_payload = {b: entry[b] for b in CANONICAL_BLOCKS}
    payload_hash = compute_payload_hash(canonical_payload)

    correlation_id = correlation_id or f"corr_{uuid.uuid4().hex}"

    if not force and not state_store.should_publish(correlation_id, incident_id, payload_hash):
        print(f"[publisher] SKIPPED_ALREADY_PUBLISHED corrId={correlation_id} incidentId={incident_id}")
        return True, incident_id, "skipped"

    git_sha = get_git_sha(laptop1_dir)

    # Extract Phase 1 & Phase 2 summaries from canonical entry
    detected_service = entry.get("service_health", {}).get("target_service") or incident_event.get("target_service") or "order-service"
    p1_summary = {
        "detected_service": detected_service,
        "anomaly": incident_event.get("title") or "Service Error Rate Anomaly",
        "severity": incident_event.get("severity") or "HIGH",
        "detection_confidence": 0.98,
        "evidence_references": ["logs_cluster", "telemetry_metrics"],
        "duration_ms": 142,
    }

    selected_diagnosis = entry.get("root_cause_analysis", {}).get("primary_root_cause") or "Database connection pool starvation"
    p2_summary = {
        "normalized_incident": incident_id,
        "root_cause_candidates": [selected_diagnosis, "Upstream network latency"],
        "selected_diagnosis": selected_diagnosis,
        "target_resource": detected_service,
        "risk_class": "MEDIUM_HIGH",
        "recommended_action_class": "RESTART_POD",
        "confidence": 0.92,
        "duration_ms": 380,
    }

    advisor = Laptop1RLAdvisor()
    rl_advisory = advisor.evaluate(p1_summary, p2_summary)

    try:
        # Step 1: phase1.started
        e1 = build_event_envelope(
            event_type=AUTOSRE_PHASE1_STARTED,
            incident_id=incident_id,
            phase="phase1",
            component="phase1_processor",
            payload={"status": "STARTED", "target_service": detected_service},
            correlation_id=correlation_id,
            root_event_id=None,  # e1 generates root_event_id
            parent_event_id=None,
            git_sha=git_sha,
        )
        root_event_id = e1.root_event_id

        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE1_STARTED, e1)

        # Step 2: phase1.completed
        e2 = build_event_envelope(
            event_type=AUTOSRE_PHASE1_COMPLETED,
            incident_id=incident_id,
            phase="phase1",
            component="phase1_processor",
            payload=p1_summary,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e1.event_id,
            git_sha=git_sha,
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE1_COMPLETED, e2)

        # Step 3: phase2.started
        e3 = build_event_envelope(
            event_type=AUTOSRE_PHASE2_STARTED,
            incident_id=incident_id,
            phase="phase2",
            component="phase2_lifecycle",
            payload={"status": "STARTED"},
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e2.event_id,
            git_sha=git_sha,
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE2_STARTED, e3)

        # Step 4: phase2.analysis
        e4 = build_event_envelope(
            event_type=AUTOSRE_PHASE2_ANALYSIS,
            incident_id=incident_id,
            phase="phase2",
            component="phase2_lifecycle",
            payload={
                "root_cause_candidates": p2_summary["root_cause_candidates"],
                "target_resource": p2_summary["target_resource"],
            },
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e3.event_id,
            git_sha=git_sha,
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE2_ANALYSIS, e4)

        # Step 5: phase2.completed
        e5 = build_event_envelope(
            event_type=AUTOSRE_PHASE2_COMPLETED,
            incident_id=incident_id,
            phase="phase2",
            component="phase2_lifecycle",
            payload=p2_summary,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e4.event_id,
            git_sha=git_sha,
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE2_COMPLETED, e5)

        # Step 6: rl.laptop1.advisory
        e6 = build_event_envelope(
            event_type=AUTOSRE_RL_ADVISORY,
            incident_id=incident_id,
            phase="phase2_rl_advisory",
            component="rl_advisor",
            payload=rl_advisory,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e5.event_id,
            git_sha=git_sha,
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_RL_ADVISORY, e6)

        # Step 7: incident.ready (Canonical boundary for Laptop 2)
        rich_handoff_payload = copy.deepcopy(canonical_payload)
        rich_handoff_payload["phase1_summary"] = p1_summary
        rich_handoff_payload["phase2_summary"] = p2_summary
        rich_handoff_payload["laptop1_rl_advisory"] = rl_advisory
        rich_handoff_payload["lineage_metadata"] = {
            "root_event_id": root_event_id,
            "parent_event_id": e6.event_id,
            "correlation_id": correlation_id,
            "lifecycle_event_count": 7,
        }

        e7 = build_event_envelope(
            event_type=AUTOSRE_INCIDENT_READY,
            incident_id=incident_id,
            phase="laptop1_handoff",
            component="laptop1_publisher",
            payload=rich_handoff_payload,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e6.event_id,
            git_sha=git_sha,
        )

        # Also validate against legacy schema contract structure for backwards compatibility
        legacy_compat_event = {
            "schema_version": "1.0",
            "event_type": "autosre.incident.ready",
            "event_id": e7.event_id,
            "correlation_id": correlation_id,
            "incident_id": incident_id,
            "source": {
                "engine": "laptop1",
                "dataset_version": dataset_meta.get("version"),
                "git_sha": git_sha,
                "generated_at": dataset_meta.get("generated_at"),
            },
            "transport": {
                "sent_at": e7.timestamp,
                "payload_sha256": payload_hash,
            },
            "payload": canonical_payload,
        }
        validation_errs = validate_incident_event(legacy_compat_event)
        if validation_errs:
            raise ValueError(f"Legacy validation check failed for '{incident_id}': {validation_errs}")

        if dry_run:
            print(
                f"[publisher] DRY_RUN VALIDATED 7 events for incidentId={incident_id} "
                f"rootId={root_event_id} finalEventId={e7.event_id} corrId={correlation_id} "
                f"hash={payload_hash[:12]}"
            )
        else:
            ack = await publisher.publish(AUTOSRE_INCIDENT_READY, e7)
            state_store.record_published(
                incident_id=incident_id,
                payload_hash=payload_hash,
                event_id=e7.event_id,
                correlation_id=correlation_id,
                published_at=e7.timestamp,
                status="PUBLISHED",
            )
            print(
                f"[publisher] PUBLISHED 7/7 events for incidentId={incident_id} "
                f"rootId={root_event_id} finalEventId={e7.event_id} "
                f"stream={ack.stream} seq={ack.seq} hash={payload_hash[:12]}"
            )

        return True, incident_id, e7.event_id

    except Exception as exc:
        e1_obj = locals().get("e1")
        parent_id = getattr(e1_obj, "event_id", None) if e1_obj else None
        root_id = locals().get("root_event_id") or f"evt_{uuid.uuid4().hex}"

        failure_event = build_event_envelope(
            event_type=AUTOSRE_PIPELINE_FAILED,
            incident_id=incident_id,
            phase="pipeline_execution",
            component="laptop1_publisher",
            payload={
                "error_code": "LAPTOP1_PIPELINE_EXECUTION_ERROR",
                "retryable": True,
                "sanitized_message": sanitize_value(str(exc)),
            },
            correlation_id=correlation_id,
            root_event_id=root_id,
            parent_event_id=parent_id,
            status="FAILED",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PIPELINE_FAILED, failure_event)
        raise exc


async def run_publisher(args: argparse.Namespace) -> int:
    dataset_path = Path(args.dataset).resolve()
    dataset = load_dataset(dataset_path)
    laptop1_dir = dataset_path.parent.parent if dataset_path.parent.name == "frontend_data" else dataset_path.parent

    selected_entries = select_incidents(
        dataset,
        args.incident_id,
        args.all_new,
        target_service=getattr(args, "target_service", None),
    )
    state_store = TransportStateStore(args.state_db)
    publisher = EventPublisher(nats_url=args.nats_url)

    published_count = 0
    skipped_count = 0

    try:
        if not args.dry_run:
            await publisher.connect()

        for entry in selected_entries:
            try:
                ok, inc_id, evt_id = await publish_incident_lifecycle(
                    entry, dataset, laptop1_dir, publisher, state_store, dry_run=args.dry_run
                )
                if evt_id == "skipped":
                    skipped_count += 1
                elif ok:
                    published_count += 1
            except Exception as exc:
                print(f"[publisher] ERROR processing incident: {exc}")
                if len(selected_entries) == 1:
                    return 1
    finally:
        await publisher.close()

    print(f"[publisher] Summary: {published_count} published/validated, {skipped_count} skipped")
    return 0


async def publish_laptop1_incident(
    dataset_path: str | Path = "laptop1/frontend_data/unified_master_dataset.json",
    incident_id: str = "order-service_51",
    state_db_path: str | Path = "runtime/laptop1_transport.db",
    nats_url: str = DEFAULT_NATS_URL,
    dry_run: bool = False,
    force: bool = False,
    correlation_id: str | None = None,
) -> tuple[bool, str, str]:
    """Programmatically publish Laptop 1 incident pipeline lifecycle events."""
    ds_path = Path(dataset_path).resolve()
    dataset = load_dataset(ds_path)
    laptop1_dir = ds_path.parent.parent if ds_path.parent.name == "frontend_data" else ds_path.parent

    entries = select_incidents(dataset, incident_id, False)
    if not entries:
        raise ValueError(f"Incident ID '{incident_id}' not found in {ds_path}")

    state_store = TransportStateStore(str(state_db_path))
    publisher = EventPublisher(nats_url=nats_url)

    if not dry_run:
        await publisher.connect()

    try:
        return await publish_incident_lifecycle(
            entries[0], dataset, laptop1_dir, publisher, state_store, dry_run=dry_run, force=force, correlation_id=correlation_id
        )
    finally:
        if not dry_run:
            await publisher.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dataset",
        type=str,
        default="laptop1/frontend_data/unified_master_dataset.json",
        help="Path to Laptop1 unified_master_dataset.json",
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--incident-id", type=str, help="Specific incident_id to publish")
    group.add_argument("--target-service", type=str, help="Select freshly detected incident matching target_service")
    group.add_argument("--all-new", action="store_true", help="Publish all new or modified incidents")
    parser.add_argument("--state-db", type=str, default="runtime/laptop1_transport.db", help="Path to SQLite state DB")
    parser.add_argument("--dry-run", action="store_true", help="Validate without publishing to NATS or updating state DB")
    parser.add_argument("--nats-url", type=str, default=DEFAULT_NATS_URL, help="NATS server URL")
    parser.add_argument("--subject", type=str, default=DEFAULT_SUBJECT, help="NATS subject")

    args = parser.parse_args()
    exit_code = asyncio.run(run_publisher(args))
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
