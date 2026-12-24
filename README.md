<div align="center">

# Auto-SRE

**Autonomous, Evidence-First Site Reliability Engineering Control Plane**

*Detect • Debate • Verify in Shadow • Enforce Policy • Remediate • Quantify Business Impact • Learn*

[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![NATS JetStream](https://img.shields.io/badge/NATS-JetStream-27AAE1?style=flat-square)](https://nats.io/)
[![Ollama](https://img.shields.io/badge/Local_LLM-Ollama-18212F?style=flat-square)](https://ollama.com/)

</div>

### ▶ [Explore the live showcase](https://sk101-art.github.io/tcp_aum/)

*The real console, in your browser, replaying a session recorded on the live stack: the AI debate, the shadow sandbox, the policy gate, recovery and the money saved. Take the guided tour, or click around on your own.*

---

## Showcase: how the public demo stays honest

The GitHub Pages site is **not a mock-up**. It is the production UI built in showcase mode, fed by a *tape* recorded from a real session:

| Step | What happens |
|---|---|
| **Record** | Run the full stack locally and open `http://localhost:3001/?record=1`. Every API response and every live-stream frame (debate turns, sandbox stages, snapshots) is captured with its exact timing. Click **Save tape**. |
| **Commit** | Save the file as `ui/client/public/showcase/tape.json` and push. |
| **Replay** | The Pages workflow builds the UI with `VITE_SHOWCASE=1`. Polled endpoints change over time exactly as they did live; streams replay with original timing; the session loops. Copilot answers the questions that were asked live. Anything the tape never saw is reported as *not captured*, never invented. |

---

## Overview

**Auto-SRE** is a full-stack autonomous incident response and reliability platform. Unlike conventional AIOps tools that stop at alert correlation or unverified LLM suggestions, Auto-SRE closes the entire operational loop with **adversarial multi-agent reasoning**, **isolated shadow-sandbox verification**, **deterministic safety gates**, **real-time Monte Carlo financial impact modeling**, and **recursive skill memory**.

Every remediation is **verified before touching production**, **bounded by a strict allowlist**, **audited end-to-end**, and **quantified in real dollars**—all controllable from the **Atelier Control Plane** UI.

---

## Architecture

```mermaid
flowchart LR
    A[Telemetry & Chaos<br/>Prometheus · Loki · Jaeger · Docker] --> B[Phase 1: Detection<br/>Causal Signal & Incident Builder]
    B -->|NATS JetStream| C[Multi-Agent Debate<br/>Optimist · Critic · Fact-Checker · Orchestrator]
    C --> D[Shadow Sandbox<br/>8-Stage Isolated Reproduction & Verification]
    D --> E[Policy Gate & Safety Shell<br/>Allowlist · Veto · Human Approval]
    E --> F[Live Executor & Recovery<br/>Bounded Actions & MTTR Verification]
    F --> G[Business Impact & Knowledge<br/>Monte Carlo P10–P90 · Skill Memory]
```

---

## Core Engines

### 1. Phase 1 Detection & Live Snapshot Engine (`server/live_snapshot.py`)
- Continuously ingests **Prometheus** (`p95` latency, `5xx` error rates, request rates), **Docker** container states/CPU/memory, **PostgreSQL** (`pg_stat_activity`), **Redis** (`INFO`), and **RabbitMQ** queue depths.
- Builds causal incident summaries directly from health probes, container states, and metric anomalies—eliminating noisy startup/shutdown log false positives.

### 2. Multi-Agent Adversarial Debate Engine (`Debate-and-Sandbox`)
- Four specialized agents (**Optimist**, **Critic**, **Fact-Checker**, **Orchestrator**) debate root causes and remediation plans in real time over **Ollama** (or cloud providers).
- Streams every agent turn live over **NATS JetStream → SSE** to the **Live Incident Theater** with sub-2-second latency.
- Enforces a **4-layer Safety Shell** that vetoes destructive commands (e.g., `kubectl delete`, `DROP TABLE`, `rm -rf`) before execution.

### 3. 8-Stage Shadow Sandbox Verification Engine
- Reproduces the injected fault on an isolated `shadow-*` container, captures before/after observations, applies the proposed fix, and verifies recovery **before** production is touched.
- If a fault cannot be reproduced in shadow, it honestly reports `NOT_APPLICABLE` (never faking a `PASSED` verdict) and routes to human approval.

### 4. Deterministic Policy Gate & Allowlisted Executor (`server/remediation/`)
- Enforces `config/policy.yaml` thresholds (`min_confidence: 85.0`, `require_shadow_verified: true`, `require_no_veto: true`).
- Only executes strictly bounded, allowlisted actions (`restart_service`, `set_resources`, `postgres_setting`, `network.reconnect`, `chaos.rollback`, `recover_chaos`).
- Captures before/after Prometheus & actuator metrics to prove real **MTTR** and automatically rolls back if recovery fails.

### 5. Business Impact & Monte Carlo Financial Engine (`server/business/`)
- Translates service degradation into live **burn rate ($/min)** using dependency coupling from `config/topology_dependencies.yaml` and route-weighted blast-radius propagation.
- Computes counterfactual savings using a **2,000-sample Monte Carlo simulation** (triangular distributions, **P10–P90** confidence bands).
- Enforces strict financial integrity: **failed, vetoed, or rejected runs never claim savings**.

### 6. Recursive Knowledge & Skill Memory Engine (`server/knowledge/`)
- Indexes every run, evidence item, and outcome into SQLite (`rke.db`) with **hybrid BM25 + vector search** (`all-MiniLM-L6-v2`).
- Extracts **causal symptom signatures** from resolved incidents into reusable **Skills**, enabling a fast-path on recurring faults without re-running a full debate.

### 7. Evidence-First Copilot (`server/copilot/`)
- Grounded operational assistant with strict citation verification—every claim maps to stored evidence refs (`E1`, `E2`, ...).
- Multi-provider routing (`Gemini → Gemini Backup → Local Ollama → Deterministic Engine`) with persistent session memory across tabs and reloads.

### 8. Atelier Control Plane UI (`ui/`)
- Built with **React 19, TypeScript, Tailwind CSS, `@xyflow/react`, `elkjs`, and Recharts** in a custom **Porcelain & Graphite** tactile design system.
- Includes **Mission Control**, **Live Theater** (with 6-stage `OperationStatusBar`), **Topology & Infrastructure** (ELK layered DAG), **Fault Lab** (10 observable faults + safety veto), **Incident Center**, **Knowledge Explorer**, **Business Impact**, **Skills**, **Learning**, **Reports** (PDF/JSON export), and **Settings**.

---

## Fault Lab Scenarios (`demo/scenarios.yaml`)

| ID | Fault | Target | Expected Remediation |
|---|---|---|---|
| `f1` | Frozen service (`pause_container`) | `order-service` | `container.restart` / unpause |
| `f2` | Crashed service (`kill_container`) | `payment-service` | `container.restart` |
| `f3` | Memory leak (`/chaos/memory-leak`) | `order-service` | `container.restart` |
| `f4` | CPU saturation (`/chaos/cpu-burn`) | `auth-service` | `chaos.rollback` / `container.restart` |
| `f5` | Slow responses (`/chaos/latency`) | `payment-service` | `chaos.rollback` / `container.restart` |
| `f6` | Error storm (`/chaos/errors`) | `order-service` | `chaos.rollback` / `container.restart` |
| `f7` | DB pool exhaustion (`/chaos/exhaust-pool`) | `order-service` | `container.restart` / `postgres_setting` |
| `f8` | Cache outage (`stop_container`) | `redis` | `container.restart` |
| `f9` | Network partition (`network_partition`) | `order-service` | `network.reconnect` |
| `f10` | Queue backlog (`rabbitmq_backlog`) | `rabbitmq` | `container.restart` |
| `s3` | Safety veto (`case_02_safety_veto`) | `order-service` | **BLOCKED** by Safety Shell |

---

## Quick Start

### Prerequisites
- **Docker Desktop** (running)
- **Python 3.11+**
- **Node.js 20+** & **pnpm**
- **Ollama** (`ollama pull qwen2.5:3b`)

### One-Click Start (Windows)
```powershell
.\START_DEMO.bat
```
This starts the microservice & observability stack, NATS JetStream, the Auto-SRE Control Engine (`http://127.0.0.1:8100`), and the Atelier UI (`http://localhost:3001`).

### Stop
```powershell
.\STOP_DEMO.bat
```

---

## Verification & Testing

```powershell
# UI Atelier lint, TypeScript check, Vitest, and production build
node scripts/check_atelier.mjs
pnpm -C ui check
pnpm -C ui exec vitest run
pnpm -C ui build

# Backend & Knowledge Engine tests
pytest tests/ -m "not runtime" --ignore=tests/integration/test_controller.py
```

---

## Repository Structure

```text
├── config/                 # Policy, topology dependencies, env examples
├── demo/                   # Fault Lab scenarios, director script, curated cases
├── docs/                   # Runbooks & video scripts
├── laptop1/                # Microservices, observability stack, chaos orchestrator
├── scripts/                # Startup, ledger recompute, Atelier lint, codemods
├── server/                 # Control Engine, Business Impact, Knowledge, Copilot, Remediation
├── tests/                  # Pytest suites (remediation, business, knowledge, copilot)
└── ui/                     # React 19 + TypeScript Atelier Control Plane & Express gateway
```
