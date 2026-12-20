# Auto-SRE: Demo-Readiness Plan (v2)

**Replaces v1.** v1 was written against `tcp_aum/main`, which is 35 commits behind the real work.
This version is written against the code that is actually running:

| Machine | Repo / branch | Local path |
|---|---|---|
| Laptop 1 (Sujay) | `sk101-art/tcp_aum` @ `integration/ui-laptop1-live-sync` (`306c10a`) + submodule `laptop1` → `sk101-art/p1` (`cffb15e`) | `C:\Users\sujay\Downloads\tcp_aum` |
| Laptop 2 (Shashank) | `Sr-2006/Debate-and-Sandbox` @ `final` (`c117d8e`) | `C:\Users\Shashank\OneDrive\Desktop\Smart horizon hackathon` |
| Business Impact Engine | `prathyusha11006-spec/business-impact-engine` | runs as an HTTP service |

**Audience:** a coding agent. Do the work packages (WP) in order. Each has the goal, the exact
places to change, and acceptance checks. **When this plan and the code disagree, the code wins.**
Adapt, and log the difference in `DEMO_NOTES.md` at the tcp_aum root.

Tasks are tagged **[L1]** (tcp_aum / p1, on Sujay's laptop) or **[L2]** (Debate-and-Sandbox, on
Shashank's laptop or a clone of it). If you only have access to one machine, do your tasks and put the
other side's tasks in `DEMO_NOTES.md` as a handoff list.

---

## 0. Ground rules

1. **Read first:** `DEPLOYMENT_CONTEXT.md` (§47–76), `docs/UI_GATEWAY_API.md`, `docs/status-boundary.md`,
   `ui/INTEGRATION_COMPLETE_SUMMARY.md`. They hold the architecture rules this plan builds on:
   immutable events, one `correlation_id` per incident, the browser never talks to NATS/Python/files
   directly (everything goes through the Express gateway in `ui/server/`), and Shadow fails closed on attestation.
2. **Frozen Phase 2:** never edit `laptop1/phase2/` or `laptop1/contracts/`.
3. **Never lose work.** Before changing anything: `git stash list`, `git status`, and create a backup branch
   `backup/pre-demo-<date>` containing the current working tree (including the uncommitted files).
4. **Truthfulness is a hard requirement** (§57 "Do Not Trust Agent Reports Alone"). Nothing on screen may be
   hard-coded or simulated without a visible `SIMULATED` or `REPLAY` badge.
5. **The debate proposes, it never executes.** Live execution happens only on Laptop 1, only through the
   allowlist in WP4, and only after the policy gate. LLM text never reaches a shell.
6. **Tests stay green** after every WP: `pytest` at the tcp_aum root, `pytest` in `laptop1/`,
   `pnpm -C ui check` (or `tsc --noEmit`) + `pnpm -C ui test` + `pnpm -C ui build`, and on L2 `pytest` at the repo root.
7. **One branch per WP** (`demo/wpN-<name>`), merged into `integration/ui-laptop1-live-sync` after its checks
   pass. Merge to `main` only in WP9.

---

## 1. What is real today, and what is not

**Working and real:**
- Laptop 1 detection: Phase 1 telemetry, Drain3 clustering, chaos injection (`laptop1/chaos_orchestrator.py`),
  frozen Phase 2 memory, `unified_master_dataset.json`.
- Transport: NATS JetStream, `autosre.incident.ready.v1` from L1, `autosre.phase34.completed.v1` back from L2,
  with dedup, correlation IDs and a result consumer (`transport/`, `scripts/laptop1_result_consumer.py`).
- L1 engine controller (`server/engine_controller.py`, `server/app.py`), live event store, run registry,
  and final report assembler.
- **Laptop 2 real pipeline** (`run_mvp_pipeline.py` on `final`): the real `DebateManager` debate, typed proposal,
  Phase 4 shadow-sandbox run with attestation, before/after observations, verification, rollback, cleanup,
  RL advisory + learning episode, canonical JSON/MD report, published via `transport/result_publisher.py`.
- UI (React + Vite + Express gateway): Mission Control, Incident Center, Topology, Infrastructure Monitoring,
  Business Impact and Simulator are wired to live data and SSE.

**Not real or missing (the gaps this plan closes):**

| # | Gap | Where |
|---|---|---|
| G1 | `tcp_aum/scripts/laptop2_pipeline_executor.py` publishes **hard-coded** Phase 3/4 results (confidence `0.94`, fixed `postgres.setting.update`, `metrics_recovered: True`). It is a simulator, not the real L2. If it runs during a demo, the result is fake. | [L1] |
| G2 | The debate is invisible while it runs: L2 publishes only one final `phase34.completed` event. No per-agent turns are streamed. | [L2] + [L1] |
| G3 | No live fix: Phase 4 acts only on `shadow-*` containers. After the result comes back, L1 only runs `chaos_orchestrator.py --reconcile`. `_verify_infrastructure()` is `pass`. No policy gate, no live execution, no measured recovery or MTTR. | [L1] |
| G4 | UI pages still on mock data: `CopilotAssistant.tsx` (`mockAnalyses`), `AuditLog.tsx` (`mockAuditLogs`), `LearningModels.tsx` (`mockModels`), `PolicyManagement.tsx` (`mockPolicies`), `ReportsAnalytics.tsx` (`mockReports`), plus `client/src/data/mockData.ts`. | [L1] |
| G5 | Hard-coded machine details: `server/engine_controller.py` → `NATS_SERVER_URL = "nats://172.51.154.253:4222"`; L2 `.bat` files `cd` into `C:\Users\Shashank\...`. The UI runs on port **3000**, which clashes with Grafana (3000). The Business Impact Engine defaults to `127.0.0.1:8080`, which clashes with api-gateway (8080) if both run on one machine. | [L1] + [L2] |
| G6 | Uncommitted and scratch work on L1 (BI client fixes, `SimulatorTab.tsx`, 9 scratch `.js` files, `bi_test_request.json`, `ui/build-output.txt`, `laptop1-codex-validation/`, `scratch/`). The `laptop1` submodule is dirty (runtime JSON, `drain3_state.bin`) with an untracked `rl_advisor.py` and `chroma_memory_db/`. Related unmerged branches: `origin/chatgpt/final-ui-sync` (`67e020b` BI mapping fix, `ac1c9d1` jury evidence exporter). | [L1] |
| G7 | End-to-end verification from `DEPLOYMENT_CONTEXT.md` §76.4 not done (baseline run ×2, restart recovery). | [L1] + [L2] |
| G8 | No fallback if Wi-Fi, NATS or Ollama fails on stage. | [L1] |

---

## WP0: Secure and clean the working tree [L1]

1. `git switch -c backup/pre-demo-<yyyymmdd>`, `git add -A`, commit "backup: snapshot before demo work", push. Switch back
   to `integration/ui-laptop1-live-sync`.
2. Uncommitted BI fixes (`ui/server/adapters/laptop1/business-engine-client.ts`,
   `ui/client/src/services/businessImpactService.ts`, `ui/client/src/components/SimulatorTab.tsx`):
   - Diff against `67e020b` on `origin/chatgpt/final-ui-sync`. Keep one implementation of
     `mapBusinessProfileToLiveSchema()`, with no duplicates.
   - Cherry-pick `ac1c9d1` (jury evidence exporter) if it applies cleanly.
   - Typecheck, test, build, then commit.
3. Delete the scratch files: root `checks.js, check_deg.js, fix_files.js, fix_mapper.js, fix_yaml.js, remove_indicator.js,
   rewrite.js, rewrite2.js, verify.js`, `bi_test_request.json`, `ui/build-output.txt`, `scratch/`. They are kept in the backup branch.
4. `START_DEMO_LAPTOP1.bat`, `RUN_JUDGE_DEMO.bat`, `scripts/run_stage_a_verifier.py`: read them. Keep and commit the ones
   WP6 reuses; delete the rest.
5. `laptop1-codex-validation/` holds the Phase 1 venv (`.venv-phase1`, per §76.5). Do **not** delete it. Add it to
   `.gitignore`.
6. In `laptop1` (p1): create branch `demo/runtime-hygiene` and commit `rl_advisor.py` if it is real code (read it first).
   Add `frontend_data/*.json`, `frontend_data/*.bin`, `frontend_data/*.lock`, `chroma_memory_db/`,
   `.chroma_memory_db_lease.json` to p1's `.gitignore`, then `git rm --cached` those already tracked. Push p1 and bump the
   submodule pointer in tcp_aum.

**Accept:** `git status` is clean in both repos; all test suites and the UI build pass; the backup branch exists on origin.

---

## WP1: Configuration and portability [L1][L2]

1. **NATS URL** [L1]: replace the constant in `server/engine_controller.py` with
   `os.environ.get("AUTOSRE_NATS_URL", "nats://127.0.0.1:4222")`. Search the whole repo (`.py .ps1 .bat .ts`) for any other
   hard-coded `nats://` or `172.51.` address and do the same. Document the variable in `README.md`.
2. **One config file** [L1]: `config/demo.env.example` (committed) → `config/demo.env` (ignored), loaded by the start
   scripts: `AUTOSRE_NATS_URL, UI_PORT=3001, BUSINESS_ENGINE_URL, BUSINESS_ENGINE_ENABLED, PROMETHEUS_URL=http://127.0.0.1:9090,
   DEMO_MODE=live|replay`.
3. **UI port** [L1]: the gateway uses `process.env.PORT || 3000`. Set `PORT=3001` from the start scripts and update every doc
   and `.bat` that says 3000 for the UI. Leave Grafana on 3000.
4. **Business Impact port**: if BI runs on the same machine as the microservices, use `8095`, never 8080.
5. **L2 paths** [L2]: in `START_AUTO_SRE_LAPTOP2.bat` and `START_DEMO_LAPTOP2.bat`, replace
   `cd /d "C:\Users\Shashank\..."` with `cd /d "%~dp0"`, and read `AUTOSRE_NATS_URL` from the environment or a local `laptop2.env`.

**Accept:** start-up works with the NATS URL coming only from config; `grep -R "172.51\|Users\\Shashank\|Users\\sujay"` over
code (docs excluded) returns nothing.

---

## WP2: Remove the fake result path (G1) [L1]

1. Rename `scripts/laptop2_pipeline_executor.py` → `scripts/laptop2_simulator.py`. It must refuse to run unless passed
   `--simulate`, and it must add `"simulated": true` to every event payload it publishes.
2. Update every reference (scripts, `.bat`, docs, tests) to the new name and flag. The tests that use it as a test double
   stay valid.
3. Gateway + UI: any event or run with `simulated: true` shows an amber **SIMULATED** badge on Mission Control, Incident Center,
   Copilot and Reports.
4. The demo start scripts (WP6) never start the simulator.

**Accept:** starting the demo without Laptop 2 shows Phase 3 as waiting or failed, never a fake success; a test asserts
the simulator refuses to run without `--simulate`.

---

## WP3: Stream the debate live (G2)

### 3a. [L2] Event hook in `debate/debate_manager.py`
- Add `on_event: Callable[[str, dict], None] | None = None` to `DebateManager.__init__`. Default `None` keeps behaviour identical.
- Add `self._emit(type, data)`: a no-op if `on_event` is `None`, otherwise call it inside `try/except` so a streaming failure
  can never break a debate.
- Emit at the points where the code already `print`s or `logger.log_*`s:
  `agent_turn {agent, iteration, root_cause, component, confidence, action_commands, latency_s, parse_ok}`,
  `fast_path {overlap}`, `resample {agent}`, `orchestrator {iteration, consensus_rc, consensus_quality, action_commands}`,
  `safety_veto {reason, blocked_command, layer}`, `score {iteration, confidence, breakdown, semantic_similarity}`,
  `tier {tier, confidence, reason}`.
- Do the same for Phase 4 stages in `shadow_sandbox` (attestation, before observations, fault setup, execution,
  after observations, verification, rollback, cleanup), which already map to the `_build_stage_*` sections in `run_mvp_pipeline.py`.

### 3b. [L2] Publish them over NATS
- New subject `autosre.phase3.debate.turn.v1` and `autosre.phase4.stage.v1` (add them to `shared/subjects.py` on **both** sides).
- Envelope: the same `build_event_envelope` used today, with the incident's `correlation_id`, `root_event_id`, and
  `parent_event_id` = previous streamed event. Add `seq` (int, per correlation).
- Wire it in `transport/processing_worker.py` / `pipeline_adapter.py`: pass an `on_event` into `run_single_problem` that
  publishes with JetStream ack. If publishing fails, log and continue (the final `phase34.completed` remains the source of truth).
- Schemas: `shared/contracts/phase3_debate_turn_v1.schema.json`, `phase4_stage_v1.schema.json` (both repos).

### 3c. [L1] Consume and forward
- The result consumer (or `server/live_event_store.py`) subscribes to both new subjects, validates the schema, stores events per
  `correlation_id`, and ignores events for stale correlations (same rule already used for results).
- The gateway exposes them on the existing SSE stream (see `ui/server/adapters/laptop1/events.ts`). Add the event types to
  `docs/UI_GATEWAY_API.md`.

**Accept:** in a real L1→L2 run, the UI receives every agent turn within 2 s of it happening on L2; the final result still
arrives and matches; L2 tests plus a new unit test for the event sequence pass.

---

## WP4: Policy gate, live fix and measured recovery (G3) [L1]

New package `server/remediation/`.

### 4a. `policy.py`
Input: the validated `phase34.completed` payload. Output `PolicyDecision {decision: AUTO|NEEDS_APPROVAL|BLOCKED, reasons[], action_id}`:
- `BLOCKED` if the debate's safety veto fired, Shadow attestation failed, or Shadow verification failed.
- `AUTO` only if the tier is TIER_1 (confidence ≥ 85), there is no veto, Shadow is VERIFIED, and the action maps fully to the allowlist (4b).
- Otherwise `NEEDS_APPROVAL`.
- The RL advisory is shown but **never** changes the decision (§62: advisory only, no bypass).
- Thresholds are loaded from `config/policy.yaml` (committed), so the Policy page can display them.
- Publish `autosre.policy.decision.v1` and write it to the audit store.

### 4b. `live_executor.py`: the only code that changes the real stack
- Allowed actions only:
  - `recover_chaos(fault, target)` → `laptop1/chaos_orchestrator.py --fault <f> --target <t> --recover`
  - `restart_service(target)` → `docker restart <container>`
  - `set_resources(target, cpu, memory)` → `docker update` within bounds (cpu 0.25–2, memory 256m–2g)
  - `postgres_setting(name, value)` → only `max_connections` (100–500) and `statement_timeout`, through `psql` in the
    `postgres-db` container with `ALTER SYSTEM` + reload
- Allowed targets: the 4 Spring services, `postgres-db`, `redis`, `rabbitmq`. Resolve containers from `docker compose ps --format json`.
- `plan_from_result(result, chaos_context)`: map the typed proposal (`selected_intent` / `execution_capability`) to the
  allowlist. If `injected_chaos_context` shows an active fault, include `recover_chaos` for it. Anything that cannot be mapped
  becomes a `manual_step` (shown in the UI, never executed). Use `subprocess.run([...])` with a list of args, never `shell=True`.
- Execute exactly once per `action_id` (persisted idempotency record). Publish `autosre.execution.live.v1` with the steps run.

### 4c. `recovery.py`
- Implement `_verify_infrastructure()` properly: actuator health for the target and Prometheus checks (discover the real metric
  names via `/api/v1/label/__name__/values`; expected Micrometer `http_server_requests_seconds_*`). Put the PromQL in
  `server/remediation/promql.py`.
- After execution: poll for up to 90 s until p95 latency and 5xx rate are back under thresholds from `config/policy.yaml`.
  MTTR = recovered time minus the `chaos.injected` (or incident detection) time.
- Success → `autosre.recovery.verified.v1 {mttr_seconds, before, after}`.
  Failure → roll back the executed steps where possible (`set_resources` back to the original values, Postgres setting back), then
  `autosre.recovery.failed.v1`.
- Feed the outcome back as RL feedback using the existing `rl.laptop2.feedback` contract, so the reward uses the real recovery result (§62).

### 4d. Approval endpoint
- Gateway `POST /api/actions/:actionId/approve|reject` → Python service → policy store. Approval can never turn `BLOCKED` into executable.
- Every decision, approval and execution goes to the audit store with the same `correlation_id`.

**Accept:** unit tests (veto ⇒ BLOCKED; unmappable command ⇒ manual step, never executed; RL advice cannot change the decision;
execute-once). Integration: a live run reaches `recovery.verified` with a real MTTR (§61 checklist).

---

## WP5: Replace every mock in the UI (G4) [L1]

Keep the current visual design (Gemini-style dark theme, palette rules in `ui/todo.md`). Add data through the gateway only.

1. **Copilot → Live Incident Theater** (the hero screen). Replace `mockAnalyses` with:
   - Top: pipeline stepper (Detect → Memory → Debate → Shadow → Policy → Live Fix → Recovered), driven by the SSE stream.
   - Centre: one card per `debate.turn` (Optimist green, Critic red, Fact-Checker blue, Orchestrator violet; adjust to the
     palette), showing root cause, confidence bar and proposed commands. Fast-path and resample events appear as small notes.
   - Right: confidence gauge (ticks at 65 and 85), score breakdown, safety shield (PASSED or VETO with the blocked command),
     tier, Shadow stage checklist from `phase4.stage`, policy decision with reasons, **Approve / Reject** buttons when
     `NEEDS_APPROVAL`, and a recovery banner "Recovered in m:ss" from `recovery.verified`.
   - When no run is active, show the latest completed run from its final report.
2. **Audit Logs**: the live event store, all subjects, filterable by type, incident and correlation; click to open the payload.
3. **Learning / ML Models**: real RL data only. Read the L2 report's `rl_advisory` and `learning` sections from received
   results, plus episode counts. Show: episodes captured, advisory per incident, reward after recovery. Label the page
   "RL advisory (does not control actions)". If there is no data, show an empty state, not mock models.
4. **Policy Management**: read-only view of `config/policy.yaml` thresholds and the list of real policy decisions with reasons.
   Remove editable mock policies (editing is out of scope).
5. **Reports & Analytics**: the reports produced by `scripts/final_report_assembler.py` (JSON + MD download) plus totals from
   real runs. Remove `mockReports`.
6. Delete `client/src/data/mockData.ts` if nothing imports it. Otherwise keep it only for components that are clearly labelled demo content.
7. Badges: `SIMULATED` (WP2), `REPLAY` (WP8), and "Laptop 2 offline" from the heartbeat.

**Accept:** `grep -R "mock" ui/client/src --include=*.tsx` shows no mock data in rendered views; typecheck, test and build pass;
each page renders with the gateway down (an error state, not a crash).

---

## WP6: Demo scenarios and one-click start [L1]

1. `demo/scenarios.yaml` with three scenarios. Confirm the fault names and params in `laptop1/chaos_orchestrator.py`.
   - `s1_payment_latency`: `network_latency` on `payment-service` → expect AUTO or NEEDS_APPROVAL → recovery.
   - `s2_db_pool_exhaustion`: `http_exhaust_pool` on `order-service` → Shadow tests the Postgres fix → approval → recovery.
   - `s3_safety_veto`: send `debate/input/case_02_safety_veto.json` from L2's test pack through the same transport (a
     curated-evidence incident, labelled "test case" in the UI) → BLOCKED, nothing executed.
