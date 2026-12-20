# tcp_aum — Auto-SRE parent orchestrator

This private parent repository pins independently owned laptop repositories and
provides the stable integration surface for the complete Auto-SRE platform.

## Current topology

| Path | Source | State |
|---|---|---|
| `laptop1` | `sk101-art/p1` | Phase 1 + frozen Phase 2 + Phase 3 handoff |
| `laptop2` | future `sk101-art/p2` | placeholder for Phase 3 + Phase 4 |
| `ui` | future UI repository | placeholder |
| `shared/contracts` | parent-owned | UI status contracts |

The `laptop1` git submodule is pinned to the validated integration commit. Code
changes remain in the laptop repository; this parent records the exact version
used by the assembled system.

## Clone

```powershell
git clone --recurse-submodules https://github.com/sk101-art/tcp_aum.git
Set-Location tcp_aum
```

For an existing clone:

```powershell
git pull --ff-only origin main
git submodule sync --recursive
git submodule update --init --recursive
```

## One-click Windows operation

Double-click or run:

```powershell
.\START_AUTO_SRE.bat
```

The launcher performs a safe, non-destructive startup and one complete Laptop 1
run. It does not delete Docker volumes. To start services without immediately
creating a Phase 1 dataset:

```powershell
.\scripts\start-auto-sre.ps1 -SkipPhase1Run
```

Stop only the tracked Auto-SRE processes while preserving data:

```powershell
.\STOP_AUTO_SRE.bat
```

Live UI projections are available under `runtime/status_bar/`. See
[`docs/status-boundary.md`](docs/status-boundary.md) for contracts, state
meanings, BI/RL placeholders, and the future NATS synchronization boundary.

## Submodule maintenance

Laptop code is developed and validated in its own repository. After merging a
laptop release, update only the parent pointer:

```powershell
.\scripts\bump-submodule.ps1 -Submodule laptop1 -Branch integration/laptop1-phase1-phase2 -Message "chore: bump laptop1"
```

Never place runtime artifacts or secrets in this repository. `runtime/` and
`.env` files remain local.

## Configuration & Portability

Copy [`config/demo.env.example`](config/demo.env.example) to `config/demo.env` (gitignored) and customize for your environment:

| Variable | Default | Purpose |
|---|---|---|
| `AUTOSRE_NATS_URL` | `nats://127.0.0.1:4222` | NATS JetStream broker URL (`nats://<broker-ip>:4222` in two-laptop mode) |
| `UI_PORT` / `PORT` | `3001` | Express UI Gateway port (Grafana stays on `3000`) |
| `BUSINESS_ENGINE_URL` | `http://127.0.0.1:8095` | Business Impact Engine URL (uses `8095` to avoid `api-gateway` on `8080`) |
| `BUSINESS_ENGINE_ENABLED` | `true` | Enable/disable Business Impact Engine calls |
| `PROMETHEUS_URL` | `http://127.0.0.1:9090` | Prometheus endpoint for recovery verification |
| `DEMO_MODE` | `live` | `live` or `replay` |
