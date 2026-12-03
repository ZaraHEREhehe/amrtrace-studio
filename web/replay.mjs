import { requestJson } from "./api.mjs";
import { routeHash } from "./ids.mjs";
import { clearResume, readResume, resumeStep, writeResume } from "./replay_resume.mjs";
import { ActivityLog, activityFromSession, ago, clock, countAt, elapsed, phaseProgress, phaseRows, RUN_PHASES, stamp, stepNote, took } from "./replay_activity.mjs";

const STEPS = [
  ["inputs", "Inputs"], ["detect", "Detect"], ["select", "Select"],
  ["verify", "Run & verify"], ["trace", "Trace"], ["report", "Report"],
];
const STEP_INDEX = new Map(STEPS.map(([key], index) => [key, index]));
let currentSession = null;
let currentStep = "inputs";
let refreshTimer = null;
let config = null;
let impactOffset = 0;
// one activity log per session; lines logged before the session id exists wait in `pending`
const logs = new Map();
let pending = new ActivityLog();
let runningTimer = null;
let lastPhase = "";
let lastUpdateAt = Date.now();
// when each run phase was first seen, so finished phases can show how long they took
let phaseSeen = {};
// the value each metric last showed, so a changed number counts up instead of jumping
const shownMetrics = new Map();
let shownSession = "";
// the stage an operation finished on while the user was looking at another page
let advanceTo = null;
// true while the "prepare fresh replay" button waits for a second click
let confirmingNew = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function replayPath(sessionId, step) {
  return routeHash("replay", sessionId ? `${sessionId}/${step}` : null);
}

function setRoute(sessionId, step) {
  const hash = replayPath(sessionId, step);
  if (location.hash !== hash) location.hash = hash;
}

// true while the replay page is the one on screen
function replayActive() {
  const page = document.querySelector('[data-view="replay"]');
  return Boolean(page) && !page.hidden;
}

// keep the session and stage so the page can come back to them later
function remember() {
  if (currentSession?.session_id) writeResume({ sessionId: currentSession.session_id, step: currentStep, advanceTo });
}

// move to the page an operation produced, or hold it for later when the user is on another page
function goTo(sessionId, step) {
  if (replayActive()) {
    advanceTo = null;
    setRoute(sessionId, step);
  } else {
    advanceTo = step;
  }
  remember();
}

function formatCount(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString() : "—";
}

function activityLog() {
  const id = currentSession?.session_id;
  if (!id) return pending;
  if (!logs.has(id)) logs.set(id, pending.size ? pending : activityFromSession(currentSession));
  return logs.get(id);
}

// record something the system really did, then refresh the feed
function record(text, kind = "info") {
  if (activityLog().add(text, kind)) renderActivity(true);
}

function renderActivity(animate = false) {
  const host = document.getElementById("replay-activity");
  if (!host) return;
  const running = currentSession?.latest_operation?.status === "RUNNING";
  const log = activityLog();
  host.classList.toggle("is-live", running);
  host.replaceChildren();
  const head = el("div", "replay-console-head");
  head.append(el("span", `replay-live-badge${running ? " on" : ""}`, running ? "LIVE" : "IDLE"),
    el("span", "replay-console-title", "System activity"),
    el("span", "replay-console-heartbeat", ""));
  host.append(head);
  const list = el("ul", "replay-activity-list");
  if (!log.size) list.append(el("li", "replay-activity-empty", "Waiting. Each step is recorded here as the system performs it."));
  log.lines.forEach((line, index) => {
    const fresh = animate && index === log.lines.length - 1;
    const item = el("li", `replay-activity-line kind-${line.kind}${fresh ? " fresh" : ""}`);
    item.append(el("span", "replay-activity-time", clock(line.at)),
      el("span", "replay-activity-mark", line.kind === "done" ? "✓" : line.kind === "warn" ? "!" : "›"),
      el("span", "", line.text));
    list.append(item);
  });
  if (running) list.append(el("li", "replay-activity-cursor", "▌"));
  host.append(list);
  list.scrollTop = list.scrollHeight;
  tickHeartbeat();
}

