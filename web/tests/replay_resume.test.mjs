// the replay page comes back to the same session and stage after the user visits other pages
import assert from "node:assert/strict";
import test from "node:test";

import { clearResume, readResume, resumeStep, writeResume } from "../replay_resume.mjs";

const STEPS = ["inputs", "detect", "select", "verify", "trace", "report"];

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: (key) => { delete data[key]; },
  };
}

test("a saved session and stage are read back", () => {
  const storage = fakeStorage();
  writeResume({ sessionId: "abc", step: "verify", advanceTo: null }, storage);
  assert.deepEqual(readResume(storage), { sessionId: "abc", step: "verify", advanceTo: null });
});

test("nothing saved, or damaged data, gives no session", () => {
  assert.equal(readResume(fakeStorage()), null);
  assert.equal(readResume(fakeStorage({ "amrtrace.replay.resume": "{not json" })), null);
  assert.equal(readResume(fakeStorage({ "amrtrace.replay.resume": JSON.stringify({ step: "verify" }) })), null);
});

test("clearing forgets the session", () => {
  const storage = fakeStorage();
  writeResume({ sessionId: "abc", step: "detect" }, storage);
  clearResume(storage);
  assert.equal(readResume(storage), null);
});

test("blocked storage never breaks the page", () => {
  const blocked = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
    removeItem: () => { throw new Error("blocked"); },
  };
  assert.equal(readResume(blocked), null);
  assert.doesNotThrow(() => writeResume({ sessionId: "abc", step: "detect" }, blocked));
  assert.doesNotThrow(() => clearResume(blocked));
});

test("the stage an operation finished on wins over the stage last viewed", () => {
  assert.equal(resumeStep({ step: "detect", advanceTo: "select" }, STEPS), "select");
  assert.equal(resumeStep({ step: "verify", advanceTo: null }, STEPS), "verify");
});

test("an unknown stage falls back to the first one", () => {
  assert.equal(resumeStep({ step: "nonsense", advanceTo: "also nonsense" }, STEPS), "inputs");
  assert.equal(resumeStep(null, STEPS), "inputs");
});
