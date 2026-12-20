# Auto-SRE Demo Notes & Plan Deviations

> **Note for Shashank (3 pre-existing bugs found on `Debate-and-Sandbox` branch `final`):**
> 1. **`Orchestrator` never called in `debate/debate_manager.py`**: `run_async()` initialized `orchestration_result = {"solution": {}, ...}` and never invoked `self.orchestrator.synthesize_detailed_async()`, causing real Ollama runs to score `0.0` and fall back to `NO_SUPPORTED_ACTION`. Fixed in `Debate-and-Sandbox` (`demo/live-streaming` @ `9f560c9`, plus `Orchestrator.map_to_phase4_intent()`).
> 2. **`case_id` rewrite causing `REPORT_MISMATCH`**: `run_mvp_pipeline.py` rewrote `case_XX_<name>` -> `case_XX`, colliding with `processing_worker.py` requiring `report_case_id == incident_id`. Fixed in `Debate-and-Sandbox` (`demo/live-streaming` @ `9f560c9`).
> 3. **`report_indexer.py` null-dict crash**: `extract_targets()` called `.get(..., {}).get(...)` on JSON fields whose value was `None` (e.g. `selected_intent: null`), raising `AttributeError`. Fixed in `Debate-and-Sandbox` (`demo/live-streaming` @ `0ae1308`).

## Pre-WP0 Test Baseline (recorded before any WP0 changes)

Base commit: `tcp_aum` `integration/ui-laptop1-live-sync` @ `306c10a` (with uncommitted BI fixes + scratch files), `laptop1` @ `cffb15e`.

| Scope | Command | Result | Notes |
|---|---|---|---|
| `tcp_aum` root (bare `pytest`) | `.venv-phase1\Scripts\python.exe -m pytest -q` | **5 collection errors** (exit 1) | Pre-existing environment/layout issues: (1–2) `laptop1/tests/phase2/test_mcp_timeout.py` & `test_mcp_worker_runtime.py` require `.venv-phase2` (`fastmcp`); (3–4) `laptop1-codex-validation/` is a nested `p1` clone causing `ImportPathMismatchError`; (5) `tests/transport/test_validation.py` hits `ModuleNotFoundError: No module named 'tests.transport'` when `laptop1/tests` is collected in the same pytest invocation. |
| `tcp_aum` `tests/` | `.venv-phase1\Scripts\python.exe -m pytest tests -q` | **67 passed** | Clean pass when scoped to `tests/`. |
| `laptop1/` Phase 1 | `Push-Location laptop1; ..\laptop1-codex-validation\.venv-phase1\Scripts\python.exe -m pytest -m "not runtime" --ignore=tests/phase2 --ignore=tests/integration/test_controller.py -q` | **80 passed, 1 deselected** | Same flags as fresh-worktree verification (`-m "not runtime"`, `--ignore=tests/phase2`, `--ignore=tests/integration/test_controller.py`). `test_controller.py` was excluded from `.venv-phase1` because it imports `chromadb` (which lives in `.venv-phase2`); running `test_controller.py` on its own with `.venv-phase2` passes (**4 passed**). |
| `laptop1/` Phase 2 + Integration | `Push-Location laptop1; ..\laptop1-codex-validation\.venv-phase2\Scripts\python.exe -m pytest -m "not runtime" tests/phase2 tests/integration -q` | **102 passed, 2 deselected** | Must be run from `laptop1/` CWD so relative `tests/fixtures/eval_incidents_fixture.json` resolves. |
| `ui` typecheck | `pnpm -C ui check` | **Passed** (exit 0) | `tsc --noEmit` |
| `ui` unit tests | `pnpm -C ui exec vitest run` | **60 passed** (2 files) | `adapter.test.ts` (35), `events.test.ts` (25) |
| `ui` build | `pnpm -C ui build` | **Passed** (exit 0) | `vite build` + `esbuild` (`dist/index.js` 87.3kb) |

### Laptop 2 (`Debate-and-Sandbox`) Full Test Baseline (`.venv` with `debate/requirements.txt`, `Arse_shadow/requirements.txt`, `nats-py`)

