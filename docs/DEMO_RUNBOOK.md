# AutoSRE Demo Runbook

## 1. Night-Before Checklist
- [ ] **Laptop 1 (`tcp_aum`)**: On branch `integration/ui-laptop1-live-sync` (or `main` after release), `git status` clean, `ui/dist/index.js` built (`pnpm -C ui build`).
- [ ] **Laptop 2 (`Debate-and-Sandbox`)**: **MUST** be on branch `demo/live-streaming` (NOT `final`). Verify `qwen2.5:3b` is pulled (`ollama list`).
- [ ] **Environment**:
  - `single-laptop` (default): `DEMO_TOPOLOGY=single-laptop`, `DEMO_MODE=live`, `AUTOSRE_NATS_URL=nats://127.0.0.1:4222`, `DEBATE_ORCHESTRATOR_MODEL=qwen2.5:3b`.
  - `two-laptop`: `DEMO_TOPOLOGY=two-laptop`, `AUTOSRE_NATS_URL=nats://<nats-host-ip>:4222` on both machines.
- [ ] **GPU Check**: Confirm `CUDA_VISIBLE_DEVICES`, `OLLAMA_NUM_GPU`, `OLLAMA_LLM_LIBRARY` are NOT set in Windows environment variables (`start-auto-sre.ps1` warns if set).
- [ ] **Golden Recordings**: Verify `demo/recordings/golden/{s1,s2,s3}.jsonl` exist for offline replay fallback.
- [ ] **Skill State Reset**: Run `powershell -ExecutionPolicy Bypass -File scripts/reset-demo-skills.ps1` so `rke.db` is backed up and the golden `s1` skill is `approved` with clean stats (no leftover test failures).
- [ ] **Dry Run**: Run `START_DEMO.bat`, execute `scripts/rehearse-demo.ps1 -Iterations 1`, then run `STOP_DEMO.bat`.

---

## 2. 3-Minute Presenter Script

1. **0:00 – 0:30 | Set the Stage (Mission Control / Infrastructure)**
   - Show the live Docker microservices fleet (`api-gateway`, `auth-service`, `order-service`, `payment-service`, `postgres-db`, `redis`, `rabbitmq`) and `NATS: CONNECTED • L2 Healthy: true`.
   - Switch to **Live Theater**.

2. **0:30 – 1:45 | S1: Live Fault → Multi-Agent Debate → Human-in-the-Loop Recovery**
   - Click **`[1] S1: Paused order-service`** (or press `1`).
   - Point out Phase 1 detecting the live fault, then **Phase 3 Live Debate Turns** streaming turn-by-turn from local Ollama (`optimist`, `critic`, `fact_checker`, `orchestrator`), followed by **8 Phase 4 Shadow Sandbox Stages**.
   - When the amber **Human Approval Required** banner appears (`NEEDS_APPROVAL`, confidence `< 85%`), highlight that AutoSRE never auto-executes below the policy threshold.
   - Click **`Approve & Execute (A)`** (or press `A`). Show `recover_chaos` + `restart_service(order-service)` executing and **Recovery Verification & MTTR** flipping to **`VERIFIED`** (`actuator_health: DOWN → UP`).

3. **1:45 – 2:30 | S3: Safety Shell Veto (`case_02`)**
   - Click **`Reset`**, then click **`[3] S3: Safety veto (test case)`** (or press `3`).
   - Show the destructive namespace-reset recommendation immediately blocked by **Layer 2 Scoped Destructive Pattern**: `Decision: BLOCKED` with **`VETO: ...`** and no Approve button offered.

4. **2:30 – 3:00 | Audit Trail & Fallback Guarantee**
   - Open **Audit Logs** to show immutable JSONL records (`policy.decision`, `action.approved`, `recovery.verified`).
   - Mention that if Laptop 2 or Wi-Fi drops, `single-laptop` mode runs 100% locally on `127.0.0.1`, and `DEMO_MODE=replay` replays golden recordings with a permanent amber **`REPLAY`** badge.

---

## 3. Failure Playbook

| Failure | Immediate Recovery |
|---|---|
| **Laptop 2 / LAN unreachable** | Switch `DEMO_TOPOLOGY=single-laptop` and `AUTOSRE_NATS_URL=nats://127.0.0.1:4222` in `config/demo.env`, restart via `STOP_DEMO.bat` → `START_DEMO.bat`. |
| **Ollama or Docker down** | Toggle **Replay Mode: ON** in Live Theater (or accept the **Offline Replay Confirmation** dialog, or set `DEMO_MODE=replay`) to run golden recordings `s1`/`s2`/`s3`. |
| **Port clash (`3001`, `8100`, `8102`, `4222`)** | Run `STOP_DEMO.bat`; if a stale process remains, check `netstat -ano | findstr :<port>` and stop only the conflicting PID. |
| **Stuck approval or active chaos** | Click **`Recover All`** (panic button) then **`Reset`** in Live Theater (or `POST /api/chaos/recover-all` + `POST /api/demo/reset`). |
