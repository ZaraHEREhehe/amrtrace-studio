// lab result against genetic evidence: how many cases sit in each pairing

const PHENOTYPE_ORDER = ["PHENOTYPE_S", "PHENOTYPE_R", "PHENOTYPE_UNRESOLVED_NONBINARY"];
const GENOTYPE_ORDER = ["GENOTYPE_NO_MAPPED_SUPPORT", "GENOTYPE_DECISIVE_SUPPORT", "GENOTYPE_CONTEXTUAL_SUPPORT"];

const PHENOTYPE_LABELS = {
  PHENOTYPE_S: "Susceptible",
  PHENOTYPE_R: "Resistant",
  PHENOTYPE_UNRESOLVED_NONBINARY: "Unresolved",
};

const GENOTYPE_LABELS = {
  GENOTYPE_NO_MAPPED_SUPPORT: "No mapped support",
  GENOTYPE_DECISIVE_SUPPORT: "Decisive support",
  GENOTYPE_CONTEXTUAL_SUPPORT: "Contextual support",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// an unknown code still reads as plain words
function plain(code, prefix) {
  const words = code.replace(prefix, "").replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function phenotypeLabel(code) {
  return PHENOTYPE_LABELS[code] ?? plain(code, "PHENOTYPE_");
}

export function genotypeLabel(code) {
  return GENOTYPE_LABELS[code] ?? plain(code, "GENOTYPE_");
}

// known codes first in their usual order, then any others by name
function ordered(codes, known) {
  const seen = [...new Set(codes)];
  return [...known.filter((code) => seen.includes(code)), ...seen.filter((code) => !known.includes(code)).sort()];
}

// one flat blue per band of share, so a cell reads without its number
function band(share) {
  if (share === 0) return 0;
  if (share < 0.005) return 1;
  if (share < 0.02) return 2;
  if (share < 0.1) return 3;
  if (share < 0.3) return 4;
  return 5;
}

// the pairing that holds the most cases, for the fold hint
export function largestPairing(rows) {
  return rows.reduce((best, row) => (!best || row.count > best.count ? row : best), null);
}

export function renderEvidenceHeatmap(container, rows, { total, tip, formatCount, formatShare }) {
  container.replaceChildren();
  if (!rows.length || !total) {
    container.append(el("p", "muted", "No published states yet."));
    return;
  }

  const lookup = new Map(rows.map((row) => [`${row.phenotype_state}|${row.genotype_state}`, row.count]));
  const phenotypes = ordered(rows.map((row) => row.phenotype_state), PHENOTYPE_ORDER);
  const genotypes = ordered(rows.map((row) => row.genotype_state), GENOTYPE_ORDER);

  const wrap = el("div", "table-wrap");
  const table = el("table", "heatmap");
  const thead = el("thead");
  const head = el("tr");
  head.append(el("th", "", "Lab result"));
  for (const genotype of genotypes) {
    const th = el("th", "", genotypeLabel(genotype));
    th.scope = "col";
    head.append(th);
  }
  thead.append(head);
  table.append(thead);

  const body = el("tbody");
  for (const phenotype of phenotypes) {
    const line = el("tr");
    const rowHead = el("th", "", phenotypeLabel(phenotype));
    rowHead.scope = "row";
    line.append(rowHead);
    for (const genotype of genotypes) {
      const count = lookup.get(`${phenotype}|${genotype}`) ?? 0;
      const cell = el("td");
      const mark = el("div", `heat-cell heat-${band(count / total)}`, formatCount(count));
      mark.tabIndex = 0;
      mark.setAttribute("aria-label", `${phenotypeLabel(phenotype)}, ${genotypeLabel(genotype)}: ${formatCount(count)} cases`);
      mark.append(tip(`${phenotypeLabel(phenotype)}, ${genotypeLabel(genotype).toLowerCase()}`, [["Cases", formatCount(count)], ["Share of all", formatShare(count, total)]]));
      cell.append(mark);
      line.append(cell);
    }
    body.append(line);
  }
  table.append(body);
  wrap.append(table);

  const note = el("p", "muted svc-note", "Each cell counts the cases with that lab result and that genetic evidence, in their latest published state. Darker cells hold a larger share of all cases.");
  container.append(wrap, note);
}