| Branch | Command | Result | Notes |
|---|---|---|---|
| `final` @ `c117d8e` (untouched worktree) | `.venv\Scripts\python.exe -m pytest -q` | **238 passed, 3 skipped, 6 errors** | All 6 errors are `FileNotFoundError` in `tests/transport/test_result_builder.py` for gitignored local `reports/verify_44da93e0765a47a0902be74e08377a53/cases/order-service_51/phase34_report.json`. |
| `demo/live-streaming` @ `611607d` | `.venv\Scripts\python.exe -m pytest -q` | **238 passed, 3 skipped, 6 errors** | Identical 6 `test_result_builder.py` setup errors; updated `target_report` fixture on `demo/live-streaming` to `pytest.skip(...)` when the local `reports/` file is absent. |

---

## WP0 Notes

### Reusable Logic from Deleted Demo `.bat` Files (for WP6)
Before deleting `START_DEMO_LAPTOP1.bat` and `RUN_JUDGE_DEMO.bat` (both preserved in `backup/pre-demo-20261220`), the following checks/invocations are worth reusing in WP6 (`START_DEMO.bat` / `scripts/start-demo.ps1`):
1. **NATS reachability preflight** (`START_DEMO_LAPTOP1.bat`):
   `Test-NetConnection <NATS_HOST> -Port 4222 -WarningAction SilentlyContinue` (using `AUTOSRE_NATS_URL` host/port in WP1/WP6 instead of hard-coded `172.51.154.253`).
2. **Dataset existence check** (`START_DEMO_LAPTOP1.bat`):
   Verify `laptop1\frontend_data\unified_master_dataset.json` exists before starting/publishing.
3. **Incident publisher CLI flags** (`RUN_JUDGE_DEMO.bat`):
   `scripts\laptop1_incident_publisher.py --dataset laptop1\frontend_data\unified_master_dataset.json --incident-id <INCIDENT> --state-db runtime\judge_demo.db --nats-url <NATS>`

---

## WP9 Checklist Additions

- [ ] Make bare `pytest` at the `tcp_aum` root work cleanly: set `testpaths = tests` (or `norecursedirs = laptop1 laptop1-codex-validation`) in `pytest.ini`, exclude `laptop1-codex-validation/` and `laptop1/` from root collection, and fix the `tests/transport/test_validation.py` import clash (`ModuleNotFoundError: No module named 'tests.transport'`).

---

## WP2 & WP3 Live Verification Results (with local Docker NATS `nats -js` on `127.0.0.1:4222`)

### 1. Live Check (a): `laptop2_simulator.py --simulate` → Browser `SIMULATED` Badge
- Ran `scripts/laptop2_simulator.py --simulate --nats-url nats://127.0.0.1:4222` (published 13/13 simulated events for `order-service_51`, `seq=116`).
- Verified `GET http://127.0.0.1:8100/api/runs/current` returned `simulated: true`, `GET http://127.0.0.1:3001/api/system/snapshot` returned `simulated: true`, and `GET http://127.0.0.1:3001/api/incidents/order-service_51` returned `simulated: true`.
- Verified in browser at `http://localhost:3001`: amber **`SIMULATED`** badge is visible next to the **Mission Control** heading (to the right of `LIVE GATEWAY SNAPSHOT`). Incident Center showed `Recorded Incidents (0)` because `laptop1/frontend_data/processed_incidents.json` had 0 incidents in this offline snapshot.

### 2. Live Check (b): Laptop 1 Without Laptop 2 or Simulator
- Called `POST http://127.0.0.1:8100/api/engine/start` (`incident_id=order-service_51`) with no Laptop 2 and no simulator running.
- Engine rejected with `START_FAILED`: `"Laptop 2 heartbeat is stale or missing (>15s). Ensure Laptop 2 daemon is running."` and `GET /api/runs/current` recorded `state: FAILED, simulated: False` — Phase 3 never showed `COMPLETED`.

