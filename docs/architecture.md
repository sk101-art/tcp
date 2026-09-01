# tcp_aum Architecture

## Overview

`tcp_aum` is the parent shell repository for the Auto-SRE platform. It does
not hold implementation code directly (except shared scaffolding). Instead it
assembles independently-released components as git submodules:

```
sk101-art/tcp_aum
│
├── laptop1/ ──────────────────────────► sk101-art/p1
├── laptop2/  [future] ────────────────► sk101-art/p2
├── ui/       [future] ────────────────► sk101-art/ui
├── shared/   [optional shared contracts/config]
└── docs/
```

## Why submodules

- **Ownership**: each laptop team owns its repository, history, and release
  cadence.
- **Versioning**: the parent pins each submodule to an exact commit, so a
  checked-out parent is reproducible.
- **Isolation**: a breaking change in one laptop does not block the others;
  integration is a deliberate, reviewable pointer bump.
- **Scalability**: adding a laptop is a one-line `.gitmodules` entry plus a
  pointer commit.

## Component boundaries

| Component  | Repository          | Responsibility                                     |
| ---------- | ------------------- | -------------------------------------------------- |
| `laptop1`  | `sk101-art/p1`      | Phase 1 telemetry processing + frozen Phase 2 + local orchestration (integration/laptop1) |
| `laptop2`  | `sk101-art/p2`      | (planned)                                          |
| `ui`       | `sk101-art/ui`      | (planned) frontend                                |
| `shared`   | in-repo (optional)  | Cross-laptop contracts/config only if truly shared |

## Laptop 1 internals (pinned at `laptop1-integration-v1`)

The `laptop1` submodule points to commit
`2232f51e1f278223f0ab0da9ed370e1072bec5fb` (tag `laptop1-integration-v1`),
which contains:

- **Phase 1** — telemetry simulation, log parsing, masking, noise filtering,
  priority scoring, dataset packaging (`phase1_processor.py`,
  `package_ml_dataset.py`, etc.).
- **Frozen Phase 2** — `phase2/` package plus contracts under `contracts/`,
  imported byte-identical from the frozen release
  (`phase2-v1.0.0-rc1`, commit `ad9c5296`).
- **Laptop 1 orchestration** — `integration/laptop1/` bridge:
  - `controller.py` — drives one integration run (PENDING → SUCCEEDED/FAILED)
  - `state_store.py` — SQLite run/result persistence
  - `phase2_runtime.py` — executes the frozen Phase 2 pipeline
  - `health.py`, `recovery.py`, `phase1_notifier.py`, `contract_registry.py`
  - `main.py` — local service entrypoint (127.0.0.1:8102)
- **Tests** — Phase 1 + Phase 2 + integration test suites.

## Git remotes

| Remote        | URL                                        |
| ------------- | ------------------------------------------ |
| `origin`      | `https://github.com/sk101-art/tcp_aum.git` |
| (submodule)   | `https://github.com/sk101-art/p1.git`      |

## Workflow

1. **Code** → inside the laptop repo (e.g. `laptop1/`).
2. **Test** → inside the laptop repo.
3. **Release** → tag/push in the laptop repo.
4. **Integrate** → bump the submodule pointer in `tcp_aum` (separate commit),
   push `main`.

See [README.md](../README.md) for the concrete submodule workflow.