2. Scenario runner: extend `server/engine_controller.py` `start_engine` (or add `server/scenario_runner.py`) so one call
   injects the fault, waits for detection, publishes `incident.ready` for the injected incident, and always recovers the
   fault at the end. **Check that the published incident is the injected one.** If detection picked an unrelated
   incident, fail with "injected fault not detected" instead of debating the wrong thing.
3. Gateway `POST /api/scenarios/:id/run`, `POST /api/demo/reset` (recover all faults, clear the current run view, keep history),
   `POST /api/chaos/recover-all` (panic button). Add Simulator-tab buttons for the three scenarios, and keyboard keys 1/2/3/A/R
   on the Theater.
4. `START_DEMO.bat` → `scripts/start-demo.ps1`: check Docker, Ollama models and venvs; load `config/demo.env`; start the
   existing L1 stack (`START_AUTO_SRE_LAPTOP1.bat` logic), the engine service, the result consumer, the BI engine if configured,
   and the UI on 3001; wait for health (NATS connected, L2 heartbeat fresh), then open `http://localhost:3001`.
   `STOP_DEMO.bat` stops only the processes it started and never deletes volumes.

**Accept:** from a cold start, S1 runs from a single click to the recovery banner without touching a terminal.

---

## WP7: Single-laptop mode (backup for demo day) [L1][L2]

