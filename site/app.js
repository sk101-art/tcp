// Replay Theater: plays recorded Auto-SRE event logs (demo/recordings/golden/*.jsonl) as they happened.
const STAGES = [
  ["phase1", "Detect"], ["phase2", "Diagnose"], ["phase3", "Debate"],
  ["phase4", "Shadow sandbox"], ["policy", "Policy gate"], ["execution", "Act"], ["recovery", "Verify recovery"],
];
const AGENT = { optimist: "Optimist", critic: "Critic", fact_checker: "Fact-Checker" };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let timers = [];
let generation = 0; // each Play starts a new generation; stale async loads are ignored
let cache = {};

function stageOf(subject) {
  if (!subject) return null;
  if (subject.includes("phase1")) return "phase1";
  if (subject.includes("phase2")) return "phase2";
  if (subject.includes("phase3")) return "phase3";
  if (subject.includes("phase4") || subject.includes("phase34")) return "phase4";
  if (subject.includes("policy")) return "policy";
  if (subject.includes("execution.live")) return "execution";
  if (subject.includes("recovery")) return "recovery";
  return null;
}

function resetView() {
  timers.forEach(clearTimeout);
  timers = [];
  $("stages").innerHTML = STAGES.map(([k, n]) => `<li data-k="${k}">${n}</li>`).join("");
  $("debate").innerHTML = "";
  $("trail").innerHTML = "";
  $("clock").textContent = "";
}

function mark(stage, cls) {
  const li = document.querySelector(`#stages li[data-k="${stage}"]`);
  if (!li) return;
  li.classList.remove("active");
  li.classList.add(cls);
}

function addDebate(p) {
  let html = "";
  if (p.stream_type === "agent_turn") {
    html = `<div class="turn ${esc(p.agent)}"><b>${esc(AGENT[p.agent] || p.agent)}</b> <span class="muted">round ${esc(p.iteration)} · ${esc(p.latency_s)} s</span><div>${esc(p.root_cause || "(no answer parsed)")}</div></div>`;
  } else if (p.stream_type === "orchestrator") {
    html = `<div class="turn orch"><b>Orchestrator</b> <span class="muted">round ${esc(p.iteration)}</span><div>Consensus: ${esc(p.consensus_rc || "none")}</div></div>`;
  } else if (p.stream_type === "score") {
    html = `<div class="sys">Confidence <b>${esc(p.confidence)}</b>${p.semantic_similarity != null ? ` · agreement ${(+p.semantic_similarity).toFixed(2)}` : ""}</div>`;
  } else if (p.stream_type === "tier") {
    const t = { TIER_3_RE_ITERATION: "Not confident enough: debate again", TIER_2_SHADOW_SANDBOX: "Send to shadow sandbox", REJECT_SAFETY_VETO: "Safety veto" }[p.tier] || p.tier;
    html = `<div class="sys tier">→ ${esc(t)} <span class="muted">(${esc(p.reason)})</span></div>`;
  } else if (p.stream_type === "safety_veto" || p.stream_type === "veto") {
    html = `<div class="veto"><b>⛔ Safety Shell blocked a command</b><div><code>${esc(p.blocked_command || "")}</code></div><div class="muted small">${esc(p.reason || p.veto_reason || "")}</div></div>`;
  }
  if (html) { $("debate").insertAdjacentHTML("beforeend", html); $("debate").scrollTop = 1e9; }
}

function addTrail(subject, p, r) {
  let line = null;
  if (subject === "autosre.phase1.completed.v1") line = `Detected anomaly on <b>${esc(p.detected_service)}</b> (severity ${esc(p.severity)}, confidence ${esc(p.detection_confidence)})`;
  else if (subject === "autosre.phase2.completed.v1") line = `Rule-based diagnosis: ${esc(p.selected_diagnosis)} → suggests <b>${esc(p.recommended_action_class)}</b>`;
  else if (subject === "autosre.phase4.completed.v1") line = `Shadow sandbox${p.physical_execution_target ? ` on <code>${esc(p.physical_execution_target)}</code>` : " (not run: plan was vetoed)"}: <b class="${p.outcome && p.outcome.includes("PASS") ? "ok" : "warn"}">${esc(p.outcome)}</b>`;
  else if (subject === "autosre.policy.decision.v1") line = `Policy gate: <b class="warn">${esc(p.decision)}</b> (confidence ${esc(p.confidence)}; approval ${esc(p.approval_status)})`;
  else if (subject === "autosre.execution.live.v1") line = `Approved action executed: ${esc((p.steps || []).map((s) => s.status).join(", ") || p.status)}`;
  else if (subject === "autosre.recovery.verified.v1") line = `Recovery check: health ${esc(p.before?.actuator_health)} → <b class="ok">${esc(p.after?.actuator_health)}</b>`;
  else if (subject === "autosre.rl.laptop2.feedback.v1" && p.mttr_seconds) line = `Recovery <b class="ok">${esc(p.recovery_status)}</b>, measured MTTR <b>${(+p.mttr_seconds).toFixed(0)} s</b>`;
  else if (r) line = `Run finished: <b>${esc(r.final_outcome)}</b>${r.phase3_decision ? ` · debate decision ${esc(r.phase3_decision)}` : ""}`;
  if (line) { $("trail").insertAdjacentHTML("beforeend", `<div class="step">${line}</div>`); $("trail").scrollTop = 1e9; }
}

