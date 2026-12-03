// what the replay page remembers, so it comes back to the same session and stage after the user visits other pages
const KEY = "amrtrace.replay.resume";

function store(storage) {
  return storage ?? globalThis.localStorage ?? null;
}

export function readResume(storage) {
  try {
    const value = JSON.parse(store(storage)?.getItem(KEY) ?? "null");
    return value && typeof value.sessionId === "string" && value.sessionId ? value : null;
  } catch {
    return null;
  }
}

export function writeResume(resume, storage) {
  try {
    store(storage)?.setItem(KEY, JSON.stringify(resume));
  } catch {
    // storage can be blocked or full; the page then simply starts fresh next time
  }
}

export function clearResume(storage) {
  try {
    store(storage)?.removeItem(KEY);
  } catch {
    // nothing to clear if storage is blocked
  }
}

// the stage to come back to: the one an operation finished on while the user was away, otherwise the one last viewed
export function resumeStep(resume, steps) {
  for (const candidate of [resume?.advanceTo, resume?.step]) {
    if (steps.includes(candidate)) return candidate;
  }
  return steps[0];
}