If Shashank's laptop or the network fails, the demo must still run on Sujay's laptop.
1. `docker-compose.nats.yml` in tcp_aum: `nats:2` with JetStream (`-js`), bound to `127.0.0.1:4222`.
2. `scripts/start-laptop2-local.ps1`: starts the L2 services from a local clone of Debate-and-Sandbox `final` (path from
   `config/demo.env`: `LAPTOP2_REPO_DIR`) against the local NATS. Reuse the L2 startup steps (shadow stack, receiver,
   worker, publisher), but bring up the shadow stack only on the ports it already uses (15432, 16379, 15672, 25672, 18080–18083).
3. VRAM (6 GB): one debate at a time, qwen2.5:3b workers, qwen2.5:7b orchestrator per `FINAL_V1_NOTES.md`, with fallback to 3b
   via env if 7b does not load within 60 s.
4. `DEMO_TOPOLOGY=two-laptop|single-laptop` in `config/demo.env` selects the mode in `start-demo.ps1`.

**Accept:** with Wi-Fi off, `single-laptop` mode completes S1 and S3 end to end.

---

## WP8: Replay mode (last-resort fallback) [L1]

1. After every successful live run, save all events for that `correlation_id` (from the live event store) with relative
   timestamps to `demo/recordings/<scenario>-<date>.jsonl`. Promote a chosen one to `demo/recordings/golden/` (committed).
