// two small charts about how much work a change causes, drawn with plain elements so they stay light

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function count(value) {
  return Number.isFinite(value) ? Number(value).toLocaleString("en-US") : "—";
}

function share(part, whole) {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "—";
}

// a bar whose width is its share of the largest value, with a sliver kept so a tiny value still shows
function bar(value, max, tone) {
  const track = el("div", "outcome-track");
  const fill = el("span", `outcome-fill ${tone}`);
  fill.style.width = `${Math.max(max ? (value / max) * 100 : 0, value ? 0.6 : 0)}%`;
  track.append(fill);
  return track;
}

// the same numbers as a table, closed until opened
function exactValues(headings, rows) {
  const details = el("details", "reason-more");
  details.append(el("summary", "", "Exact values"));
  const wrap = el("div", "table-wrap");
  const table = el("table", "mini-table");
  const head = el("tr");
  for (const heading of headings) head.append(el("th", "", heading));
  const thead = el("thead");
  thead.append(head);
  table.append(thead);
  const body = el("tbody");
  for (const row of rows) {
    const line = el("tr");
    for (const cell of row) line.append(el("td", "", cell));
    body.append(line);
  }
  table.append(body);
  wrap.append(table);
  details.append(wrap);
  return details;
}

// one stacked bar per release: how many cases it selected, split into changed and kept
export function renderSelectedVsChanged(container, rows, total) {
  container.replaceChildren();

  if (!rows.length) {
    container.append(el("p", "muted", "No selective releases have been published yet."));
    return;
  }

  const list = el("div", "svc-list");

  for (const row of rows) {
    const retained = Math.max(0, row.selected - row.changed);
    const item = el("div", "svc-row");
    const head = el("div", "svc-head");
    head.append(el("strong", "", row.release), el("span", "muted", row.change), el("span", "svc-total", `${count(row.selected)} selected`));

    const track = el("div", "outcome-track");
    track.setAttribute("role", "img");
    track.setAttribute("aria-label", `${row.release}: ${count(row.changed)} changed, ${count(retained)} kept their state`);
    const part = (value, tone) => {
      if (!value) return;
      const fill = el("span", `outcome-fill ${tone}`);
      fill.style.width = `${Math.max((value / total) * 100, 0.6)}%`;
      track.append(fill);
    };
    part(row.changed, "outcome-changed");
    part(retained, "outcome-kept");

    const legend = el("div", "outcome-legend");
    for (const [value, word, tone] of [[row.changed, "changed", "outcome-changed"], [retained, "kept their state", "outcome-kept"]]) {
      const key = el("span", "outcome-key");
      key.append(el("span", `legend-dot ${tone}`), el("strong", "", count(value)), ` ${word}`);
      legend.append(key);
    }

    item.append(head, track, legend);
    list.append(item);
  }

  container.append(
    list,
    el("p", "muted svc-note", `Bars show the share of all ${count(total)} cases. Releases that re-evaluated every case are not shown.`),
    exactValues(["Release", "Change", "Selected", "Changed", "Kept their state"], rows.map((row) => [row.release, row.change, count(row.selected), count(row.changed), count(Math.max(0, row.selected - row.changed))])),
  );
}

// how many cases each way of selecting would re-run for the same change, as a share of every case
export function renderAblation(container, data, total, note) {
  container.replaceChildren();
  const groups = el("div", "abl-groups");

  for (const group of data) {
    const section = el("div", "abl-group");
    section.append(el("h4", "abl-title", group.change));
    for (const level of group.levels) {
      const line = el("div", "outcome-line");
      line.append(
        el("span", "outcome-label", level.level),
        el("span", "outcome-value", `${count(level.selected)} · ${share(level.selected, total)}`),
      );
      const track = bar(level.selected, total, "outcome-run");
      track.setAttribute("role", "img");
      track.setAttribute("aria-label", `${group.change}, ${level.level}: ${count(level.selected)} of ${count(total)} cases`);
      line.append(track);
      section.append(line);
    }
    groups.append(section);
  }

  const rows = data.flatMap((group) => group.levels.map((level) => [group.change, level.level, count(level.selected), share(level.selected, total), level.precision]));
  container.append(
    groups,
    el("p", "muted svc-note", `${note} Bars show the share of all ${count(total)} cases.`),
    exactValues(["Change", "Selection level", "Selected", "Share of cases", "Precision"], rows),
  );
}
