// the replay activity feed and where the replay page lives in the app
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ActivityLog, activityFromSession, clock, elapsed, stamp, took } from "../replay_activity.mjs";

test("a time reads as hours, minutes and seconds", () => {
  assert.equal(clock(new Date(2026, 11, 2, 9, 5, 7)), "09:05:07");
  assert.equal(clock("not a time"), "--:--:--");
});

test("elapsed time reads as minutes and seconds", () => {
  const start = new Date(2026, 11, 2, 9, 0, 0);
  assert.equal(elapsed(start, new Date(2026, 11, 2, 9, 1, 10).getTime()), "1:10");
  assert.equal(elapsed(start, new Date(2026, 11, 2, 9, 0, 4).getTime()), "0:04");
  assert.equal(elapsed("nope"), "0:00");
});

test("a line that repeats the one before it is not added twice", () => {
  const log = new ActivityLog();
  assert.equal(log.add("Running the watcher…"), true);
  assert.equal(log.add("Running the watcher…"), false);
  assert.equal(log.add("Watcher finished", "done"), true);
  assert.equal(log.size, 2);
});

test("the feed is rebuilt from a recorded session using the recorded times", () => {
  const state = {
    artifacts: { inputs: { baseline_version: "CLSI_M100_ED32", case_count: 41858 } },
    steps: {
      inputs: { status: "COMPLETE", recorded_at: "2026-12-02T09:00:00Z" },
      detect: { status: "COMPLETE", recorded_at: "2026-12-02T09:01:00Z", artifact: { draft: { rules_added: 18, rules_changed: 0, rules_removed: 0 } } },
      select: { status: "COMPLETE", recorded_at: "2026-12-02T09:02:00Z", artifact: { selection: { selected_count: 5556, case_count: 41858 } } },
      verify: { status: "COMPLETE", recorded_at: "2026-12-02T09:04:00Z", artifact: { run: { verification: "PASS", changed_count: 2679, missed_cases: 0 } } },
    },
  };
  const lines = activityFromSession(state).lines.map((line) => line.text);
  assert.equal(lines.length, 4);
  assert.match(lines[0], /41,858 cases/);
  assert.match(lines[1], /18 rules introduced/);
  assert.match(lines[2], /5,556 of 41,858 cases selected/);
  assert.match(lines[3], /Verification PASS · 2,679 final states changed · 0 missed/);
});

test("a failed verification is marked as a warning", () => {
  const state = { steps: { verify: { recorded_at: "2026-12-02T09:04:00Z", artifact: { run: { verification: "FAIL", changed_count: 1, missed_cases: 3 } } } } };
  assert.equal(activityFromSession(state).lines[0].kind, "warn");
});

test("Live replay sits in the Administration menu, which only an admin sees", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const group = html.slice(html.indexOf('id="admin-nav"'), html.indexOf('class="sidebar-collapse-row"'));
  assert.ok(group.includes('data-nav="replay"'));
  assert.equal(html.split('data-nav="replay"').length - 1, 1);
});

test("run progress follows the phase the backend reported", async () => {
  const { phaseProgress, RUN_PHASES } = await import("../replay_activity.mjs");
  assert.equal(phaseProgress(RUN_PHASES[0]).fraction, 0.2);
  assert.equal(phaseProgress("Complete").fraction, 1);
  assert.equal(phaseProgress("something new").index, -1);
});

test("a counter eases from the old value to the new one", async () => {
  const { countAt } = await import("../replay_activity.mjs");
  assert.equal(countAt(0, 5556, 0), 0);
  assert.equal(countAt(0, 5556, 1), 5556);
  assert.ok(countAt(0, 5556, 0.5) > 2778);
  assert.equal(countAt(0, 100, 2), 100);
});

test("the heartbeat reads in seconds", async () => {
  const { ago } = await import("../replay_activity.mjs");
  assert.equal(ago(1000, 1500), "just now");
  assert.equal(ago(0, 7000), "7 s ago");
});

test("the run checklist marks finished, active and waiting phases with real durations", async () => {
  const { phaseRows } = await import("../replay_activity.mjs");
  const op = { status: "RUNNING", phase: "Recomputing the full cohort", started_at: new Date(1000).toISOString() };
  const seen = { "Preparing evaluation inputs": 1000, "Evaluating selected cases": 3000, "Recomputing the full cohort": 33000 };
  const rows = phaseRows(op, seen, 40000);
  assert.deepEqual(rows.map((row) => row.state), ["done", "done", "active", "wait"]);
  assert.equal(rows[0].seconds, 2);
  assert.equal(rows[1].seconds, 30);
  assert.equal(rows[2].seconds, 7);
  assert.equal(rows[3].seconds, null);
});

test("a finished run shows every phase as done", async () => {
  const { phaseRows } = await import("../replay_activity.mjs");
  const rows = phaseRows({ status: "COMPLETE", phase: "Complete" }, {});
  assert.ok(rows.every((row) => row.state === "done"));
});

test("a pipeline step reports its own stored result", async () => {
  const { stepNote } = await import("../replay_activity.mjs");
  const state = { summary: { case_count: 41858 }, steps: { inputs: { status: "COMPLETE" }, detect: { artifact: { draft: { rules_added: 18 } } }, select: { artifact: { selection: { selected_count: 5556 } } } } };
  assert.equal(stepNote("inputs", state), "41,858 cases");
  assert.equal(stepNote("detect", state), "18 new rules");
  assert.equal(stepNote("select", state), "5,556 cases");
  assert.equal(stepNote("report", state), "");
});

// readable report times replace the raw database timestamps
test("stamp gives a readable local date and time", () => {
  assert.equal(stamp(new Date(2026, 11, 2, 20, 44, 44)), "2 Dec 2026, 20:44");
  assert.equal(stamp(null), "—");
  assert.equal(stamp("not a date"), "—");
});

test("took says how long a run lasted in plain words", () => {
  assert.equal(took("2026-12-02T15:44:44.847Z", "2026-12-02T15:47:12.238Z"), "2 min 27 s");
  assert.equal(took("2026-12-02T15:44:00Z", "2026-12-02T15:44:20Z"), "20 s");
  assert.equal(took("2026-12-02T15:47:00Z", "2026-12-02T15:44:00Z"), "—");
  assert.equal(took(null, "2026-12-02T15:44:00Z"), "—");
});
