// recorded results of the granularity ablation (A-16), run on the D-22 database on 9 November 2026
// these are stored figures from scripts/ablation.py, not a live calculation
export const ABLATION_NOTE = "Recorded 9 Nov 2026 with scripts/ablation.py on the D-22 database. Recall was 100% at every level.";

export const ABLATION_TOTAL = 41858;

export const ABLATION = [
  {
    change: "CLSI Ed32 to Ed33",
    levels: [
      { level: "Rule and changed region", selected: 116, precision: "96.6%" },
      { level: "Rule, no region", selected: 5705, precision: "2.0%" },
      { level: "Whole table", selected: 39323, precision: "0.3%" },
      { level: "Whole snapshot", selected: 41858, precision: "0.3%" },
    ],
  },
  {
    change: "VET01S added",
    levels: [
      { level: "Rule and changed region", selected: 5556, precision: "100%" },
      { level: "Rule, no region", selected: 5556, precision: "100%" },
      { level: "Whole table", selected: 39323, precision: "14.1%" },
      { level: "Whole snapshot", selected: 41858, precision: "13.3%" },
    ],
  },
];
