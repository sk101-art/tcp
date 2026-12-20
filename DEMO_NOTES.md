# Auto-SRE Demo Notes & Plan Deviations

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
