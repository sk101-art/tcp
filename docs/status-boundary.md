# One-click orchestration and UI status boundary

## Outcome

`START_AUTO_SRE.bat` is the Windows entry point for the currently integrated
Laptop 1 system. It initializes the pinned submodule, validates the two Python
environments, starts the UI status projector, warms the integration service,
starts Docker without deleting volumes, starts the Phase 1 collectors, runs
Phase 1 once, and waits for `PHASE3_INPUTS_READY`.

`STOP_AUTO_SRE.bat` stops only the PIDs recorded by this launcher, verifies
process identity before termination, stops the integration service, and uses
`docker compose stop`. It preserves volumes, Chroma memory, SQLite state, and
run artifacts.

## Runtime status layout

The UI reads stable, atomic projections from one parent-owned tree:

```text
runtime/status_bar/
  pipeline/current.json
  phase1/current.json
  phase2/current.json
  phase3/current.json
  phase4/current.json
  rl/current.json
  business_impact/current.json
  hermes/current.json
```

The underscore in `status_bar` is intentional: it avoids quoting and URL/path
escaping problems on Windows and in future containers.

Each phase document conforms to
`shared/contracts/ui_phase_status_v1.schema.json`. The pipeline index conforms
to `shared/contracts/ui_pipeline_status_v1.schema.json`. Updates are written to
a same-directory temporary file and atomically replaced, so the UI never reads
half-written JSON.

The monitor observes the service every 500 ms and writes immediately after a
state change. It also refreshes the projection heartbeat every five seconds.
Large artifact checksums are cached by path, size, and modification time.

## Truthful component meanings

| Component | Current meaning |
|---|---|
| Phase 1 | Canonical ingestion dataset and incident count |
| Phase 2 | Frozen memory/filter result, decision counts, and manifest |
| Phase 3 | Input handoff only; `INPUT_READY` never claims debate executed |
| Phase 4 | Reserved and `NOT_CONNECTED` until Laptop 2 is integrated |
| RL | Reserved and `NOT_CONNECTED` until the RL service is integrated |
| Business Impact | Reserved for Mark 2; exposes the existing Phase 2 artifact as a candidate input without changing Phase 1 or 2 |
| Hermes | Reserved and intentionally outside the critical path |

## UI behavior

The UI should watch `pipeline/current.json` and then read the component paths
listed in its `components` array. Use `revision` to ignore an older projection
and `observed_at` to show staleness. A component status is operational data,
not an execution command.

Recommended status-bar mapping:

| State | UI treatment |
|---|---|
| `PENDING`, `WAITING_FOR_INPUT` | neutral |
| `STARTING`, `RUNNING` | animated |
| `SUCCEEDED`, `INPUT_READY` | complete |
| `FAILED` | failed with `error` |
| `NOT_CONNECTED` | disabled/future |
| `STOPPED` | offline |

## Future multi-laptop synchronization

These files are local UI read models, not the cross-laptop transport. Do not
place this runtime directory on a network share or synchronize it with cloud
drive software. Mark 2 adapters should publish the same contract fields through
NATS JetStream and let one local projector update these files. That preserves
ordering, acknowledgements, replay, and low latency while keeping the UI contract
unchanged.

Laptop 2, RL, BI, and Hermes can therefore connect later without adding new
extraction logic to Phase 1 or changing frozen Phase 2 internals.

## Verification

Before startup:

```powershell
.\scripts\verify-status-boundary.ps1 -ContractsOnly
```

After startup:

```powershell
.\scripts\verify-status-boundary.ps1
Get-Content .\runtime\status_bar\pipeline\current.json -Raw
```