2. `DEMO_MODE=replay`, or a UI toggle, plays a golden recording through the same SSE stream at its original speed (`?speed=2` allowed)
   without Docker, NATS or Ollama.
3. A permanent amber **REPLAY** badge on every view. Audit entries are marked `replayed: true`.
4. If L2 or Ollama is offline when a scenario starts, offer replay in a dialog. Never switch to it silently.

---

## WP9: Verification and release [L1][L2]

1. Run `TEST_BASELINE_RUN.ps1` twice and tick every item in `DEPLOYMENT_CONTEXT.md` §76.4 (new correlation ID per run, only the
   matching terminal event accepted, READY→COMPLETED under 300 s, IDs preserved, RL episode written, stale results ignored).
2. Restart-recovery test: kill L1 during `WAITING_FOR_RESULT`, restart it, and confirm it reloads state and accepts the matching result.
3. `scripts/rehearse-demo.ps1`: runs S1→S2→S3 through the gateway API, asserts the expected decision for each, and prints a table
   (scenario, decision, confidence, MTTR, duration). It must pass 3 times in a row in both `two-laptop` and `single-laptop` modes.
4. Merge `integration/ui-laptop1-live-sync` → `main` (resolve conflicts with `main` carefully and keep both READMEs' useful
   content), push, bump the submodule pointers, and tag `demo-v1` in tcp_aum, p1 and Debate-and-Sandbox.
