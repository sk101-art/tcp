# Original hackYQ ZIP Preview Test Notes

## Initial load
The original ZIP-based preview loaded successfully at the managed preview URL. The page title is `SRE Copilot & Cloud Observatory`. The visible home surface includes the production-cluster status header, incident count, date range control, chat/topology/impact/simulator tabs, SRE Copilot sidebar, quick actions, incident history, chat transcript, AI phases control, attachment button, voice button, and message composer.

## Cluster-health quick action
Clicked `Check cluster health`. The app appended the request to the conversation, showed the typing/analyzing state, and then rendered an AI response stating that cluster nodes were operating within normal SLO thresholds with P99 latency of 42ms. A second `View AI Phases (2)` control appeared. No runtime error was visible.

## Topology navigation and sync
Clicked the `Topology` tab. The view rendered four summary metric cards, the live service mesh with API Gateway, Catalog Service, Cart Service, and ara-redis Cache nodes, a container fleet table with four pods, and incident intelligence filters/events. Clicking `Sync Topology` displayed the toast `Topology telemetry refreshed successfully`. No runtime error was visible.

## Incident diagnosis
Clicked the `High Error Rate & Latency Spike on Auth Service` incident. The app opened an AI Problem Diagnosis modal with root-cause analysis, a verified solution/playbook, and an `Execute Auto-Remediation` action. The diagnosis content rendered correctly. The auto-remediation action was not clicked because it could trigger an operationally consequential action; only the read-only diagnosis flow was tested. The modal closed successfully.

## Container telemetry
Clicked the failed `container-C` row. The app opened a deep telemetry dialog showing status `Failed`, CPU consumption 76%, memory allocation 91%, restart count 0, and a `Restart Pod Container` action. The dialog closed successfully. The restart action was not activated because it could change workload state.

## Business impact view
Clicked the `Impact` tab. The E-Commerce Revenue Loss Model rendered its KPI cards, incident signal details, recovery timeline, numeric model inputs, range controls, and economic impact snapshot. Entered `100` in `Average Transaction Value (AOV)`; the input accepted the change and retained the value. The visible headline snapshot remained unchanged, which may be intentional if the snapshot is driven by the affected-container telemetry record rather than that field.

## Simulator view and fault injection
Clicked the `Simulator` tab. The view rendered GPU health telemetry, recommendation content, service-wise Docker GPU consumption, fault injection controls, and the baseline/load-spike simulator. Clicked `Inject Fault Chaos` with the default API Gateway and Latency Spike selection. The app displayed `Injected Latency Spike into Gateway! Latency surged to 297ms.`, changed the telemetry trace to `Current: 297ms`, and marked the state `Fault Active`.

## Baseline load spike
Clicked `Trigger Spike`. The app displayed `Triggered load spike (Baseline: 690, Chaos Frequency: 11)!`, changed the button to `Spike Active...`, updated `Active Spike Errors` to 14 errors/min, and kept the autoscaler state visible as `READY (HPA v2)`. The telemetry chart updated to the spike timeline.

## Simulator reset
Clicked `Reset` after the fault and load-spike tests. The app displayed `Fault injection reset to healthy baseline.`, returned the latency trace to `Current: 12ms` with `Stable`, and reset the fault-injection state. The load-spike error count remained visible at 14 errors/min in the separate baseline simulator section.

## Chat composer
Returned to `AI Copilot Chat`, entered a read-only Redis health question, and clicked `Send`. The app appended the user message, displayed `AI COPILOT IS TYPING & ANALYZING TELEMETRY...`, and began generating the response. The composer cleared after submission.

## Completed chat response
The Redis telemetry question finished processing. The app appended the AI response, again reporting normal SLO thresholds and P99 latency of 42ms, and rendered a new `View AI Phases (2)` control. The full read-only chat exchange completed successfully.

## Live preview simulator retest
Reopened the current live preview successfully. The `Simulator` tab loaded with the container replica control, service target selector, fault-type selector, `Inject Fault Chaos`, `Reset`, and `Trigger Spike` controls. The fault simulator began at `Current: 12ms` and `Stable`.

## Live fault-injection retest
Opened the live preview, entered `Simulator`, and injected the default API Gateway `Latency Spike (+300ms)` fault. The app displayed `Injected Latency Spike into Gateway! Latency surged to 297ms.`, changed the trace to `Current: 297ms`, and marked the state `Fault Active`. Clicked `Reset` afterward; the app displayed `Fault injection reset to healthy baseline.`, returned the trace to `Current: 12ms`, and marked it `Stable`.
