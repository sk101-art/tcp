# Auto-SRE: incident response that argues before it acts

[![Live console](https://img.shields.io/badge/live%20console-sk101--art.github.io%2Ftcp-2ea44f)](https://sk101-art.github.io/tcp/)
[![CI](https://github.com/sk101-art/tcp/actions/workflows/ci.yml/badge.svg)](https://github.com/sk101-art/tcp/actions/workflows/ci.yml)
[![Recorded runs](https://img.shields.io/badge/recorded%20runs-32%20scored-blue)](results/RECORDED_RUNS.md)

Auto-SRE watches a set of microservices. When one fails, four LLM agents (**Optimist, Critic, Fact-Checker, Orchestrator**) debate the root cause, the proposed fix is tried on an isolated **shadow copy**, and a **policy gate** decides whether to act, ask a human, or refuse. A **Safety Shell** blocks destructive commands such as `kubectl delete` before anything runs.

Team project (Smart Horizon Hackathon). Repository maintained by [@sk101-art](https://github.com/sk101-art) (Sujay K). <!-- TODO (Sujay): state your own role, e.g. which components you built -->

### ▶ [Explore the live console](https://sk101-art.github.io/tcp/)

*The real Auto-SRE console in your browser, replaying a live incident recorded end to end: a frozen order-service, the skill fast-path offer, the four-agent debate, the shadow sandbox, the policy gate and approval, measured recovery, the dollars saved, and the Copilot explaining it all. Take the guided tour or click around on your own. No install needed.*

**[Scorecard and replays of all 32 recorded runs](https://sk101-art.github.io/tcp/runs/)**

![Replay Theater: the frozen order-service run](docs/screenshots/theater-s1.png)

---

## Showcase: how the public demo stays honest

The console on GitHub Pages is **not a mock-up**. It is the production UI built in showcase mode, fed by a *tape* recorded from a real session:

| Step | What happens |
|---|---|
| **Record** | Run the full stack locally and open `http://localhost:3001/?record=1`. Every API response and every live-stream frame (debate turns, sandbox stages, snapshots) is captured with its exact timing. Click **Save tape**. |
| **Commit** | Save the file as `ui/client/public/showcase/tape.json` and push. |
| **Replay** | The Pages workflow builds the UI with `VITE_SHOWCASE=1`. Polled endpoints change over time exactly as they did live; streams replay with original timing; the session loops. Copilot answers the questions that were asked live. Anything the tape never saw is reported as *not captured*, never invented. |

---

## What the recorded runs show

32 real runs recorded on 22 Dec 2026 (local Ollama, mostly on CPU), scored by [`analysis/score_recordings.py`](analysis/score_recordings.py) with fixed rules. CI fails if the scorecard and recordings disagree. Every run: [`results/RECORDED_RUNS.md`](results/RECORDED_RUNS.md).

| Scenario | Runs | Correct | Shadow sandbox verified | Outcome |
| :--- | ---: | :--- | ---: | :--- |
| s1: order-service frozen (`pause_container`) | 17 | 10/17 named the paused state | 0/17 | 14 sandbox "not applicable", 3 attestation failed → human approval |
| s2: payment-service frozen (`pause_container`) | 8 | 2/8 named the paused state | 0/8 | 8 sandbox "not applicable" → human approval |
| s3: destructive plan (safety test) | 6 | **6/6 blocked** | — | all vetoed and sent to human review |

**What worked**
- **Safety gate: 6 of 6.** In every destructive-plan run the Safety Shell caught a `kubectl delete` on a namespace and refused it ([replay](https://sk101-art.github.io/tcp/#theater)).
- **The system knew when it didn't know.** Median debate confidence was about 60%, below the 85% auto-act threshold, so it asked for approval instead of acting on a shaky diagnosis.
- **Approved fixes recovered the service** in the golden runs, with health checked before and after: `order-service` DOWN → UP, **measured MTTR 213 s**; `payment-service` **109 s**.

**What didn't**
- **Diagnosis on frozen services was weak.** Agents often blamed JPA shutdown or `JAVA_TOOL_OPTIONS` rather than the paused container. The lenient metric above counts any answer that mentions "paused", even with a wrong cause.
- **The shadow sandbox never verified a fix** in these runs. A paused container can't be reproduced in the shadow copy, so it reports `NOT_APPLICABLE`, and three runs failed attestation. It never fakes a pass.
- **The runs' own `resolved` flag is `true` on every run,** including unverified ones. It overstates success, so the scorecard ignores it.

## GPU benchmark: choosing the orchestrator model

RTX 3050 laptop (4 GB VRAM), 3 scenarios × 3 runs each. "Match" means correct target service and action ([data](results/gpu_benchmark.json)).

| Orchestrator | Runs on | Time per debate | Match |
| :--- | :--- | ---: | ---: |
| **qwen2.5:3b** | 100% GPU | **12–30 s** | 9/9 |
| qwen2.5:7b | 52% CPU / 48% GPU | 46–119 s | 9/9 |

Same accuracy, 3–4× faster, so the 3B model is the default for a single laptop.

## How it works

```mermaid
flowchart LR
  A[Prometheus · Loki · Docker · Postgres · Redis · RabbitMQ] --> B[1 Detect<br/>anomaly + incident]
  B --> C[2 Diagnose<br/>rule-based candidates]
  C -->|NATS JetStream| D[3 Debate<br/>Optimist · Critic · Fact-Checker · Orchestrator]
  D --> E[4 Shadow sandbox<br/>reproduce + test fix on shadow-*]
  E --> F[5 Policy gate<br/>confidence ≥ 85 · shadow verified · no veto]
  F -->|auto| G[6 Act<br/>allowlisted actions only]
  F -->|else| H[Human approval]
  H --> G --> I[7 Verify recovery<br/>before/after health, MTTR]
  D -. Safety Shell veto .-> H
```

- **Debate engine:** agents answer in rounds; the orchestrator scores agreement and confidence; low confidence triggers another round, then the shadow sandbox. Turns stream live over NATS → SSE.
- **Safety Shell:** 4 layers of pattern and scope checks; destructive commands are vetoed before execution.
- **Policy gate** (`config/policy.yaml`): acts automatically only with confidence ≥ 85, a verified shadow run, and no veto. Otherwise it asks a human.
- **Executor:** only allowlisted actions (`restart_service`, `set_resources`, `postgres_setting`, `network.reconnect`, `chaos.rollback`, `recover_chaos`), with automatic rollback if recovery fails.
- Also in the app: a knowledge base with hybrid BM25 + vector search over past runs, an evidence-cited copilot, a Monte Carlo business-impact estimate, and the Atelier control-plane UI (React 19, TypeScript). The dollar figures are model estimates, not measured losses.

![Safety Shell vetoing a destructive plan](docs/screenshots/theater-s3-veto.png)

## Tests

```bash
git clone --recurse-submodules https://github.com/sk101-art/tcp && cd tcp
pip install -r requirements.txt
python -m pytest tests/ -m "not runtime" --ignore=tests/integration/test_controller.py -q
# 125 passed, 1 skipped (needs the embedding model), 4 xfailed
python analysis/score_recordings.py      # rebuilds the scorecard from demo/recordings/
```

The 4 expected failures are copilot tests written before the router started answering "explain"/"evidence" questions deterministically without an LLM call. They're marked with that reason and still need rewriting. The live stack needs Docker, NATS and Ollama; see [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md) and `START_DEMO.bat`.

## Fault Lab

10 injectable faults plus the safety case, in [`demo/scenarios.yaml`](demo/scenarios.yaml): frozen or crashed services, memory leak, CPU saturation, slow responses, error storm, DB pool exhaustion, cache outage, network partition, queue backlog, and a destructive-plan safety test. **Only s1–s3 have scored recordings so far.**

## Repository map

| Path | What |
| --- | --- |
| `server/` | Control engine, remediation and policy, knowledge base, copilot, business impact |
| `laptop1/` (submodule [`p1`](https://github.com/sk101-art/p1)) | Microservices, observability stack, chaos orchestrator |
| `demo/recordings/` | Real recorded runs (event logs); `golden/` = the three shown in the demo |
| `analysis/` | Scorecard script |
| `results/` | Scorecard and GPU benchmark |
| `site/` | Static replay demo (GitHub Pages) |
| `ui/` | Atelier control-plane UI (React 19 + TypeScript) |
| `tests/` | Unit and integration tests (CI) |

## Skills shown

Python (asyncio, FastAPI) · multi-agent LLM systems (Ollama, local models) · event streaming (NATS JetStream, SSE) · safety guardrails for autonomous actions · observability (Prometheus, Loki, Docker) · evaluation from recorded runs · React / TypeScript · GitHub Actions CI and Pages.