// results arrive together but are shown one after another, so the audience can follow them
function recordSeries(items, gap = 600) {
  items.forEach(([text, kind], index) => {
    if (index === 0) record(text, kind);
    else setTimeout(() => record(text, kind), index * gap);
  });
}

function tickHeartbeat() {
  const beat = document.querySelector(".replay-console-heartbeat");
  if (!beat) return;
  const running = currentSession?.latest_operation?.status === "RUNNING";
  beat.textContent = running ? `last update ${ago(lastUpdateAt)} · checking every 1.2 s` : "";
}

// keep the running timer ticking while an operation is in progress
function syncRunningTimer(state) {
  clearInterval(runningTimer);
  runningTimer = null;
  const op = state?.latest_operation;
  if (op?.status !== "RUNNING" || !op.started_at) return;
  const tick = () => {
    const node = document.querySelector(".replay-running-time");
    if (node) node.textContent = elapsed(op.started_at);
    for (const live of document.querySelectorAll(".replay-check-time.live[data-since]")) {
      live.textContent = `${Math.max(0, Math.round((Date.now() - Number(live.dataset.since)) / 1000))} s`;
    }
    tickHeartbeat();
  };
  tick();
  runningTimer = setInterval(tick, 1000);
}

function runningNotice(latest) {
  const box = el("div", "status status-loading replay-running");
  const head = el("div", "replay-running-row");
  head.append(el("span", "replay-running-phase", "Run in progress"),
    el("span", "replay-running-time", elapsed(latest.started_at)));
  box.append(head, phaseChecklist(latest));
  return box;
}

// the run as a checklist: finished phases with their time, the active one counting, the rest waiting
function phaseChecklist(op) {
  const list = el("ul", "replay-checklist");
  for (const row of phaseRows(op, phaseSeen)) {
    const item = el("li", `replay-check ${row.state}`);
    const mark = row.state === "done" ? "✓" : row.state === "active" ? "◌" : "○";
    const time = el("span", `replay-check-time${row.state === "active" ? " live" : ""}`, row.seconds === null ? "" : `${row.seconds} s`);
    if (row.since) time.dataset.since = String(row.since);
    item.append(el("span", "replay-check-mark", mark), el("span", "replay-check-label", row.label), time);
    list.append(item);
  }
  return list;
}