5. Docs: update `README.md` (top section "Run the demo" in 3 steps + architecture diagram), add `docs/DEMO_RUNBOOK.md`
   (night-before checklist, the 3-minute presenter script, failure playbook: L2 offline → single-laptop; Ollama down →
   replay; port clash; stuck approval → reset), and append a §77 "Demo readiness" entry to `DEPLOYMENT_CONTEXT.md`.

---

## 10. Definition of done

- [ ] No hard-coded or simulated data appears without a badge; the old executor only runs with `--simulate`.
- [ ] S1 (live): fault → debate visible turn by turn → Shadow verified → policy → live fix → "Recovered in m:ss" in under 4 minutes.
- [ ] S2 (live): approval required, Approve runs only allowlisted steps, recovery verified.
- [ ] S3: safety veto shown with the blocked command; nothing executed; Approve not offered.
- [ ] Copilot, Audit, Learning, Policy and Reports show only real data or honest empty states.
- [ ] `rehearse-demo.ps1` passes 3× in two-laptop mode and 3× in single-laptop mode.
- [ ] Replay works with Docker, NATS and Ollama stopped, with the REPLAY badge visible.
- [ ] §76.4 checklist and the restart-recovery test pass.
- [ ] All test suites and the UI build pass; frozen Phase 2 untouched; no secrets or machine paths in code.
- [ ] Merged to `main`, tagged `demo-v1`; `DEMO_NOTES.md` lists every deviation from this plan.

## 11. Out of scope
Closed-loop RL (RL stays advisory), editable policies, real authentication, cloud or Kubernetes deployment, Hermes.
