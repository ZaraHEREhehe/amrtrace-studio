// the activity feed on the replay page: each line is something the system really did, with the time it happened

// local time as HH:MM:SS
export function clock(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":");
}

// a readable local date and time, for example 2 Dec 2026, 20:44
export function stamp(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "—";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const time = [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}, ${time}`;
}

// the time between two moments in plain words, for example 2 min 27 s
export function took(startedAt, finishedAt) {
  if (!startedAt || !finishedAt) return "—";
  const start = new Date(startedAt).getTime();
  const end = new Date(finishedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return "—";
  const seconds = Math.round((end - start) / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

// how long an operation has been running, as m:ss
export function elapsed(startedAt, now = Date.now()) {
  const start = new Date(startedAt).getTime();
  if (Number.isNaN(start)) return "0:00";
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// an ordered list of lines; a line that repeats the previous one is not added twice
export class ActivityLog {
  constructor() {
    this.lines = [];
  }

  add(text, kind = "info", at = new Date()) {
    const last = this.lines[this.lines.length - 1];
    if (last && last.text === text) return false;
    this.lines.push({ at: new Date(at), text, kind });
    return true;
  }

  get size() {
    return this.lines.length;
  }
}

function count(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString("en-US") : "—";
}

// after a page reload the log is rebuilt from what the session recorded, using the recorded times
export function activityFromSession(state) {
  const log = new ActivityLog();
  const steps = state?.steps ?? {};
  const baseline = state?.artifacts?.inputs ?? {};

  if (steps.inputs?.recorded_at) {
    log.add(`Session prepared in an isolated database · baseline ${baseline.baseline_version ?? "R2"} · ${count(baseline.case_count)} cases`, "done", steps.inputs.recorded_at);
  }
  const draft = steps.detect?.artifact?.draft;
  if (draft && steps.detect.recorded_at) {
    log.add(`Standards watcher finished · ${count(draft.rules_added)} rules introduced, ${count(draft.rules_changed)} changed, ${count(draft.rules_removed)} removed`, "done", steps.detect.recorded_at);
  }
  const selection = steps.select?.artifact?.selection;
  if (selection && steps.select.recorded_at) {
    log.add(`${count(selection.selected_count)} of ${count(selection.case_count)} cases selected from stored dependency records`, "done", steps.select.recorded_at);
  }
  const run = steps.verify?.artifact?.run;
  if (run && steps.verify.recorded_at) {
    log.add(`Verification ${run.verification ?? "—"} · ${count(run.changed_count)} final states changed · ${count(run.missed_cases)} missed cases`, run.verification === "PASS" ? "done" : "warn", steps.verify.recorded_at);
  }
  return log;
}

// the phases the backend reports while a run is in progress, in order
export const RUN_PHASES = [
  "Preparing evaluation inputs",
  "Evaluating selected cases",
  "Recomputing the full cohort",
  "Applying the exhaustive release gate",
  "Complete",
];

// how far along the run is, judged only from the phase the backend reported
export function phaseProgress(phase) {
  const index = RUN_PHASES.indexOf(phase);
  if (index < 0) return { index: -1, total: RUN_PHASES.length, fraction: 0.05 };
  return { index, total: RUN_PHASES.length, fraction: (index + 1) / RUN_PHASES.length };
}

// a number part-way through counting up; t runs from 0 to 1 and the count eases out
export function countAt(from, to, t) {
  const clamped = Math.min(1, Math.max(0, t));
  const eased = 1 - Math.pow(1 - clamped, 3);
  return Math.round(from + (to - from) * eased);
}

// "12 s ago" style text for the heartbeat
export function ago(at, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - new Date(at).getTime()) / 1000));
  return seconds < 2 ? "just now" : `${seconds} s ago`;
}

// the rows of the run checklist: finished phases with their duration, the active one, and those still waiting
export function phaseRows(op, seen = {}, now = Date.now()) {
  const phases = RUN_PHASES.slice(0, -1);
  const current = op?.status === "COMPLETE" ? phases.length : phaseProgress(op?.phase).index;
  const startOf = (i) => {
    const marked = seen[phases[i]];
    if (marked) return marked;
    const began = op?.started_at ? new Date(op.started_at).getTime() : NaN;
    return i === 0 && Number.isFinite(began) ? began : undefined;
  };
  return phases.map((label, i) => {
    const state = i < current ? "done" : i === current ? "active" : "wait";
    let seconds = null;
    if (state === "done") {
      const from = startOf(i);
      const to = i + 1 < phases.length ? seen[phases[i + 1]] : seen.Complete;
      if (from && to && to >= from) seconds = Math.max(0, Math.round((to - from) / 1000));
    } else if (state === "active" && startOf(i)) {
      seconds = Math.max(0, Math.round((now - startOf(i)) / 1000));
    }
    return { label, state, seconds, since: state === "active" ? startOf(i) : undefined };
  });
}

// what each step of the pipeline reports about itself, taken from the stored results
export function stepNote(key, state) {
  const steps = state?.steps ?? {};
  const n = (value) => (Number.isFinite(Number(value)) ? Number(value).toLocaleString("en-US") : "—");
  if (key === "inputs" && steps.inputs?.status === "COMPLETE") return `${n(state.summary?.case_count ?? steps.inputs.artifact?.case_count)} cases`;
  if (key === "detect" && steps.detect?.artifact?.draft) return `${n(steps.detect.artifact.draft.rules_added)} new rules`;
  if (key === "select" && steps.select?.artifact?.selection) return `${n(steps.select.artifact.selection.selected_count)} cases`;
  if (key === "verify" && steps.verify?.artifact?.run) return steps.verify.artifact.run.verification ?? "";
  return "";
}
