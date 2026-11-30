// small flat visuals: the triage bar, and the dossier state shift

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const TIERS = [
  ["NEWLY_DISCORDANT", "Newly discordant", "tier-1"],
  ["STATE_CHANGED", "State changed", "tier-2"],
  ["LABEL_CHANGED", "Label changed", "tier-3"],
  ["RE_VERIFIED", "Re-verified", "tier-4"],
];

// one bar split by triage tier; each part opens the queue on that tier
export function renderTriageBar(container, counts, onPick) {
  container.replaceChildren();
  const total = TIERS.reduce((sum, [key]) => sum + (counts?.[key] ?? 0), 0);
  if (!total) {
    container.append(el("p", "muted", "No cases are waiting in the latest release."));
    return;
  }
  const bar = el("div", "triage-bar");
  const legend = el("div", "triage-legend");
  for (const [key, label, tone] of TIERS) {
    const n = counts?.[key] ?? 0;
    if (n) {
      const seg = el("button", `triage-seg ${tone}`);
      seg.type = "button";
      seg.style.flexGrow = String(n);
      seg.title = `${label}: ${n.toLocaleString("en-US")}`;
      seg.setAttribute("aria-label", `${label}, ${n.toLocaleString("en-US")} cases. Show them.`);
      seg.addEventListener("click", () => onPick(key));
      bar.append(seg);
    }
    const item = el("button", "triage-item");
    item.type = "button";
    item.append(el("span", `legend-dot ${tone}`), el("span", "", label), el("strong", "", n.toLocaleString("en-US")));
    item.addEventListener("click", () => onPick(key));
    legend.append(item);
  }
  container.append(bar, legend);
}

// the previous state, the current state and the change between them, in one line above the folds
export function renderStateShift(container, { previous, current, change, stateBadge }) {
  container.replaceChildren();
  const box = (label, release, code) => {
    const part = el("div", "shift-part");
    part.append(el("span", "muted", `${label} · ${release}`));
    part.append(code ? stateBadge(code) : el("span", "muted", "none"));
    return part;
  };
  container.append(
    previous ? box("Before", previous.release_id, previous.state_code) : box("Before", "—", null),
    el("span", "shift-arrow", "→"),
    box("Now", current?.release_id ?? "—", current?.state_code),
    el("span", "shift-change muted", change ? `via ${change}` : "baseline evaluation"),
  );
}
