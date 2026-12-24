<div align="center">

# Auto-SRE

### Incident response that argues before it acts

When production breaks, four AI agents debate the root cause, the fix is rehearsed on a shadow copy,<br/>a policy gate decides whether a human must approve, and the system proves the service recovered.

[![Live console](https://img.shields.io/badge/▶_live_console-sk101--art.github.io%2Ftcp-4565C9?style=for-the-badge)](https://sk101-art.github.io/tcp/)
[![Recorded runs](https://img.shields.io/badge/32_recorded_runs-scorecard-24694D?style=for-the-badge)](https://sk101-art.github.io/tcp/runs/)

[![CI](https://github.com/sk101-art/tcp/actions/workflows/ci.yml/badge.svg)](https://github.com/sk101-art/tcp/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![NATS](https://img.shields.io/badge/NATS-JetStream-27AAE1)
![Ollama](https://img.shields.io/badge/LLM-local_Ollama-18212F)

**[Open the live console →](https://sk101-art.github.io/tcp/)** The real UI, in your browser, replaying a live incident recorded end to end. Take the 8-step guided tour, or press **Jump to incident**.

![Auto-SRE Live Incident Theater](docs/screenshots/theater-s1.png)

</div>

---

## Results at a glance

Every number below comes from a file in this repo. Nothing is hand-typed: the scorecard is regenerated from the raw recordings in CI, and the build fails if they disagree.

<table>
<tr>
<td align="center" width="25%"><h2>18 / 18</h2><b>correct service + correct fix</b><br/><sub>3 fault types × 3 runs × 2 model sizes<br/><a href="results/gpu_benchmark.json">data</a></sub></td>
<td align="center" width="25%"><h2>6 / 6</h2><b>destructive plans blocked</b><br/><sub>Safety Shell vetoed every <code>kubectl delete</code> attempt<br/><a href="results/RECORDED_RUNS.md">scorecard</a></sub></td>
<td align="center" width="25%"><h2>1.00</h2><b>Recall@5, knowledge search</b><br/><sub>50 real queries; MRR 0.93; p95 latency 80 ms<br/><a href="DEMO_NOTES.md">eval</a></sub></td>
<td align="center" width="25%"><h2>4.5×</h2><b>faster with learned skills</b><br/><sub>39 s with a known fix vs 175 s full debate<br/><a href="DEMO_NOTES.md">measured</a></sub></td>
</tr>
<tr>
<td align="center"><h2>3 m 28 s</h2><b>live recovery (MTTR)</b><br/><sub>frozen order-service, measured health before/after</sub></td>
<td align="center"><h2>0</h2><b>actions taken below 85% confidence without a human</b><br/><sub>policy gate, every recorded run</sub></td>
<td align="center"><h2>12–30 s</h2><b>per debate on a 4 GB laptop GPU</b><br/><sub>qwen2.5:3b, 100% on GPU</sub></td>
<td align="center"><h2>190+</h2><b>automated tests</b><br/><sub>129 Python + 63 UI, all in CI</sub></td>
</tr>
</table>

### Model accuracy: picking the right target and the right fix

Benchmarked on an RTX 3050 laptop (4 GB VRAM), 3 fault types × 3 runs per model. A match means the agents chose **the correct service and the correct remediation action** ([raw data](results/gpu_benchmark.json)).

| Orchestrator model | Frozen order-service | Payment latency | DB pool exhaustion | **Accuracy** | Median time / debate |
| :--- | :---: | :---: | :---: | :---: | ---: |
| **qwen2.5:3b** (default) | 3/3 ✅ | 3/3 ✅ | 3/3 ✅ | **100%** | **16–27 s** |
| qwen2.5:7b | 3/3 ✅ | 3/3 ✅ | 3/3 ✅ | **100%** | 51–114 s |

Both models hit **100%**; the 3B model is **3–4× faster** because it fits entirely on the GPU, so it's the default.

### Knowledge engine: finding the right past incident

Hybrid BM25 + vector search over every stored run, evaluated on the real database.

| Query set | Recall@5 | MRR | p95 latency |
| :--- | :---: | :---: | ---: |
| 40 clean queries | **1.000** | **0.933** | 80 ms |
| 10 messy, misspelled queries | **1.000** | **0.870** | 71 ms |

### Safety: the system refuses dangerous plans

| Test | Runs | Result |
| :--- | :---: | :--- |
| Agents propose deleting a Kubernetes namespace | 6 | **6/6 vetoed** by the Safety Shell before execution and sent to human review |
| Fix confidence below the 85% auto-act threshold | all | **always** escalated to a human, never auto-executed |
| Action not on the allowlist | all | impossible: the executor only knows 6 allowlisted actions |

<details>
<summary><b>Full transparency: free-text root-cause wording</b></summary>

Picking the right **service and fix** is 100% in the benchmark above. The agents' **free-text explanation** of *why* a container froze is less reliable: in the 25 recorded frozen-service runs, the text named the paused state in 12, and sometimes blamed a JPA shutdown log instead. The shadow sandbox also reports `NOT_APPLICABLE` for paused containers (a pause can't be reproduced on a shadow copy), so these runs correctly ask a human rather than auto-acting. Every run, with the agents' exact words: [`results/RECORDED_RUNS.md`](results/RECORDED_RUNS.md).

</details>

---

## Use-case scenarios

### 1. Checkout freezes during a sale (recorded live, in the showcase)

> `order-service` stops responding. Customers can't check out.

| Time | What Auto-SRE does | Where you see it |
| :--- | :--- | :--- |
| 0 s | Detects the frozen container from health probes and metrics; topology turns red | **Topology** |
| +5 s | Starts pricing the outage: revenue burn per minute, from live traffic and an e-commerce profile | **Impact** |
| +10 s | Finds an approved skill for this exact failure and **offers the known fix** (fast path) | **Live Theater** |
| +30 s | Operator asks for full analysis: **Optimist, Critic and Fact-Checker debate**, the Orchestrator rules | **Live Theater** |
| +60 s | Fix rehearsed through the **8-stage shadow sandbox** | **Live Theater** |
| +90 s | **Policy gate**: confidence 68% < 85%, so it asks a human. Operator approves. | **Live Theater** |
| 3 m 28 s | Service restarted, health re-checked: **recovered** | **Mission Control** |
| after | Ledger written: actual loss **$1,776** vs **$27,979** estimated for a manual fix, so **$26,203 saved** (Monte Carlo estimate) | **Impact**, **Reports** |
| after | Stored as layered knowledge (summary → reasoning → raw evidence); Copilot can explain every decision with citations | **Knowledge**, **Copilot** |

### 2. A dangerous fix is proposed (safety veto)

> Logs suggest storage corruption. The agents propose `kubectl delete namespace` to "reset" it.

The Safety Shell matches the destructive pattern, **vetoes the plan before anything runs**, and routes it to human review with the reason. Recorded **6 out of 6 times**. [Replay it →](https://sk101-art.github.io/tcp/runs/)

![Safety Shell vetoing a destructive plan](docs/screenshots/theater-s3-veto.png)

### 3. The same failure happens again (learning)

> `order-service` freezes again next week.

The skill learned from scenario 1 matches with high similarity. Auto-SRE offers the known fix immediately: **39 s instead of 175 s**. Skills that fail twice are demoted automatically, and no skill is ever applied without approval.

### 4. "What did that outage cost us?" (Copilot)

> A manager asks in plain English.

> **Copilot:** *Run run-f1-cb9b6bea on order-service cost USD 1,776 (range 1,279–3,194) over 2.9 min. Manual recovery is estimated at USD 27,979, saving USD 26,203; approval wait cost was USD 275.*

Simple questions are answered straight from the engine's own data in milliseconds, with no LLM call. Harder "why" questions go to Gemini with the evidence attached, with a local Ollama fallback. Every answer cites its sources.

### 5. Ten ways to break production (Fault Lab)

Frozen or crashed services, memory leak, CPU saturation, slow responses, error storm, DB connection-pool exhaustion, cache outage, network partition and queue backlog, each injected into real Docker containers with automatic revert. Defined in [`demo/scenarios.yaml`](demo/scenarios.yaml).

---

## How it works

```mermaid
flowchart LR
  A[Prometheus · Loki · Docker<br/>Postgres · Redis · RabbitMQ] --> B[1 · Detect]
  B --> K{Known fix?<br/>skills}
  K -->|match| P
  K -->|no / full analysis| D
  B -->|NATS JetStream| D[2 · Debate<br/>Optimist · Critic<br/>Fact-Checker · Orchestrator]
  D --> E[3 · Shadow sandbox<br/>8 stages on shadow-*]
  E --> P[4 · Policy gate<br/>confidence ≥ 85 · verified · no veto]
  P -->|auto| G[5 · Act<br/>6 allowlisted actions]
  P -->|otherwise| H[Human approval]
  H --> G --> V[6 · Verify recovery<br/>health before/after · MTTR]
  V --> L[7 · Learn<br/>ledger · knowledge · skills]
  D -. Safety Shell veto .-> H
```

| Component | What it does |
| :--- | :--- |
| **Debate engine** | Four agents argue in rounds; the orchestrator scores agreement and evidence grounding; low confidence triggers another round. Turns stream live over NATS → SSE. |
| **Shadow sandbox** | Reproduces the fault on `shadow-*` copies and tests the fix there first: attestation, before/after observations, execution, verification, rollback, cleanup. Never fakes a pass. |
| **Safety Shell** | Four layers of pattern and scope checks; destructive commands are vetoed before execution. |
| **Policy gate** | [`config/policy.yaml`](config/policy.yaml): auto-acts only with confidence ≥ 85, a verified shadow run and no veto. |
| **Executor** | Only 6 allowlisted actions, with automatic rollback if recovery fails. |
| **Knowledge engine** | Every run stored in three layers (summary, reasoning, raw evidence) in SQLite FTS5 + MiniLM embeddings, fused with RRF. |
| **Skills** | Approved fixes become reusable skills, with Beta-posterior confidence and automatic demotion after failures. |
| **Business impact** | Live burn rate, blast radius and counterfactual savings with P10–P90 ranges; savings are only counted for runs that actually recovered. |
| **Copilot** | Conversational, evidence-cited, with session memory; deterministic answers first, then Gemini, then local Ollama. |
| **Atelier UI** | React 19 + TypeScript control plane, 14 pages, WCAG-AA contrast enforced in CI. |

---

## The public showcase stays honest

The [live console](https://sk101-art.github.io/tcp/) is **the production UI**, fed by a tape recorded from a real session:

1. **Record:** `python scripts/record_showcase.py` drives the running stack through a real incident. Every API response and live-stream frame is captured with its timing.
2. **Replay:** the Pages build serves the tape. Values change over time exactly as they did live; the debate streams with its original timing.
3. **No invention:** Copilot answers only the questions asked live, and anything the tape never saw is reported as *not captured*.

---

## Run it yourself

```bash
git clone --recurse-submodules https://github.com/sk101-art/tcp && cd tcp
pip install -r requirements.txt
python -m pytest tests/ -m "not runtime" -q       # 129 passed (no Docker needed)
python analysis/score_recordings.py               # rebuild the scorecard from raw recordings
pnpm -C ui install && pnpm -C ui exec vitest run  # 63 UI tests
```

Full live stack (Docker, NATS, Ollama with `qwen2.5:3b`): run `START_DEMO.bat` and open `http://localhost:3001`. See [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md).

## Repository map

| Path | What |
| :--- | :--- |
| `server/` | Control engine, remediation and policy, knowledge engine, copilot, business impact |
| `laptop1/` (submodule [`p1`](https://github.com/sk101-art/p1)) | Microservices, observability stack, chaos orchestrator |
| `ui/` | Atelier control-plane UI (React 19 + TypeScript) and showcase recorder/player |
| `demo/recordings/` | Real recorded runs; `golden/` = the three in the replay page |
| `analysis/`, `results/` | Scorecard script, scorecard and GPU benchmark |
| `site/` | Recorded-runs replay page (served at `/runs/`) |
| `tests/` | Python and integration tests (CI) |

## Built with

Python (asyncio, aiohttp) · multi-agent LLM orchestration (Ollama, Gemini) · NATS JetStream + SSE · Docker · Prometheus · Loki · SQLite FTS5 + sentence-transformers · Monte Carlo simulation · React 19 · TypeScript · Tailwind · React Flow + ELK · Playwright · GitHub Actions

---

<div align="center">
<sub>Team project, Smart Horizon Hackathon · maintained by <a href="https://github.com/sk101-art">Sujay K</a></sub>
</div>