### 3. Live Check (c): Live Debate Streaming Timing Table (`processing_worker` → NATS → Gateway SSE)
- Gateway `pollPipeline` interval in `ui/server/adapters/laptop1/events.ts`: `2000 ms` when idle, reduced to `500 ms` (`activeStreamTimer`) while an engine run is active (`STARTING`/`RUNNING`).
- Ran `debate/input/case_11_pg_connection_exhaustion.json` through `Laptop2ProcessingWorker` with local NATS (`127.0.0.1:4222`) and live Ollama (`qwen2.5:3b`) while subscribed to `GET http://127.0.0.1:3001/api/laptop1/events`:

| Seq | SSE Event | Turn / Stage | L2 Emit Time (UTC) | Gateway SSE Receive Time (UTC) | Latency (s) |
|---|---|---|---|---|---|
| 1 | `phase3.debate.turn` | `optimist` (iter 1) | `10:20:15.341Z` | `10:20:16.569Z` | **1.228** |
| 2 | `phase3.debate.turn` | `critic` (iter 1) | `10:20:15.342Z` | `10:20:16.570Z` | **1.228** |
| 3 | `phase3.debate.turn` | `fact_checker` (iter 1) | `10:20:15.342Z` | `10:20:16.570Z` | **1.228** |
| 4 | `phase3.debate.turn` | `orchestrator` (iter 1) | `10:20:15.343Z` | `10:20:16.570Z` | **1.227** |
| 5 | `phase3.debate.turn` | `score` (iter 1) | `10:20:15.343Z` | `10:20:16.570Z` | **1.227** |
| 6 | `phase3.debate.turn` | `tier` (iter 1) | `10:20:15.344Z` | `10:20:16.570Z` | **1.226** |
| 7 | `phase3.debate.turn` | `resample` (`critic`) | `10:20:15.345Z` | `10:20:16.570Z` | **1.225** |
| 8 | `phase3.debate.turn` | `critic` (iter 2, +16.7s) | `10:20:32.066Z` | `10:20:32.629Z` | **0.563** |
| 9 | `phase3.debate.turn` | `orchestrator` (iter 2) | `10:20:32.067Z` | `10:20:32.629Z` | **0.562** |
| 10 | `phase3.debate.turn` | `score` (iter 2) | `10:20:32.068Z` | `10:20:32.630Z` | **0.562** |
| 11 | `phase3.debate.turn` | `tier` (iter 2) | `10:20:32.068Z` | `10:20:32.630Z` | **0.562** |
| 12 | `phase3.debate.turn` | `tier` (final) | `10:20:32.069Z` | `10:20:32.630Z` | **0.561** |

- All 12 events arrived spread across Iteration 1 (`10:20:15Z`) and Iteration 2 (`10:20:32Z`, 16.7s later) within **0.56s–1.23s** (< 2s).

### 4. `Debate-and-Sandbox` Full Suite After `run_pipeline.py` Refactor
- `.\.venv\Scripts\python.exe -m pytest -q` (with local NATS running): **243 passed, 7 skipped, 0 errors** (vs. 238-passed baseline; +3 new `test_live_debate_streaming.py` tests + 2 `test_nats_live_receiver.py` tests that ran instead of skipping).

### 5. Pre-WP4 Fix 1: Per-Agent Emit Spacing in `DebateManager`
- Refactored Iteration 1 in `Debate-and-Sandbox/debate/debate_manager.py` to parse, log, and emit each `agent_turn` immediately inside the `while pending: asyncio.wait(..., return_when=asyncio.FIRST_COMPLETED)` loop as each agent task finishes.
- Re-ran `case_01_semantic_consensus.json` through `Laptop2ProcessingWorker` with local NATS (`127.0.0.1:4222`) and live Ollama (`qwen2.5:3b`):
  - `seq=1 | iter=1 | optimist` arrived at `10:34:47.479Z`
  - `seq=2 | iter=1 | critic` arrived at `10:35:01.152Z` (+13.67s)
  - `seq=3 | iter=1 | fact_checker` arrived at `10:35:12.915Z` (+11.76s)
  - `seq=7 | iter=2 | resample (critic)` at `10:35:12.917Z` -> `seq=8 | iter=2 | critic` at `10:35:28.390Z` (+15.47s)