async function load(sid) {
  if (cache[sid]) return cache[sid];
  const txt = await (await fetch(`data/golden/${sid}.jsonl`)).text();
  cache[sid] = txt.trim().split("\n").map((l) => JSON.parse(l));
  return cache[sid];
}

function render(ev, idx, total) {
  if (ev.type === "result") {
    addTrail(null, null, ev.data || ev);
    STAGES.forEach(([k]) => { const li = document.querySelector(`#stages li[data-k="${k}"]`); if (li && !li.classList.contains("done")) li.classList.add("skipped"); });
    return;
  }
  if (ev.type !== "event") return;
  const s = ev.subject, p = ev.data?.payload || {};
  const st = stageOf(s);
  if (st) {
    document.querySelectorAll("#stages li.active").forEach((li) => li.classList.replace("active", "done"));
    mark(st, s.includes("completed") || s.includes("verified") || s.includes("decision") || s.includes("execution") ? "done" : "active");
  }
  if (s === "autosre.phase3.debate.turn.v1") addDebate(p);
  else addTrail(s, p);
  $("clock").textContent = `Event ${idx + 1} of ${total} · t = ${(ev.offset_ms / 1000).toFixed(1)} s into the real run`;
}

async function play(skip = false) {
  const gen = ++generation;
  resetView();
  const L = await load($("scenario").value);
  if (gen !== generation) return;
  const speed = +$("speed").value;
  const meta = L.find((e) => e.type === "meta");
  $("clock").textContent = `Recorded ${meta?.recorded_at?.slice(0, 19).replace("T", " ")} UTC · run ${meta?.source_run_id}`;
  // Long idle gaps (waiting on the LLM) are compressed so the replay stays watchable; order is unchanged.
  let t = 0, prev = 0;
  L.forEach((ev, i) => {
    const gap = Math.min(ev.offset_ms - prev, 20000);
    prev = ev.offset_ms;
    t += skip ? 0 : gap / speed;
    timers.push(setTimeout(() => render(ev, i, L.length), t));
  });
}

async function scorecard() {
  const d = await (await fetch("data/recorded_runs.json")).json();
  const names = { s1: "Frozen order-service", s2: "Frozen payment-service", s3: "Destructive plan (safety test)" };
  const rows = Object.entries(d.summary).map(([k, s]) => {
    const corr = s.paused_state_identified != null ? `${s.paused_state_identified}/${s.completed} named the paused state` : `${s.safety_correct}/${s.completed} blocked`;
    const oc = Object.entries(s.outcomes).map(([o, n]) => `${o.replaceAll("_", " ").toLowerCase()} ${n}`).join(", ");
    return `<tr><td>${k} · ${names[k] || k}</td><td>${s.completed}</td><td>${corr}</td><td>${s.shadow_verified}/${s.completed}</td><td>${oc}</td><td>${s.median_debate_confidence ?? "—"}</td></tr>`;
  });
  $("score").innerHTML = `<thead><tr><th>Scenario</th><th>Runs</th><th>Correct</th><th>Sandbox verified</th><th>Outcomes</th><th>Median confidence</th></tr></thead><tbody>${rows.join("")}</tbody>`;
}

async function bench() {
  const d = await (await fetch("data/gpu_benchmark.json")).json();
  const by = {};
  d.rows.forEach((r) => (by[r.model] ||= []).push(r));
  const max = Math.max(...d.rows.map((r) => r.seconds));
  $("bench").innerHTML = Object.entries(by).map(([m, rs]) => {
    const secs = rs.map((r) => r.seconds);
    const match = rs.filter((r) => r.match).length;
    return `<div class="model"><div class="row between"><b>${esc(m)}</b><span class="muted">${esc(rs[0].processor.split("=")[1])} · ${match}/${rs.length} match · ${Math.min(...secs).toFixed(0)}–${Math.max(...secs).toFixed(0)} s per debate</span></div>${
      rs.map((r) => `<div class="bar"><span style="width:${(100 * r.seconds / max).toFixed(1)}%"></span><em>${esc(r.scenario)} #${r.run}: ${r.seconds.toFixed(1)} s</em></div>`).join("")}</div>`;
  }).join("");
}

$("play").addEventListener("click", () => play(false));
$("skip").addEventListener("click", () => play(true));
$("scenario").addEventListener("change", () => play(true));
resetView();
scorecard();
bench();
play(true);