function metric(label, value, note = "") {
  const box = el("div", "replay-metric");
  const strong = el("strong", "replay-metric-value", value);
  const target = Number(String(value).replace(/,/g, ""));
  if (currentSession?.session_id !== shownSession) { shownMetrics.clear(); shownSession = currentSession?.session_id ?? ""; }
  const from = shownMetrics.get(label) ?? 0;
  if (Number.isFinite(target) && String(value) !== "—" && from !== target && target > from && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
    const began = performance.now();
    strong.textContent = from.toLocaleString();
    const step = (now) => {
      const t = (now - began) / 1100;
      strong.textContent = countAt(from, target, t).toLocaleString();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  if (Number.isFinite(target)) shownMetrics.set(label, target);
  box.append(el("span", "replay-metric-label", label), strong);
  if (note) box.append(el("span", "replay-metric-note", note));
  return box;
}

function makeButton(label, action, { secondary = false, disabled = false } = {}) {
  const button = el("button", secondary ? "button" : "button button-primary", label);
  button.type = "button";
  button.disabled = disabled;
  if (action) button.addEventListener("click", action);
  return button;
}

function stageIndex(state, step) {
  if (state?.steps?.[step]?.status === "COMPLETE") return STEP_INDEX.get(step);
  return Math.min(Number(state?.furthest_step ?? 0), STEPS.length - 1);
}

function stageStatus(state, key) {
  const active = state?.latest_operation;
  const operationForStep = { detect: "detect", select: "apply", verify: "run" }[key];
  if (active && operationForStep && active.name === operationForStep && ["RUNNING", "FAILED", "INTERRUPTED"].includes(active.status)) {
    return active.status.charAt(0) + active.status.slice(1).toLowerCase();
  }
  return state?.steps?.[key]?.status ?? "Not started";
}

// starting over is its own control, with a second click, so a stray click never drops the session on screen
function newReplayControl(state) {
  const box = el("span", "replay-new");
  const running = state?.latest_operation?.status === "RUNNING";
  if (!confirmingNew) {
    const open = makeButton("Prepare fresh replay", () => { confirmingNew = true; render(); }, { secondary: true, disabled: running || config?.ready === false });
    open.title = running ? "Wait for the current run to finish" : "Start a new isolated session. The current one stays saved.";
    box.append(open);
    return box;
  }
  box.append(
    el("span", "replay-new-note", "Start a new session? This one stays saved."),
    makeButton("Yes, prepare it", () => void createSession()),
    makeButton("Cancel", () => { confirmingNew = false; render(); }, { secondary: true }),
  );
  return box;
}

function renderNavigation(state) {
  const nav = document.getElementById("replay-steps");
  nav.replaceChildren();
  const furthest = stageIndex(state, currentStep);
  for (const [index, [key, label]] of STEPS.entries()) {
    const complete = state?.steps?.[key]?.status === "COMPLETE";
    const reportReady = index === STEP_INDEX.get("report") && state?.steps?.verify?.status === "COMPLETE";
    const allowed = !state || complete || index <= furthest + 1 || reportReady;
    const busy = key === "verify" && state?.latest_operation?.status === "RUNNING";
    const failed = ["FAILED", "INTERRUPTED"].includes(stageStatus(state, key).toUpperCase());
    if (index > 0) {
      const done = STEPS.slice(0, index).every(([k]) => state?.steps?.[k]?.status === "COMPLETE") || complete;
      nav.append(el("span", `replay-link${done ? " done" : ""}${busy ? " running" : ""}`));
    }
    const button = el("button", `replay-step${key === currentStep ? " active" : ""}${busy ? " running" : ""}${complete ? " complete" : ""}${failed ? " failed" : ""}`);
    button.type = "button";
    button.disabled = !allowed;
    button.setAttribute("aria-current", key === currentStep ? "step" : "false");
    const node = failed ? "!" : complete ? "✓" : busy ? "◌" : String(index + 1);
    const note = busy ? `${elapsed(state.latest_operation.started_at)} · ${phaseProgress(state.latest_operation.phase).index + 1} of ${RUN_PHASES.length}` : stepNote(key, state) || stageStatus(state, key);
    button.append(el("span", "replay-node", node), el("span", "replay-step-name", label), el("span", "replay-step-status", note));
    button.addEventListener("click", () => setRoute(currentSession?.session_id ?? null, key));
    nav.append(button);
  }
}

function summaryCards(state) {
  const grid = el("div", "replay-metrics");
  const data = state?.summary ?? {};
  grid.append(
    metric("Cases in cohort", formatCount(data.case_count ?? config?.case_count)),
    metric("Cases selected", formatCount(data.selected_count), "measured from this session"),
    metric("Final states changed", formatCount(data.changed_count), "after evaluation"),
    metric("Verification", data.verification ?? "Not run", "state · uncertainty · dependencies"),
  );
  return grid;
}

function addEvidence(container, title, body) {
  const details = el("details", "replay-evidence");
  const summary = el("summary", "", title);
  details.append(summary, el("div", "replay-evidence-body", body));
  container.append(details);
}

function stageContent(step, state) {
  const panel = document.getElementById("replay-stage-content");
  panel.replaceChildren();
  const artifact = state?.steps?.[step]?.artifact ?? {};
  const latest = state?.latest_operation ?? null;
  const title = STEPS.find(([key]) => key === step)?.[1] ?? "Inputs";
  panel.append(el("h2", "replay-stage-title", title));

  const descriptions = {
    inputs: "Inspect the frozen evidence, the rules in the baseline and the incoming historical rule table.",
    detect: "Run the standards watcher on the archived source table (a pinned historical snapshot, checked against its SHA-256) and this session’s baseline.",
    select: "Approve the new draft and calculate which existing cases depend on the changed rules.",
    verify: "Re-evaluate selected cases, then compare the result with a full-cohort recomputation.",
    trace: "Open cases produced by this run and inspect their stored states and dependency records.",
    report: "Review the measured outcome and the record identities created during this replay.",
  };
  panel.append(el("p", "muted replay-stage-description", descriptions[step]));
  if (step === "inputs") {
    if (config?.ready === false) panel.append(el("div", "status status-error", config.readiness_message ?? "Replay baseline is not ready."));
    const cards = el("div", "replay-source-cards");
    for (const item of config?.inputs ?? []) {
      const card = el("section", "card replay-source-card");
      card.append(el("span", "replay-source-kind", item.kind), el("h3", "", item.version),
        el("p", "muted", item.description), el("span", `badge ${item.verified ? "badge-success" : "badge-warning"}`,
          item.verified ? "Hash verified" : "Not verified"));
      cards.append(card);
    }
    panel.append(cards, summaryCards(state));
    addEvidence(panel, "How the data is organized", "Frozen source evidence and interpretation tables feed the case evaluator. The database keeps versioned states and the dependencies that explain each result. This replay uses its own working database.");
    const preview = config?.evidence_preview ?? {};
    for (const [kind, record] of Object.entries({
      "Baseline case and state": preview.case,
      "AST evidence row": preview.ast,
      "Genotype evidence row": preview.genotype,
      "Interpretation rule row": preview.rule,
    })) {
      if (record) addEvidence(panel, kind, Object.entries(record)
        .map(([key, value]) => `${key.replaceAll("_", " ")}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
        .join("\n"));
    }
    if (preview.storage_counts) {
      addEvidence(panel, "Records stored in this prepared baseline", Object.entries(preview.storage_counts)
        .map(([key, value]) => `${key.replaceAll("_", " ")}: ${formatCount(value)}`)
        .join("\n"));
    }
    if (preview.baseline_stamp) {
      addEvidence(panel, "Baseline provenance stamp", Object.entries(preview.baseline_stamp)
        .map(([key, value]) => `${key.replaceAll("_", " ")}: ${value}`)
        .join("\n"));
    }
  } else if (step === "detect") {
    panel.append(summaryCards(state));
    if (artifact.draft) {
      const draft = artifact.draft;
      const box = el("section", "card replay-result-card");
      box.append(el("div", "section-heading", "Fresh detector result"),
        el("p", "", `${draft.status} · ${draft.old_version} → ${draft.new_version}`),
        el("p", "muted", `${formatCount(draft.rules_added)} rules introduced · ${formatCount(draft.rules_changed)} changed · ${formatCount(draft.rules_removed)} removed`));
      panel.append(box);
      if (draft.sample_rules?.length) {
        const list = el("ul", "replay-rule-list");
        for (const rule of draft.sample_rules) list.append(el("li", "", rule));
        panel.append(list);
      }
    }
    if (latest?.status === "RUNNING") panel.append(runningNotice(latest));
  } else if (step === "select") {
    panel.append(summaryCards(state));
    if (artifact.selection) {
      const result = artifact.selection;
      panel.append(el("section", "card replay-result-card", `Draft ${result.draft_status} · Change ${result.change_id}`),
        el("p", "muted", `${formatCount(result.selected_count)} of ${formatCount(result.case_count)} cases selected (${result.selection_ratio ?? "—"}).`));
      if (result.sample_reasons?.length) {
        const reasons = el("ul", "replay-rule-list");
        for (const reason of result.sample_reasons) reasons.append(el("li", "", reason));
        panel.append(el("h3", "", "Why cases were selected"), reasons);
      }
      const impact = artifact.impact;
      if (impact?.items?.length) {
        const wrap = el("div", "table-wrap");
        const table = el("table");
        const head = el("thead");
        const heading = el("tr");
        for (const label of ["Case", "Antibiotic", "Selection mechanism", "Reason"]) heading.append(el("th", "", label));
        head.append(heading);
        const body = el("tbody");
        for (const item of impact.items) {
          const row = el("tr");
          for (const value of [item.target_acc, item.antibiotic, item.mechanism, item.reason]) row.append(el("td", "", value ?? "—"));
          body.append(row);
        }
        table.append(head, body);
        wrap.append(table);
        panel.append(el("h3", "", "Selected cases and recorded reasons"), wrap);
        const pager = el("div", "page-actions");
        const previous = makeButton("← Previous", () => { impactOffset = Math.max(0, impactOffset - impact.limit); void loadSession(state.session_id); }, { secondary: true });
        const next = makeButton("Next →", () => { impactOffset += impact.limit; void loadSession(state.session_id); }, { secondary: true });
        previous.disabled = impact.offset === 0;
        next.disabled = impact.offset + impact.items.length >= impact.total;
        pager.append(el("span", "muted", `${formatCount(impact.offset + 1)}–${formatCount(impact.offset + impact.items.length)} of ${formatCount(impact.total)}`), previous, next);
        panel.append(pager);
      }
    }
  } else if (step === "verify") {
    panel.append(summaryCards(state));
    if (artifact.run) {
      const r = artifact.run;
      panel.append(el("section", "card replay-result-card", `Selective run ${r.run_id ?? "—"} · ${r.run_status ?? "—"}`),
        el("p", "muted", `Exhaustive check: ${r.verification ?? "not complete"}. Release: ${r.release_status ?? "—"}. ${formatCount(r.missed_cases)} missed cases.`));
      if (Array.isArray(r.mismatches)) {
        const axes = el("ul", "replay-rule-list");
        for (const axis of r.mismatches) axes.append(el("li", "", `${axis.axis}: ${formatCount(axis.mismatched)} mismatches across ${formatCount(axis.compared)} cases`));
        panel.append(el("h3", "", "Exhaustive comparison"), axes);
      }
    }
    if (latest?.status === "RUNNING") panel.append(runningNotice(latest));
    if (["FAILED", "INTERRUPTED"].includes(latest?.status)) panel.append(el("div", "status status-error", latest.message ?? "The operation stopped. Inspect its recorded state before continuing."));
  } else if (step === "trace") {
    panel.append(summaryCards(state));
    const traces = artifact.traces ?? [];
    if (!traces.length) panel.append(el("p", "muted", "No representative cases are available yet. Complete evaluation first."));
    for (const item of traces) {
      const box = el("section", "card replay-trace-card");
      box.append(el("div", "section-heading", `${item.kind} · ${item.case_name ?? item.case_id}`),
        el("p", "", `${item.before_state ?? "—"} → ${item.after_state ?? "—"}`),
        el("p", "muted", `${item.selection_mechanism ?? "Selection"}: ${item.selected_reason ?? "Reason not recorded"}`),
        el("p", "muted", `${formatCount(item.dependency_count_before)} dependencies before · ${formatCount(item.dependency_count_after)} after`));
      const graph = el("div", "replay-focused-graph");
      graph.append(el("div", "replay-graph-case", `${item.case_id} · ${item.after_state ?? "—"}`));
      for (const edge of item.dependencies ?? []) {
        const row = el("div", "replay-graph-edge");
        row.append(el("span", "replay-edge-type", edge.edge_type ?? "stored edge"),
          el("span", "replay-edge-arrow", "→"),
          el("span", "replay-graph-node", `${edge.node_type}: ${edge.node_id}${edge.node_version ? ` · ${edge.node_version}` : ""} · ${edge.dep_type}`));
        graph.append(row);
      }
      if (!item.dependencies?.length) graph.append(el("p", "muted", "No dependency rows are available for this case."));
      addEvidence(box, "Focused stored dependency graph", "Each connection below is an edge recorded for this case and release.");
      box.lastChild.append(graph);
      panel.append(box);
    }
  } else {
    panel.append(summaryCards(state));
    if (artifact.report) {
      panel.append(el("section", "card replay-result-card", `Session ${artifact.report.session_id}`),
        el("p", "", `Draft ${artifact.report.draft_id ?? "—"} · Change ${artifact.report.change_id ?? "—"} · Run ${artifact.report.run_id ?? "—"}`),
        el("p", "muted", `Started ${stamp(artifact.report.started_at)} · completed ${stamp(artifact.report.finished_at)} · took ${took(artifact.report.started_at, artifact.report.finished_at)}`));
      const download = makeButton("Download evidence report", () => downloadReport(artifact.report));
      panel.append(download);
    }
  }
  if (step === "verify" && state?.latest_operation?.status === "COMPLETE" && phaseSeen.Complete) {
    const finished = el("section", "replay-run-phases");
    finished.append(el("h3", "", "Run phases"), phaseChecklist(state.latest_operation));
    panel.append(finished);
  }
}

function actionFor(step, state) {
  if (!currentSession) return makeButton("Prepare fresh replay", () => void createSession(), { disabled: config?.ready === false });
  if (state?.latest_operation?.status === "RUNNING") return makeButton("Operation running…", null, { disabled: true });
  if (step === "verify" && ["FAILED", "INTERRUPTED"].includes(state?.latest_operation?.status)) {
    return makeButton("Start a fresh replay after review", null, { disabled: true });
  }
  const next = {
    inputs: ["Check source changes", "detect"],
    detect: ["Approve draft and select cases", "apply"],
    select: ["Run and verify", "run"],
    verify: ["Open case trace", "trace"],
    trace: ["Open final report", "report"],
  }[step];
  if (!next) {
    return makeButton("Replay complete", null, { disabled: true });
  }
  const targetStep = { detect: "detect", apply: "select", run: "verify", trace: "trace", report: "report" }[next[1]];
  const already = state?.steps?.[targetStep]?.status === "COMPLETE";
  if (already) return makeButton(`View ${STEPS.find(([key]) => key === targetStep)[1]}`, () => setRoute(currentSession.session_id, targetStep));
  return makeButton(next[0], () => void operate(next[1]));
}

async function createSession() {
  setBusy(true, "Preparing a fresh replay session…");
  pending = new ActivityLog();
  try {
    record(`Cloning the prepared baseline (${config?.baseline_version ?? "R2"}, ${formatCount(config?.case_count)} cases) into an isolated session database…`);
    currentSession = await requestJson("/replay/sessions", { method: "POST", body: {} });
    logs.set(currentSession.session_id, pending);
    pending = new ActivityLog();
    record(`Session ready · isolated database · ${formatCount(currentSession.summary?.case_count ?? config?.case_count)} cases in the baseline`, "done");
    advanceTo = null;
    currentStep = "inputs";
    remember();
    setRoute(currentSession.session_id, "inputs");
  } catch (error) { pending = new ActivityLog(); showError(error); }
  finally { confirmingNew = false; setBusy(false); }
}

async function operate(operation) {
  if (!currentSession) return;
  const working = {
    detect: "Running the standards watcher…",
    apply: "Approving the draft and selecting cases…",
    run: "Starting the evaluation…",
  }[operation] ?? "Loading…";
  setBusy(true, working);
  announceStart(operation);
  try {
    const path = `/replay/sessions/${encodeURIComponent(currentSession.session_id)}/${operation}`;
    let readArtifact = null;
    if (operation === "trace" || operation === "report") readArtifact = await requestJson(path);
    else await requestJson(path, { method: "POST", body: { idempotency_key: crypto.randomUUID() } });
    await loadSession(currentSession.session_id);
    announceFinish(operation);
    if (readArtifact) {
      currentSession.artifacts[operation] = operation === "report" ? { report: readArtifact } : readArtifact;
      currentSession.steps[operation] = { status: "COMPLETE", artifact: currentSession.artifacts[operation] };
      render();
    }
    // move to the page that shows what the operation produced, so the audience follows along
    const target = { detect: "detect", apply: "select", run: "verify", trace: "trace", report: "report" }[operation];
    goTo(currentSession.session_id, target);
  } catch (error) { showError(error); }
  finally { setBusy(false); }
}

// what the system is about to do, written before the request is sent
function announceStart(operation) {
  if (operation === "detect") {
    record(`Reading the archived source table ${config?.incoming_version ?? ""} · SHA-256 ${String(config?.incoming_sha256 ?? "").slice(0, 12)}… verified`);
    record(`Running the standards watcher against baseline ${config?.baseline_version ?? ""}…`);
  } else if (operation === "apply") {
    record("Approving the draft as the signed-in Admin…");
    record("Selecting affected cases from stored dependency and applicability records…");
  } else if (operation === "run") {
    phaseSeen = {};
    record("Starting selective re-evaluation, then a full-cohort recomputation to verify it…");
    lastPhase = "started";
  }
}

// what the system reports once the request has finished, using the stored result
function announceFinish(operation) {
  const steps = currentSession?.steps ?? {};
  if (operation === "detect") {
    const draft = steps.detect?.artifact?.draft;
    if (draft) {
      const items = [[`Standards watcher finished · ${formatCount(draft.rules_added)} rules introduced, ${formatCount(draft.rules_changed)} changed, ${formatCount(draft.rules_removed)} removed`, "done"]];
      for (const rule of (draft.sample_rules ?? []).slice(0, 3)) items.push([`New rule: ${rule}`, "info"]);
      if (draft.draft_id) items.push([`Draft ${draft.draft_id} stored as ${draft.status}`, "done"]);
      recordSeries(items);
    }
  } else if (operation === "apply") {
    const selection = steps.select?.artifact?.selection;
    if (selection) {
      const items = [[`${formatCount(selection.selected_count)} of ${formatCount(selection.case_count)} cases selected (${selection.selection_ratio ?? "—"}) · change ${selection.change_id}`, "done"]];
      for (const reason of (selection.sample_reasons ?? []).slice(0, 3)) items.push([`Selected because: ${reason}`, "info"]);
      recordSeries(items);
    }
  }
}

// a long-running operation is observed through its phases, each logged when first seen
function observeRun(state) {
  const op = state?.latest_operation;
  if (op?.name !== "run") return;
  if (op.phase && !phaseSeen[op.phase] && ["RUNNING", "COMPLETE"].includes(op.status)) phaseSeen[op.phase] = Date.now();
  if (op.status === "RUNNING" && op.phase && op.phase !== lastPhase) {
    lastPhase = op.phase;
    record(op.phase + "…");
  }
  const run = state?.steps?.verify?.artifact?.run;
  // a page opened on an already finished run must not log the finish again
  const watching = lastPhase !== "" && lastPhase !== "done" && lastPhase !== "stopped";
  if (op.status === "COMPLETE" && run && watching) {
    lastPhase = "done";
    const items = [];
    for (const axis of run.mismatches ?? []) items.push([`Checked ${axis.axis}: ${formatCount(axis.mismatched)} mismatches across ${formatCount(axis.compared)} cases`, axis.mismatched ? "warn" : "done"]);
    items.push([`Exhaustive verification ${run.verification} · ${formatCount(run.missed_cases)} missed cases · ${formatCount(run.changed_count)} final states changed`, run.verification === "PASS" ? "done" : "warn"]);
    if (run.release_id) items.push([`Release ${run.release_id} ${String(run.release_status ?? "").toLowerCase()}`, "done"]);
    recordSeries(items);
  } else if (["FAILED", "INTERRUPTED"].includes(op.status) && watching) {
    lastPhase = "stopped";
    record(op.message ?? "The operation stopped.", "warn");
  }
}

function setBusy(busy, message = "") {
  const status = document.getElementById("replay-status");
  if (!busy && status.classList.contains("status-error")) return;
  status.hidden = !busy && !message;
  status.textContent = message;
  status.className = "status status-loading";
}

function showError(error) {
  const status = document.getElementById("replay-status");
  status.hidden = false;
  status.className = "status status-error";
  status.textContent = error?.message ?? String(error);
}

async function downloadReport(report) {
  const payload = await requestJson(`/replay/sessions/${encodeURIComponent(report.session_id)}/report`);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `amrtrace-replay-${report.session_id}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function loadSession(sessionId) {
  currentSession = await requestJson(`/replay/sessions/${encodeURIComponent(sessionId)}`);
  lastUpdateAt = Date.now();
  if (currentStep === "select" && currentSession.steps?.select?.status === "COMPLETE") {
    const impact = await requestJson(`/replay/sessions/${encodeURIComponent(sessionId)}/impact?limit=10&offset=${impactOffset}`);
    currentSession.steps.select.artifact.impact = impact;
  }
  if (currentStep === "trace" && currentSession.steps?.verify?.status === "COMPLETE") {
    const trace = await requestJson(`/replay/sessions/${encodeURIComponent(sessionId)}/trace`);
    currentSession.artifacts.trace = trace;
    currentSession.steps.trace = { status: "COMPLETE", artifact: trace };
  } else if (currentStep === "report" && currentSession.steps?.verify?.status === "COMPLETE") {
    const report = await requestJson(`/replay/sessions/${encodeURIComponent(sessionId)}/report`);
    currentSession.artifacts.report = { report };
    currentSession.steps.report = { status: "COMPLETE", artifact: { report } };
  }
  document.getElementById("replay-status").hidden = true;
  observeRun(currentSession);
  render();
}

function render() {
  const state = currentSession;
  const header = document.getElementById("replay-context");
  header.replaceChildren();
  header.append(el("span", "badge badge-warning", "Replay environment"),
    el("span", "replay-context-copy", `${config?.scenario_label ?? "Historical VET01S introduction"} · ${config?.baseline_version ?? "CLSI_M100_ED32"} → ${config?.incoming_version ?? "CLSI_M100_ED32_VET01S_ED7"} · ${state?.session_id ?? "New session"}`));
  if (state) header.append(newReplayControl(state));
  const actions = document.getElementById("replay-stage-actions");
  actions.replaceChildren();
  const prevIndex = STEP_INDEX.get(currentStep) - 1;
  if (prevIndex >= 0) actions.append(makeButton("← Back", () => setRoute(state?.session_id ?? null, STEPS[prevIndex][0]), { secondary: true }));
  actions.append(actionFor(currentStep, state));
  if (state?.latest_operation?.status === "RUNNING") {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void loadSession(state.session_id).catch(showError), 1200);
  }
  renderNavigation(state);
  stageContent(currentStep, state);
  renderActivity();
  syncRunningTimer(state);
  remember();
  const status = document.getElementById("replay-status");
  if (!status.classList.contains("status-error")) status.hidden = true;
}

export async function initReplay() {
  const nav = document.querySelector('[data-nav="replay"]');
  if (!nav) return;
  try {
    config = await requestJson("/replay/config");
    nav.hidden = !config.enabled;
  } catch {
    nav.hidden = true;
  }
}

export async function applyReplayRoute(routeId = null) {
  const [routeSession, requestedStep = "inputs"] = routeId ? routeId.split("/") : [];
  const status = document.getElementById("replay-status");
  status.hidden = true;
  status.textContent = "";
  if (!config) await initReplay();
  if (!config?.enabled) {
    currentStep = "inputs";
    showError(new Error("Live replay is not available on this server. It runs only in the replay stack (deploy/replay/start.ps1), where administrators find it under Administration."));
    return;
  }
  // opening the page with no session in the address brings back the last one, at the stage it reached
  if (!routeSession) {
    const resume = readResume();
    const sessionId = currentSession?.session_id ?? resume?.sessionId;
    if (sessionId) {
      const keys = STEPS.map(([key]) => key);
      const step = resumeStep(currentSession ? { step: currentStep, advanceTo } : resume, keys);
      advanceTo = null;
      setRoute(sessionId, step);
      return;
    }
    currentSession = null;
    currentStep = "inputs";
    render();
    return;
  }
  currentStep = STEP_INDEX.has(requestedStep) ? requestedStep : "inputs";
  advanceTo = null;
  try {
    await loadSession(routeSession);
    const furthest = stageIndex(currentSession, currentStep);
    const reportReady = currentStep === "report" && currentSession.steps?.verify?.status === "COMPLETE";
    if (STEP_INDEX.get(currentStep) > furthest + 1 && !reportReady) {
      currentStep = STEPS[Math.min(furthest + 1, STEPS.length - 1)][0];
      setRoute(routeSession, currentStep);
    }
  } catch (error) {
    // a session the server no longer has is forgotten, and the page starts fresh
    if (error?.status === 404) {
      clearResume();
      currentSession = null;
      currentStep = "inputs";
      setRoute(null, "inputs");
      render();
      return;
    }
    currentSession = null;
    showError(error);
    render();
  }
}