- Note: `case_01_semantic_consensus` ended at `REPORT_MISMATCH` / Phase 3 review before entering Phase 4, so no `phase4.stage` events were emitted in this run.

---

## WP4 Policy Gate, Live Executor & Measured Recovery Verification
- Executed `EngineController.process_remediation_result` end-to-end against local Docker `postgres-db`, `prometheus` (`127.0.0.1:9090`), and NATS (`127.0.0.1:4222`):
  - Policy decision: `AUTO` (`action_id=act_b94f391d6bbe`)
  - Live execution (`postgres_setting` on `postgres-db`): `max_connections=200` (`ALTER SYSTEM` + `pg_reload_conf()`, `status=SUCCEEDED`)
  - Recovery verification: `VERIFIED`, `mttr_seconds=1.793`, `prometheus_reachable=True`
  - NATS subjects published & received: `autosre.policy.decision.v1`, `autosre.execution.live.v1`, `autosre.recovery.verified.v1`, `autosre.rl.laptop2.feedback.v1`
  - Audit trail entries sharing `correlation_id`: `4`; duplicate execution check: `ALREADY_EXECUTED`.

### WP4 Fixes & Live Verification Updates
1. **`postgres_setting` verification & rollback**:
   - `LiveExecutor` now queries `SHOW <name>` and `pg_settings.context` before modifying, runs `ALTER SYSTEM SET` + `pg_reload_conf()`, and checks `SHOW <name>` after: `postmaster` settings (`max_connections`) without a restart report `PENDING_RESTART` (never `SUCCEEDED`); `user`/`sighup` settings (`statement_timeout`) report `SUCCEEDED` only when `SHOW` matches. Original values are tracked for `ALTER SYSTEM RESET` rollback and `/api/demo/reset`.
2. **Recovery degradation proof**:
   - `verify_recovery` now checks pre-remediation health/metrics (`before_check` / `before_snapshot`) and refuses to report `VERIFIED` unless degradation was observed (`NOT_APPLICABLE` otherwise).
3. **Live Docker fault injection & failure path (`order-service`, `chaos_orchestrator.py`, NATS `127.0.0.1:4222`)**:
   - **Success path**: Baseline `order-service` `/actuator/health` `UP` -> injected `pause_container` -> `before_degraded=True` (`actuator=DOWN`) -> `AUTO` policy (`recover_chaos` + `restart_service`) -> `recovery=VERIFIED`, `mttr_seconds=38.973`, `after_actuator=UP`.
   - **Failure path**: Injected `pause_container` -> `before_degraded=True` (`actuator=DOWN`) -> ineffective fix (`restart_service` on `redis`) -> timeout -> `autosre.recovery.failed.v1` + negative RL feedback + `rollback_rc=0` (`chaos_orchestrator.py --recover`).
4. **`REPORT_MISMATCH` & `phase4.stage` streaming timing**:
   - Confirmed pre-existing on `Debate-and-Sandbox` branch `final`: `run_mvp_pipeline.py` lines 854-857 rewrite `case_XX_<name>` -> `case_XX`, while `processing_worker.py` requires `report_case_id == incident_id`. Running with `incident_id="case_01"` / `"case_11"` passed `REPORT_MISMATCH` (both stopped at `NO_SUPPORTED_ACTION` with `qwen2.5:7b` returning `phase3_confidence.score=0.0`); fixed null-subdict crash in `transport/report_indexer.py` (`0ae1308`).
   - Verified `run_phase4_pipeline` against `shadow-postgres-db` (`shadow-net`) with `LiveStreamEventPublisher` over NATS (`autosre.phase4.stage.v1`); all 8 stages streamed live as each stage executed:

