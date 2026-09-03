#!/usr/bin/env python3
"""Bridges Laptop1's unified_master_dataset.json into Laptop2's run_mvp_pipeline.py.

Three modes:
  one-shot  bridge whatever is on disk right now, then exit
  --watch   poll the dataset file for new incident_ids
  --serve   listen for p1's existing phase1_dataset_packaged webhook (event-driven,
            zero p1 code changes -- just set LAPTOP1_NOTIFY_PORT to match --port
            before starting p1)

Usage:
  python scripts/laptop1_to_laptop2_bridge.py \
    --p1-dataset ../p1/frontend_data/unified_master_dataset.json \
    --laptop2-repo ../Debate-and-Sandbox \
    [--incident-id ID] [--watch --poll-seconds 5] [--serve --port 8103]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

CANONICAL_BLOCKS = (
    "system_context",
    "incident_event",
    "infrastructure_topology",
    "service_health_status",
    "telemetry_evidence",
    "injected_chaos_context",
)


class MissingEvidenceError(RuntimeError):
    pass


def load_dataset(dataset_path: Path) -> dict:
    if not dataset_path.is_file():
        raise FileNotFoundError(f"p1 dataset not found: {dataset_path}")
    with open(dataset_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict) or "incidents" not in data:
        raise MissingEvidenceError(f"{dataset_path} is not a unified_master_dataset payload")
    return data


def select_incident(dataset: dict, incident_id: str | None) -> dict:
    incidents = dataset.get("incidents", [])
    if not incidents:
        raise MissingEvidenceError("unified_master_dataset.json has zero incidents")

    if incident_id is None:
        entry = incidents[0]  # pre-sorted hottest-first by contract
    else:
        entry = next(
            (i for i in incidents if i.get("incident_event", {}).get("incident_id") == incident_id),
            None,
        )
        if entry is None:
            raise MissingEvidenceError(f"incident_id '{incident_id}' not present in dataset")

    missing = [b for b in CANONICAL_BLOCKS if not entry.get(b)]
    if missing:
        raise MissingEvidenceError(
            f"incident {entry.get('incident_event', {}).get('incident_id')} "
            f"missing required blocks: {missing} (fail closed, not fabricating)"
        )
    return {b: entry[b] for b in CANONICAL_BLOCKS}


def write_case_file(payload: dict, laptop2_repo: Path, incident_id: str) -> Path:
    problems_dir = laptop2_repo / "problems"
    problems_dir.mkdir(parents=True, exist_ok=True)
    case_path = problems_dir / f"case_{incident_id}.json"
    with open(case_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    return case_path


def run_laptop2_pipeline(laptop2_repo: Path, case_path: Path) -> subprocess.CompletedProcess:
    rel_input = case_path.relative_to(laptop2_repo).as_posix()
    return subprocess.run(
        [sys.executable, "run_mvp_pipeline.py", "--input", rel_input],
        cwd=str(laptop2_repo),
        check=False,
    )


def bridge_once(p1_dataset: Path, laptop2_repo: Path, incident_id: str | None) -> int:
    dataset = load_dataset(p1_dataset)
    payload = select_incident(dataset, incident_id)
    resolved_id = payload["incident_event"]["incident_id"]
    case_path = write_case_file(payload, laptop2_repo, resolved_id)
    print(f"[bridge] incidentId={resolved_id} -> {case_path}")
    result = run_laptop2_pipeline(laptop2_repo, case_path)
    print(f"[bridge] run_mvp_pipeline.py exit={result.returncode}")
    return result.returncode


def bridge_new_incidents(p1_dataset: Path, laptop2_repo: Path, seen_ids: set[str]) -> None:
    try:
        dataset = load_dataset(p1_dataset)
    except MissingEvidenceError as exc:
        print(f"[bridge] skip: {exc}")
        return
    for entry in dataset.get("incidents", []):
        inc_id = entry.get("incident_event", {}).get("incident_id")
        if inc_id and inc_id not in seen_ids:
            seen_ids.add(inc_id)
            try:
                bridge_once(p1_dataset, laptop2_repo, inc_id)
            except MissingEvidenceError as exc:
                print(f"[bridge] skip {inc_id}: {exc}")


def watch(p1_dataset: Path, laptop2_repo: Path, poll_seconds: float) -> None:
    last_mtime = None
    seen_ids: set[str] = set()
    print(f"[bridge] watching {p1_dataset} every {poll_seconds}s")
    while True:
        if p1_dataset.is_file():
            mtime = p1_dataset.stat().st_mtime
            if mtime != last_mtime:
                last_mtime = mtime
                bridge_new_incidents(p1_dataset, laptop2_repo, seen_ids)
        time.sleep(poll_seconds)


def serve(p1_dataset: Path, laptop2_repo: Path, port: int) -> None:
    """Listen on p1's existing phase1_dataset_packaged webhook (event-driven).

    p1's integration/laptop1/phase1_notifier.py already POSTs here after every
    dataset packaging run; nothing previously listened. Point p1 at this port
    via LAPTOP1_NOTIFY_PORT=<port> -- no p1 code changes needed.
    """
    seen_ids: set[str] = set()

    class NotifyHandler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802 (stdlib API name)
            if self.path != "/v1/notify/phase1-dataset":
                self.send_response(404)
                self.end_headers()
                return
            length = int(self.headers.get("Content-Length", 0))
            self.rfile.read(length)  # payload only carries metadata; we re-read the file itself
            print("[bridge] notify received -> checking for new incidents")
            bridge_new_incidents(p1_dataset, laptop2_repo, seen_ids)
            self.send_response(200)
            self.end_headers()

        def log_message(self, fmt: str, *args) -> None:  # silence default access log
            pass

    print(f"[bridge] serving on 127.0.0.1:{port}, waiting for p1's dataset-packaged webhook")
    HTTPServer(("127.0.0.1", port), NotifyHandler).serve_forever()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--p1-dataset", type=Path, required=True,
                         help="Path to p1's frontend_data/unified_master_dataset.json")
    parser.add_argument("--laptop2-repo", type=Path, required=True,
                         help="Path to the Debate-and-Sandbox checkout (final branch)")
    parser.add_argument("--incident-id", type=str, default=None,
                         help="Specific incident_id to bridge; default = hottest (index 0)")
    parser.add_argument("--watch", action="store_true",
                         help="Poll the dataset file and bridge every new incident_id seen")
    parser.add_argument("--poll-seconds", type=float, default=5.0)
    parser.add_argument("--serve", action="store_true",
                         help="Listen for p1's phase1_dataset_packaged webhook instead of polling")
    parser.add_argument("--port", type=int, default=8103,
                         help="Port for --serve; set p1's LAPTOP1_NOTIFY_PORT to match")
    args = parser.parse_args()

    if args.serve:
        serve(args.p1_dataset, args.laptop2_repo, args.port)
    elif args.watch:
        watch(args.p1_dataset, args.laptop2_repo, args.poll_seconds)
    else:
        sys.exit(bridge_once(args.p1_dataset, args.laptop2_repo, args.incident_id))


if __name__ == "__main__":
    main()