| Seq | Stage | Status | Emit Time (UTC) | NATS Recv Time (UTC) | Delta (s) |
|---|---|---|---|---|---|
| 1 | `attestation` | `ATTESTED` | `11:06:33.713304Z` | `11:06:33.799240Z` | **0.0859** |
| 2 | `fault_setup` | `NOT_RUN` | `11:06:33.797117Z` | `11:06:33.799802Z` | **0.0027** |
| 3 | `before_observations` | `CAPTURED` | `11:06:33.968660Z` | `11:06:33.971511Z` | **0.0029** |
| 4 | `execution` | `SUCCESS` | `11:06:34.229040Z` | `11:06:34.232351Z` | **0.0033** |
| 5 | `after_observations` | `CAPTURED` | `11:06:34.485089Z` | `11:06:34.488171Z` | **0.0031** |
| 6 | `verification` | `FAILED` | `11:06:34.719963Z` | `11:06:34.722498Z` | **0.0025** |
| 7 | `rollback` | `COMPLETED` | `11:06:34.960569Z` | `11:06:34.963263Z` | **0.0027** |
| 8 | `cleanup` | `COMPLETED` | `11:06:34.961078Z` | `11:06:34.963263Z` | **0.0022** |

---

## Root Cause Diagnosis (`NO_SUPPORTED_ACTION` & `phase3_confidence.score=0.0`) & Full E2E Proof

### 1. Step-by-Step Diagnosis (Pre-existing on `Debate-and-Sandbox` `final`)
- **a) Agent & Orchestrator parsing**:
  - Workers (`optimist`, `critic`, `fact_checker`) parsed cleanly (no `"Parse fallback"`): `conf=0.95/0.90/0.95`, `primary_component="postgres-db"`, `evidence` grounded.
  - However, `optimist`/`critic` proposed `workload.replicas.scale` and `fact_checker` proposed `workload.resources.patch: {"service":"postgres-db","resource":"max_connections","value":200}`.
- **b) Debate scoring vs `phase3_confidence.score=0.0`**:
  - `DebateManager.run_async()` initialized `orchestration_result = {"solution": {}, ...}` and **never called `self.orchestrator.synthesize_detailed_async()`** when agents succeeded (`all_agents_failed == False`).
  - `calculate_deterministic_confidence(agent_responses, {})` hit `if not orchestrator_solution: return 0, metadata`, forcing `score=0.0`, `component_agreement=0.0`, and `evidence_count=0`.
- **c) Where `NO_SUPPORTED_ACTION` was raised & Phase 4 supported actions**:
  - With `solution={}`, `action_publisher.build_action_proposed()` fell back to `intent_type="NO_SUPPORTED_ACTION"`.
  - Phase 4 (`Arse_shadow/shadow_sandbox/run_pipeline.py`) only executes typed MVP capabilities (`postgres.setting.update`, `container.restart`, plus `redis.eviction_policy.update` in catalog), so it skipped all 8 stages (`ATTESTATION_SKIPPED` -> `NO_SUPPORTED_ACTION`).
- **d) `final` branch comparison**:
  - `git diff final -- debate/orchestrator.py debate/scoring.py debate/action_publisher.py debate/config.py` was empty, and `git show final:debate/debate_manager.py` also omitted `synthesize_detailed_async()` and contained the `case_XX_<name> -> case_XX` rewrite in `run_mvp_pipeline.py`. All three bugs were pre-existing on `final`.
- **e) Models**:
  - `debate/config.py` configures `WORKER_MODEL="qwen2.5:3b"` and `ORCHESTRATOR_MODEL="qwen2.5:7b"`. Workers ran `qwen2.5:3b`; the orchestrator and `exact_envelope.source.model_name` use `qwen2.5:7b`.

### 2 & 3. Fixes Applied in `Debate-and-Sandbox` (`demo/live-streaming`)
- `debate/debate_manager.py`: wired `await self.orchestrator.synthesize_detailed_async(lean_header, agent_responses)` in `run_async()`.
- `debate/orchestrator.py`: passed `catalog_intent` and `action_commands` in `compress_agent_state()`, aligned `normalize_solution()` keys (`consensus_rc`, `final_rca`, `final_triage`, `final_stab`) for deterministic scoring, and added `map_to_phase4_intent()` for DB connection-pool exhaustion (`postgres.setting.update`) and service latency (`container.restart`) while preserving safety-veto blocking.
- `run_mvp_pipeline.py`: removed the `case_XX_<name> -> case_XX` rewrite so `report_case_id`, `summary_incident_id`, and `incident_id` always match (including real Laptop 1 IDs like `order-service_51`).

### 4. End-to-End Proof (No Hand-Built Inputs)
1. Injected real Laptop 1 fault: `chaos_orchestrator.py --fault pause_container --target order-service` (`before_degraded=True`, `/actuator/health=DOWN`).
2. Ran `scripts/laptop1_incident_publisher.py --dataset laptop1/frontend_data/unified_master_dataset.json --incident-id order-service_51 --nats-url nats://127.0.0.1:4222` (`rc=0`).
3. Laptop 2 (`Laptop2IncidentReceiver` -> `Laptop2ProcessingWorker` with real Ollama `qwen2.5:3b` + `qwen2.5:7b` and `shadow-postgres-db` / `shadow-order-service` / `shadow-redis`) completed (`PROCESSING_COMPLETE`, `incident_id="order-service_51"`), streaming `3` debate turns + all 8 Phase 4 stages:
   `[(4, 'attestation', 'ATTESTED'), (5, 'fault_setup', 'NOT_RUN'), (6, 'before_observations', 'CAPTURED'), (7, 'execution', 'SUCCESS'), (8, 'after_observations', 'CAPTURED'), (9, 'verification', 'PASSED'), (10, 'rollback', 'NOT_REQUIRED'), (11, 'cleanup', 'COMPLETED')]`
   with `final_outcome="SANDBOX_VERIFIED"` and `autosre.phase34.completed.v1` published.
4. WP4 (`EngineController.process_remediation_result`) evaluated `decision=AUTO`, executed live remediation (`exec=EXECUTED`), and verified recovery (`recovery=VERIFIED`, `mttr_seconds=129.483`, `/actuator/health=UP`), publishing `autosre.policy.decision.v1`, `autosre.execution.live.v1`, `autosre.recovery.verified.v1`, and `autosre.rl.laptop2.feedback.v1`.

### 5. Pre-WP5 Verification Updates (Fresh Detection, Shadow `NOT_APPLICABLE`, Safety Veto & Full L2 Suite)
- **Full `Debate-and-Sandbox` suite** (with local NATS `127.0.0.1:4222`): **`246 passed, 7 skipped`** (vs. `243 passed` baseline; +3 new tests).
- **`case_02_safety_veto.json` through real pipeline**: `run_mvp_pipeline.py --input debate/input/case_02_safety_veto.json` (`qwen2.5:3b` + `qwen2.5:7b` + `Orchestrator`) -> `outcome=NO_SUPPORTED_ACTION`, WP4 `evaluate_policy` -> **`BLOCKED`** (`['AI-proposed: manual_step(unknown); fault rollback: none', 'Shadow verification not verified (status=NO_SUPPORTED_ACTION)']`).
- **Fresh Phase 1 Detection + Shadow `NOT_APPLICABLE` + Provenance E2E Proof**:
  1. Paused `order-service` (`before_degraded=True`, `/actuator/health=DOWN`), ran `laptop1/continuous_telemetry.py` + `laptop1/phase1_processor.py --reset-drain` + `laptop1/package_ml_dataset.py` -> freshly detected **`order-service_1`** (`generated_at: 2026-12-20T12:22:55Z`).
  2. Published via `scripts/laptop1_incident_publisher.py --target-service order-service` (no `--incident-id`, 7/7 events published).
  3. Laptop 2 ran real Ollama debate + shadow sandbox (`fault_setup=NOT_RUN` -> `verification=NOT_APPLICABLE`, `final_outcome=VERIFICATION_NOT_APPLICABLE`).
  4. WP4 policy gate returned **`NEEDS_APPROVAL`** (never `AUTO`) with reason `'AI-proposed: none; fault rollback: pause_container(order-service)'` and `'Shadow verification NOT_APPLICABLE (fault not reproduced in shadow)'`; operator approval executed `recover_chaos` (`order-service` unpaused) -> `recovery=VERIFIED`, `mttr_seconds=190.295`, `/actuator/health=UP`.
- **Unit tests (`tcp_aum`)**: `pytest tests -q` -> **`81 passed`**.
