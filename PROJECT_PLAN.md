# AMRTrace Studio: Execution Plan

> **This file is the single source of truth for the core-module build.** It is written so that any LLM (or new teammate) can read it cold and (a) understand the project, (b) know every decision made so far, (c) know who owns what, and (d) work out the next coding step. Keep it updated (see Section 0.3).

- **Team:** Insharah Irfan (`I`), Zara Noor (`Z`), Aabia Ali (`A`)
- **Supervisor:** Dr. Ali Zeeshan Ijaz
- **Institution/Course:** FAST-NUCES Islamabad, FYP-1
- **Execution mode: SEQUENTIAL BY DEFAULT, one step at a time** (Section 10). There is no day schedule and no parallel tracks. We have time, so we go step by step and nothing starts until the previous step's gate is met, except early starts allowed by D-15 (amended 2026-10-04).
- **Deliverable for the mid-eval:** a live, deployed, CI/CD-backed core module (Section 3) plus the worksheet and report evidence (Section 12).
- **Iteration 2 (after the mid evaluation):** the mocked and deferred features, planned in Section 16; target end of November 2026.

---

## 0. How to use this file (read first, especially if you are an LLM)

### 0.1 Reading order

1. Section 1 (what the project is) and Section 2 (decisions that must not be re-litigated).
2. Section 3 (core module scope and extension points) and Section 5 (design contracts).
3. Section 10 (the step sequence) and Section 14 (live status).
4. For Iteration 2: Section 16 (scope, task board, order by track and its own live status).

### 0.2 Protocol: "what should we do next?"

1. Open Section 14. Find the **lowest-numbered step that is not `DONE`**. That is the current step. Only one step is `IN-PROGRESS` at a time. **Iteration 2 (steps 48 onwards) runs as three parallel tracks (D-24):** open Section 16.4, find your track's lowest-numbered step that is not `DONE`, and check its "Depends on" tasks are DONE.
2. Output for that step: the task ID, owner (driver), reviewer, branch name, the files to create or edit (Section 4), exact function signatures (Section 5), the gate ("done when"), and the tests.
3. Walk through it in small substeps (what to type, what to run, what to see). Explain every term in plain language. Assume nobody has context from earlier steps.
4. Do not jump ahead, and do not suggest parallel work unless the user asks.
5. If a decision is missing, check Section 2 and Section 11. Propose a default; never silently invent project facts.

### 0.3 Protocol: updating this file

- After every merged PR, the task owner updates that step's status in Section 14 in the same PR (`TODO`, `IN-PROGRESS`, `IN-REVIEW`, `BLOCKED`, `DONE`) with the PR link and test ID.
- New decisions go in Section 2 (or Section 11 if still open) with date and decider.
- Do not delete history. Mark superseded items `SUPERSEDED by ...`.

### 0.4 Hard rules (apply to all code and all LLM-generated code)

1. **Append-only ledger:** no `UPDATE` or `DELETE` on `case_state`, `review_event`, `change_event`. Enforced in the database (Section 5.3), not only in code.
2. **Never encode "no determinant detected" as "susceptible."** Absence of a mapping is not absence of all mechanisms.
3. **Unresolved is a first-class state,** never forced to a binary outcome.
4. **Evaluator is a pure, deterministic function:** no I/O, no clock, no randomness, no unordered iteration affecting output.
5. **Selective re-evaluation must equal exhaustive recomputation** across state, dependency explanation, and uncertainty. A mismatch blocks release. A release written by a change is published only after a passing comparison of that release is stored; `publish_release` enforces this for every route (I-21).
6. **Error asymmetry:** if reachability is uncertain, over-select. Recall is 100% required. Precision is reported, never traded against recall.
7. **Re-verified is not the same as state changed.** A selected case whose state is unchanged must still get a new ledger entry marked `RE_VERIFIED_UNCHANGED` under the new versions.
8. **No clinical claims, no causal claims.** Never describe a determinant as the "cause" of a discordance.
9. **Generated text (Review Copilot) is never evidence and never an input to state assignment.**
10. **No secrets in the repo.** Use environment variables, `.env` (gitignored), and GitHub Secrets.
11. **Every material claim needs evidence** (commit, test, CI run, demo). The supervisor can ask any member to explain or modify any code attributed to them. Declare LLM use.
12. **GENERIC ENGINE RULE:** the engine packages (`evaluator`, `deps`, `ledger`, `changes`, `reeval`) must contain **no** hardcoded drug names, organism names, standards (CLSI/EUCAST), editions, determinant names, or scenario IDs. Everything specific is **data** (tables, rules, fixtures) or **tests**. See Section 3.2.

---

## 1. Project context

### 1.1 One-line problem

AMR (antimicrobial resistance) conclusions rest on data and interpretation rules that change without notice, and nothing records which past conclusions a change invalidates.

### 1.2 Domain primer

- **Isolate-antibiotic case:** the unit of work. One bacterial isolate tested against one drug. One isolate x 5 drugs = 5 cases.
- **Genotypic evidence:** resistance determinants detected from the genome (tool: AMRFinderPlus, with the Reference Gene Catalog), versioned by tool and database release.
- **Phenotypic evidence (AST):** lab susceptibility result (S/I/R) derived from an MIC (minimum inhibitory concentration, a number) or disk diffusion, interpreted using breakpoints from a standard (CLSI or EUCAST).
- **Interpretive mappings:** curated statements "determinant X confers resistance to drug Y". They are versioned and can be narrowed or retired.
- **Discordance:** genotype and phenotype disagree. The cause often cannot be resolved from public data, hence the `UNRESOLVED` state.
- **Breakpoints are not fixed facts.** Example (one real instance, used as a test, never as engine logic): CLSI M100 Ed32 -> Ed33 changed Enterobacterales gentamicin so that MIC=4 moved S -> I and MIC=8 moved I -> R, with the same lab measurement.

### 1.3 The contribution (what makes this a CS project, not a bio project)

A version-aware evidence lifecycle: a **versioned dependency graph + append-only ledger** that determines exactly which historical conclusions a change affects, **selectively re-evaluates** only those, preserves unresolved and reviewed states, and proves **equivalence with exhaustive recomputation**. Novel technical point: **applicability dependencies**. A case evaluated against a rule space and found unmatched must be recorded as a dependency, otherwise a _newly introduced rule_ cannot discover it (no prior edge exists). This is the Truth Maintenance System (Doyle 1979, de Kleer 1986) insight applied to versioned case conclusions.

### 1.4 Scope (committed)

- Organism: exact-species _Escherichia coli_ (10,584 isolates). Drugs: ceftriaxone, ciprofloxacin, gentamicin, meropenem, TMP-SMX (5). (This is the **dataset**, not engine logic; see rule 12.)
- Source: frozen local snapshot of NCBI Pathogen Detection (isolate metadata, AMRFinderPlus genotype calls, submitted AST).
- **Core module only for now.** Out of the core-module build: the live monitoring/pulling of NCBI and the automatic diffing of new snapshots. These are a **later, separate producer** that emits typed change events into the same engine (Section 3.2). The core must not need modification when they are added.
- Excluded: clinical diagnosis or treatment claims, wet-lab validation, private patient data, all-organism or all-antibiotic coverage, authoring new mappings, generated text as evidence.
- Deferred: K. pneumoniae, triage ranking model, additional detectors. (Iteration 2 plans the monitor and triage: Section 16. K. pneumoniae stays out.)

### 1.5 Evidence states (exactly five; operational, non-causal)

| Code (confirmed against the frozen files, 2026-10-04) | Meaning                                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `CONCORDANT_RESISTANT`                                | Phenotype R and active mapping set has supporting genotype evidence                             |
| `CONCORDANT_SUSCEPTIBLE`                              | Phenotype S and no active mapped determinant recorded                                           |
| `DISCORDANT_GENOTYPE_POSITIVE_PHENOTYPE_S`            | Mapped genotype evidence present, phenotype S; cause unresolved                                 |
| `DISCORDANT_PHENOTYPE_R_NO_MAPPED_GENOTYPE`           | Phenotype R, no active mapped determinant (absence of mapping is not absence of all mechanisms) |
| `UNRESOLVED`                                          | Intermediate, missing, conflicting, censored, or otherwise insufficient evidence                |

### 1.6 Frozen V1 facts (verified against the frozen files in G-02; see `docs/data_facts.md`)

- 10,584 exact-species isolates; 41,858 final isolate-antibiotic cases; 57,228 AST rows; 413,116 genotype evidence rows; 43,536 determinant-to-antibiotic mapping rows; 892 unique determinants; 114 data-contract QA checks passed.
- OD-1 resolved (G-02, D-16): the frozen files match the report numbers (for example ciprofloxacin 8,787, gentamicin 9,715, G+/S 1,288, unresolved 8,389 = 20.04%). The second set of numbers in the slides (Appendix B and the M11 findings slide) matches no frozen file and is superseded.
- Real version transitions observed on the frozen cohort (these become **test scenarios**):
  - **Source S1->S2:** 821 isolates with metadata/provenance changes touching 2,219 case dossiers; 0 AST changes; 0 semantic genotype changes; 0 re-evaluations required (the "locality" result).
  - **AMRFinderPlus reference evolution:** 10 semantic transitions, 8 intersect historical cases (495 case IDs). 108 blaCMY/ceftriaxone cases kept the same state while the explanation/provenance changed.
  - **CLSI Ed32->Ed33 gentamicin:** 154 real cases with exact MIC (50 at MIC=4, 104 at MIC=8). V1 states of these: 116 UNRESOLVED, 25 CONCORDANT_SUSCEPTIBLE, 12 G+/S, 1 CONCORDANT_RESISTANT. (MIC=4: 25 conc-S, 12 G+/S, 13 unresolved. MIC=8: 1 conc-R, 103 unresolved.)
  - 56,675 of 57,228 AST rows (99.0%) carry a non-null MIC. Censored values (<, <=, >, >=) are never forced to a label. Under an interpretation table a censored MIC resolves only when its range touches a single category; otherwise it routes to UNRESOLVED (CENSORED_MIC) (ADR-002 amendment 1).

---

## 2. Decisions already made (do not re-litigate without team agreement)

| ID   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                   | Rationale                                                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| D-01 | Modular monolith: one Python backend with logically separated packages; **not** microservices                                                                                                                                                                                                                                                                                                                              | Avoids distributed-systems overhead                                               |
| D-02 | PostgreSQL stores everything, including the dependency graph as a **relational adjacency table** with an indexed **recursive CTE** for reverse reachability. No in-memory graph, no graph DB                                                                                                                                                                                                                               | Multiple backend workers need one source of truth                                 |
| D-03 | Client is presentation-only; all evaluation, impact selection, and re-evaluation run server-side                                                                                                                                                                                                                                                                                                                           | Execution model in the proposal                                                   |
| D-04 | Docker Compose for dev and deploy (db, api, web)                                                                                                                                                                                                                                                                                                                                                                           | FR-08                                                                             |
| D-05 | Granularity (provisional): record-level for evidence, **rule-level** for interpretation and mapping dependencies (a node per rule key), version-level for tools. Other levels are a later ablation                                                                                                                                                                                                                         | Proposal 4.4.5, refined so one rule change does not select the whole standard     |
| D-06 | Impact analysis = reverse reachability over realised edges **plus** applicability lookup                                                                                                                                                                                                                                                                                                                                   | Gap 6 / Section 4.4.6                                                             |
| D-07 | Six impact categories per case: Selected, Re-evaluated, State changed, Explanation changed, Uncertainty changed, Actual affected. Soundness: Actual affected is a subset of Selected                                                                                                                                                                                                                                       | Proposal 4.4.2                                                                    |
| D-08 | Equivalence gate across three axes (state, dependency explanation, uncertainty/provenance); any mismatch blocks release                                                                                                                                                                                                                                                                                                    | Proposal 4.4.2                                                                    |
| D-09 | Exhaustive recomputation mode stays permanently as the correctness oracle (baseline B1)                                                                                                                                                                                                                                                                                                                                    | Proposal                                                                          |
| D-10 | Impact oracle expected sets are hand-written by someone other than the selector implementer (A) and committed before the selector code is run against them                                                                                                                                                                                                                                                                 | Proposal 4.7.2                                                                    |
| D-11 | Review Copilot, triage, RBAC, and other change types are **mocked or deferred** for the mid-eval and listed in the implementation-boundary table                                                                                                                                                                                                                                                                           | Scope control                                                                     |
| D-12 | Evaluator has two modes via one generic parameter: `interpretation_version = None` means **as-reported** (trust the submitted phenotype); otherwise S/I/R is **derived from the exact MIC using an interpretation table loaded as data**. Build order: (1) prove parity with frozen V1 in as-reported mode; (2) register an interpretation table as the baseline release; (3) a changed table is just another change event | Frozen V1 uses submitted phenotypes; interpretation must be data, not code        |
| D-13 | **Generic engine:** no specific drug, organism, standard, edition, determinant, or scenario inside engine packages. Specifics live in data files and tests. Every change enters only as a **typed change event**; future monitoring/pulling will only produce such events                                                                                                                                                  | Core must not need modification later                                             |
| D-14 | Change classification is a **registry of differs** (one per change type), each turning "old version vs new version" into declared changed entities                                                                                                                                                                                                                                                                         | Extension point for new change types and for the future monitor                   |
| D-15 | Work is **sequential by default**, one active step at a time, with a gate per step (Section 10). **Amended 2026-10-04:** a task may start early if all its dependencies are DONE, it stays inside its owner's directories, and `docs/milestones.md` records it. First real gate: A-02 (golden test), after which strict order resumes                                                                                      | We have time; keeps everyone understanding everything while avoiding idle waiting |
| D-16 | OD-1 resolved (G-02, 2026-10-04): the frozen files win. The report numbers are V1; the second set of numbers in the slides matches no frozen file and is superseded (evidence: `docs/data_facts.md`)                                                                                                                                                                                                                       | The files are the source of truth                                                 |
| D-17 | Data layout: frozen files in `data/raw/` (contents gitignored), manifests committed in `data/manifest/frozen_v1/`, `data/manifest/sha256.txt` committed. Frozen column names are kept in the database; only `checksum` is renamed `source_checksum` (ADR-003)                                                                                                                                                              | Same layout on every machine; no renaming layer to maintain                       |
| D-18 | Evaluator is staged: `evaluate_phenotype`, `evaluate_genotype`, `combine`, composed by `evaluate`. `refgene_db_version` is per case (ADR-004)                                                                                                                                                                                                                                                                              | Mirrors frozen V1; makes the golden test debuggable                               |
| D-19 | Applicability is keyed on `(determinant_identity, candidate_antibiotic)`, not on mapping rule id (ADR-003 section 6)                                                                                                                                                                                                                                                                                                       | Rule ids change with each AMRFinderPlus database version                          |
| D-20 | OD-10: use the old pipeline's outputs as data, port only evaluation logic, copy `M8_2_CASE_RULES_V1.md` to `docs/spec/`. Toolchain: Python 3.12 venv, `pandas==3.0.5`, `pyarrow==25.0.1`, PostgreSQL 16, plain numbered SQL migrations (ADR-003 section 8, ADR-004)                                                                                                                                                        | Reproducible and independent of the old repo                                      |
| D-21 | A lab-reported S/I/R label is re-read in interpretation mode only when CLSI M100 Ed32 (the labs' edition) explains it; any other label is kept as submitted (ADR-002 amendment 2) | Interpretation must not overrule a label it cannot account for |
| D-22 | Animal isolates are read with CLSI VET01S Ed7 first (species row, else its grey human row); humans and unrecorded hosts with CLSI M100; animal `NOT_DEFINED` results may be read by their host rule only; every interpreted result carries a label flag. Release chain R1 as-reported, R2 Ed32 baseline, R3 VET01S, R4 Ed33 (`docs/design/d22_host_breakpoints.md`; written policy record ADR-005) | M100 is a human standard; the supervisor asked for veterinary breakpoints and a visible flag (2026-10-18) |
| D-23 | Iteration 2 builds the items D-11 mocked or deferred (Review Copilot, triage, RBAC, the remaining change types, the live monitor) plus the unverified label, an Exports page, the remaining dependency types, the B3 ablation and release safety, as planned in Section 16. New producers still emit only typed change events, and the hard rules in Section 0.4 still apply. Scope is revisited only after Iteration 2 is complete | Agreed by all three after the mid evaluation (2026-10-26); keeps the core module unchanged while the deferred scope is built |
| D-24 | Iteration 2 runs as three parallel tracks (one per member) instead of one step at a time; only the "Depends on" column sequences tasks. Target: end of November 2026, before the FYP-1 final evaluation (expected early December) | About five weeks for 19 tasks; strict sequencing would not fit (2026-10-26) |
| D-25 | The Change Detection Engine is a registry of source watchers (NCBI Pathogen Detection, AMRFinderPlus software and database, breakpoint-standard editions). It only drafts events; a person applies each one. It runs on demand and optionally on a schedule. Tests and the demo replay stored snapshots. For licensed standards (CLSI) it raises an alert and a person enters the table, after which the interpretation differ drafts the event | Nothing enters the ledger without a person; live downloads are too large and slow for tests and the demo; CLSI tables cannot be downloaded automatically (2026-10-26) |
| D-26 | Login roles are Analyst, Reviewer and Admin, as in the PoC and the prototype. Use-case actors map to them: AMR analyst / researcher, surveillance / public-health researcher and data steward / curator are Analysts (explore, register changes, run re-evaluations, apply drafted events, export); reviewer / domain expert is Reviewer (review queue, confirm or correct); administrator is Admin (users, release gate and equivalence reports, detection settings). Accounts are created by an admin script; no sign-up page and no external login | Matches the prototype and the use-case diagram (2026-10-26) |
| D-27 | The Review Copilot uses templates first, then an optional local language model, with a free hosted API key (for example Groq) as the fallback. Any key lives in `.env`, never in the repo. Its output is labelled as generated and is never evidence (rule 9). **Amended 2026-12-04:** Groq is asked first by default (production uses it), Ollama is the fallback, and `AMRTRACE_COPILOT_PROVIDER` (`groq`, `ollama`, `templates`) changes the order. Groq refuses the Azure VM's region (East Asia) with 403, so production reaches it through a key-less relay in a US region (`deploy/groq-relay`, `AMRTRACE_COPILOT_HOSTED_URL`) | Deterministic and testable without a network; no paid service (2026-10-26). Groq is the model production uses; Ollama stays for local work (Insharah, 2026-12-04) |
| D-28 | A case is UNVERIFIED when interpretation changed its label (`labels_changed` > 0) and nobody has reviewed its current published state. Triage is a fixed, documented ordering (newly discordant, state changed, label changed, re-verified; ties by case ID), not a trained model | No labelled data exists for a learned model; a fixed order is explainable (2026-10-26) |
| D-29 | For Iteration 2 a C5 change (RULE_POLICY_REVISED) is declared on the `case_rule_version` node, which every case depends on, so it selects every case. The evaluator does not record a per-value `policy_rule` edge; fine-grained C5 selection is a documented limitation and future work | Decided by Aabia (evaluator owner) with Insharah, 2026-11-09. Per-value edges would change the evaluator's output, so every stored release graph would have to be rebuilt, and they add evaluator work to a long track for a Should task. Selecting every case can never miss one (rule 6); selective still equals exhaustive, only precision drops |
| D-30 | A later snapshot's evidence is loaded as a new version beside the V1 rows: only its new and edited AST and genotype rows are stored, under their own ids and `source_snapshot_id` (migration 0013). A release's version vector lists, under `evidence_changes`, the AST_CORRECTED and GENOTYPE_CHANGED changes it reads, oldest first; every re-evaluation and exhaustive check reads the frozen rows with those changes applied on top ("the evidence in force"). A new snapshot is compared with the snapshot the release in force was built from | Insharah, 2026-11-09 (I-20, proposed by Aabia in A-13). Unchanged rows keep their stored ids, so no case outside a change moves and selective still equals exhaustive. Chained snapshots (V2 then V3) need the evidence in force written out as a snapshot to compare from; that is future work, and the loader refuses a comparison that would name rows no longer in force |
| D-31 | A species and drug pair that CLSI VET01S Ed7 Table 1 puts in group D (approved for the species, no CLSI veterinary or human breakpoint) is read as `NOT_DEFINED`: its rule is marked `report_only` and the table sets `report_only_policy: not_defined` (option a). First pair: swine gentamicin; cat gentamicin is read by the dogs row (footnote d). Both are in `CLSI_M100_ED36_VET01S_ED7_R1` (ADR-005 amendment 1) | Team (Aabia, Insharah, Zara), 2026-11-23 (A-28); supervisor confirmation requested. Follows VET01S: with no breakpoint there is no category. Option b (keep the lab's label) was not chosen because a re-read swine gentamicin label is one M100 Ed32 explains, so it rests on a human breakpoint that group D says not to use. Reversible: a later table version can set the other policy |

---

## 3. Core module definition (for the worksheet, Section 2)

**Name:** Version-Aware Impact Selection and Selective Re-evaluation Engine

- **Why central:** it is the CCP and the contribution (impact selection that stays sound over rules that do not exist yet, with equivalence proof). The UI and ingestion are scaffolding around it.
- **Input:** a typed change event (`change_id`, type, old/new version, declared entities, declared scope, initiator) against a loaded frozen cohort and released V1/R1 states. Validation: schema validation, entity existence, version ordering.
- **Processing:** (1) classify the change with the matching differ; (2) reverse reachability over realised dependency edges; (3) applicability matching for new rules; (4) re-run the deterministic evaluator on the selected cases under new versions; (5) append new state versions to the ledger; (6) run the exhaustive comparator and diff on three axes; (7) publish only if equal.
- **Output:** impact report (case IDs plus reason), appended V2 states, an equivalence report, a before/after case dossier, and metrics (recall vs oracle, precision, reprocessing ratio, determinism hashes).
- **Dependencies:** frozen cohort files; mapping rules; interpretation tables (data files); PostgreSQL; Python/FastAPI.
- **Failure conditions:** invalid or unknown change event (rejected, nothing written); mid-batch failure (transaction rolled back, run marked `FAILED`); attempt to overwrite a reviewer decision (rejected); missing, invalid, or conflicting mapping (case routed to `UNRESOLVED` or run flagged); selective/exhaustive mismatch (release blocked).
- **Known limitations (state honestly):** only the change types implemented in Section 9 are supported; Review Copilot, triage, RBAC, live monitoring/pulling are not included; dependency types contradiction, composite, and alternative-support are modelled in the taxonomy but may be partial; V1 case-combination rules are ported as versioned code, not a rule DSL. In Iteration 2 a C5 rule-policy change selects every case, because the evaluator records no per-value policy edges (D-29). A later snapshot's evidence is re-evaluated one step at a time from the snapshot the release in force was built from; chained snapshots and isolate-level changes are future work (D-30).

### 3.1 Dependency taxonomy (design reference)

| Type                                                                                              | Implemented for mid-eval?                 |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Positive support (evidence/rule supports the state)                                               | Yes                                       |
| Applicability / absence (evaluated-against rule space, whether or not matched)                    | Yes (the novelty)                         |
| Provenance and version (source, rule set, interpretation standard, tool, evaluator)               | Yes                                       |
| Unresolved mapping (unsafe mapping stays unresolved, not a confident edge)                        | Yes (state routing)                       |
| Contradiction (conflicting AST records -> unresolved)                                             | Partial                                   |
| Composite logic (conjunctive rules stored as composite nodes; flattening gives wrong impact sets) | Documented; implement only if time allows |
| Alternative support (removing one determinant does not change the result if another supports)     | Documented; implement only if time allows |

Graph: typed, layered, directed acyclic graph. Nodes: case, evidence (AST, genotype), determinant, mapping_rule, interpretation_rule, rule_set_version, tool_version. Edges: `derived_from`, `evaluated_against`, `composed_of`. Edges point downward only.

### 3.2 Genericity and extension points (the rule behind D-13)

The engine only understands: a **case**, **evidence**, **versioned nodes**, a **typed change event**, and a **rule space**. Everything else is data.

| Thing                                                           | Where it lives                                                                     | Engine code knows it? |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------- |
| Breakpoint tables (CLSI, EUCAST, any edition)                   | Data files in `data/interpretation/*.yaml`                                         | **No**                |
| Drug names, organism names, determinant names                   | Data (cohort, mappings) and test fixtures                                          | **No**                |
| The 154-case experiment, C2, C6, C7                             | Test scenarios / oracle fixtures                                                   | **No**                |
| Live NCBI monitoring, scheduled pulls, snapshot diffing | `src/amrtrace/monitor/` (Iteration 2, A-13): a producer whose watchers compare two snapshots and **draft** typed change events; a person applies each draft through the same change service as `POST /changes`. A-18 adds a source check for breakpoint editions and AMRFinderPlus releases that drafts a stored newer table and raises alerts for what needs a person | **No** |
| New change types                                                | A new **differ** registered in `changes/differs/`                                  | Only the registry     |
| New interpretation standards or editions                        | New data file                                                                      | **No**                |

**Extension points (code interfaces; the only places new behavior is added):**

1. `ChangeDiffer` registry (`changes/differs/`): `diff(old_version, new_version) -> list[ChangedEntity]`. One differ per change type (for example interpretation-table diff, mapping added/retired diff). A future snapshot-monitor reuses these or adds new ones.
2. `InterpretationTable` loader (`interpretation/`): loads data files, no logic about specific standards.
3. Selector operates only on `node_type`, `node_id`, `node_version`, rule-space dimensions (organism, antibiotic, determinant, evidence type), and optional `changed_region`.
4. Producers (the change detection engine, manual UI, scripts) only create `ChangeEvent` objects.
5. Watcher registry (`monitor/watchers.py`, A-13): `detect(old_snapshot, new_snapshot) -> list[DraftChange]`. One watcher per source of change; a watcher calls the differ registered for its change type. A new source is a new watcher, not an engine edit. Sources that are not snapshots (breakpoint editions, AMRFinderPlus releases) are read by the source check (`monitor/source_check.py`, A-18) from committed files in `data/sources/`.

**Genericity guard (task Z-15):** CI script `scripts/check_genericity.py` fails if a denylist of specific names (drug names, organism names, `CLSI`, `EUCAST`, `ED32`, `ED33`, `blaEC`, scenario IDs such as `C7`) appears in `src/amrtrace/{evaluator,deps,ledger,changes,reeval}`. Denylist lives in `scripts/genericity_denylist.txt`. Data and test directories are excluded.

---

## 4. Repository structure and ownership

Repository: private GitHub repo `ZaraHEREhehe/amrtrace-studio` (OD-5 decided).

```
amrtrace-studio/
  README.md                      # setup, run, test, deploy (Z, reviewed by A)
  PROJECT_PLAN.md                # this file
  .github/
    CODEOWNERS                   # Section 8
    workflows/ci.yml             # Z
    workflows/cd.yml             # Z
    pull_request_template.md     # Z
    ISSUE_TEMPLATE/              # Z
  docker-compose.yml             # Z
  docker/                        # Dockerfiles (Z)
  .env.example                   # Z, no real secrets
  db/
    migrations/                  # schema owner: I (reviewed by Z)
    apply-migrations.ps1         # I: applies the migrations to a Docker Postgres
    verify_schema.sql            # I: structural check, prints SCHEMA OK
    demo_append_only.sql         # I: rolled-back live demo of the failure case
  pytest.ini                     # I: test configuration
  requirements-dev.txt           # I: pinned test dependencies
  data/
    raw/                         # frozen V1 files (contents gitignored, folder tracked)
    manifest/                    # Z: frozen_v1/ manifests and sha256.txt (committed)
    interpretation/              # I: breakpoint tables as YAML (data, not code)
  scripts/
    check_genericity.py          # Z (Z-15)
    genericity_denylist.txt      # Z
    graph_metrics.py             # A
    make_fixture.py              # Z
  src/amrtrace/
    ingest/                      # Z: loaders, manifest and hash checks
    evaluator/                   # A: pure deterministic evaluator (generic)
    interpretation/              # I: table loader + lookup (generic)
    deps/                        # A: materializer, impact selector (generic)
    ledger/                      # I: append-only writes, releases, as-of reads
    changes/                     # I: change registry, version registry
      differs/                   # I: ChangeDiffer implementations
    reeval/                      # I: selective run, exhaustive comparator, equivalence
    monitor/                     # A: change detection engine (producer): snapshot checks, watchers, drafts
    api/                         # Z: FastAPI routes
  web/                           # Z: client (display + input only)
  tests/
    conftest.py                  # I: throwaway database with every migration, per-test rollback
    unit/ integration/ e2e/
    oracle/fixtures/             # I authors expected impact sets (YAML)
    fixtures/                    # Z: mini-cohort data
  docs/
    adr/                         # architecture decision records (I)
    design/                      # design-evolution notes
    spec/                        # copied specs, e.g. M8_2_CASE_RULES_V1.md (ADR-003 OP-3)
    worksheet/                   # filled worksheet (I)
    milestones.md                # Z
```

Python 3.12 (ADR-003), `pytest`, `ruff`, `psycopg` (or SQLAlchemy Core), FastAPI, PostgreSQL 16. Framework choices are infrastructure, not contribution; do not spend time debating them.

---

## 5. Design contracts (frozen in step 3, G-01)

**ADR-001 to ADR-004 in `docs/adr/` are authoritative. Where this section and an ADR disagree, the ADR wins.**

### 5.1 Core types and function signatures

```python
# src/amrtrace/evaluator/types.py  (generic: no dataset-specific names, ADR-001)
from dataclasses import dataclass
from typing import Optional

@dataclass(frozen=True)
class VersionVector:                      # release-wide
    source_snapshot_id: str
    curation_rule_version: str
    amrfinderplus_version: str
    mapping_version: str
    interpretation_version: Optional[str]  # None = as-reported mode (ADR-002)
    case_rule_version: str
    panel_id: str
    evaluator_version: str

@dataclass(frozen=True)
class CaseInputs:
    case_id: str                           # opaque hash, never parsed
    target_acc: str
    antibiotic: str
    organism: str
    refgene_db_version: str                # per case (3 values in V1)
    ast_rows: tuple[dict, ...]             # deterministic order
    genotype_rows: tuple[dict, ...]        # deterministic order
    mapping_rules: tuple[dict, ...]        # rules for this case's db version and antibiotic
    interpretation_rules: tuple[dict, ...] # matching rules from the loaded table, may be empty

@dataclass(frozen=True)
class DependencyRecord:
    dep_type: str      # input_evidence | positive_support | applicability | provenance_version | ...
    edge_type: str     # derived_from | evaluated_against | composed_of
    node_type: str
    node_id: str       # evidence id, rule id, or rule key
    node_version: Optional[str]
    node_context: Optional[dict]   # e.g. {"mic": 4.0, "sign": "=="} for region refinement

@dataclass(frozen=True)
class PhenotypeResult:
    phenotype_state: str              # PHENOTYPE_S | PHENOTYPE_R | PHENOTYPE_UNRESOLVED_NONBINARY | PHENOTYPE_CONFLICT
    phenotype_values: tuple[str, ...]
    dependency_records: tuple[DependencyRecord, ...]

@dataclass(frozen=True)
class GenotypeResult:
    genotype_state: str               # GENOTYPE_NO_MAPPED_SUPPORT | GENOTYPE_DECISIVE_SUPPORT | GENOTYPE_CONTEXTUAL_SUPPORT
    genotype_ids_evaluated: tuple[str, ...]
    genotype_ids_supporting: tuple[str, ...]
    mapping_rule_ids_evaluated: tuple[str, ...]
    mapping_rule_ids_supporting: tuple[str, ...]
    dependency_records: tuple[DependencyRecord, ...]

@dataclass(frozen=True)
class EvalResult:
    phenotype_state: str
    genotype_state: str
    state_code: str                   # the five case states
    uncertainty_reason: Optional[str] # NONBINARY_PHENOTYPE | CONTEXTUAL_GENOTYPE_EVIDENCE | PHENOTYPE_CONFLICT | CENSORED_MIC
    explanation: dict                 # canonical, sorted, JSON-serialisable
    dependency_records: tuple[DependencyRecord, ...]
    input_hash: str
    output_hash: str

def evaluate_phenotype(inputs: CaseInputs, versions: VersionVector) -> PhenotypeResult: ...
def evaluate_genotype(inputs: CaseInputs, versions: VersionVector) -> GenotypeResult: ...
def combine(p: PhenotypeResult, g: GenotypeResult, versions: VersionVector) -> tuple[str, Optional[str]]: ...
def evaluate(inputs: CaseInputs, versions: VersionVector) -> EvalResult: ...   # composes the three
```

```python
# src/amrtrace/changes/types.py
@dataclass(frozen=True)
class ChangedEntity:
    node_type: str
    node_id: str
    old_version: Optional[str]     # None if newly introduced
    new_version: Optional[str]     # None if retired
    changed_region: Optional[dict] # generic, e.g. {"field": "mic", "intervals": [[4,4],[8,8]]}

class ChangeDiffer(Protocol):
    change_type: str
    def diff(self, old, new) -> list[ChangedEntity]: ...

# src/amrtrace/deps/selector.py
@dataclass(frozen=True)
class ImpactItem:
    case_id: str
    reason: str          # human-readable path
    mechanism: str       # "realised_edge" | "applicability" | "evidence_owner" (A-12: a new evidence row)

def select_impact(conn, change_event_id: str) -> list[ImpactItem]: ...

# src/amrtrace/reeval/engine.py
def reevaluate(conn, change_event_id: str) -> str: ...            # returns run_id
def run_exhaustive(conn, change_event_id: str) -> str: ...        # returns exhaustive_run_id

# src/amrtrace/reeval/compare.py
def compare(conn, run_id: str, exhaustive_run_id: str) -> "EquivalenceReport": ...
```

**Canonical hashing:** `sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode())`. Lists inside the explanation must be sorted deterministically.

### 5.2 Change event (typed)

```json
{
  "change_id": "CHG-0001",
  "type": "INTERPRETATION_VERSION | MAPPING_ADDED | MAPPING_RETIRED | AST_CORRECTED | GENOTYPE_CHANGED | RULE_POLICY_REVISED | EVALUATOR_VERSION",
  "old_version": "<version id>",
  "new_version": "<version id>",
  "changed_entities": [
    { "node_type": "...", "node_id": "...", "changed_region": null }
  ],
  "declared_scope": { "organism": "...", "antibiotic": "..." },
  "initiator": "<person or producer name>"
}
```

Rule: **no change is activated without a typed event and declared affected entity IDs.** `changed_entities` may be supplied by a person or computed by the registered differ for that type. The future monitor will produce exactly this shape.

### 5.3 Database schema (draft; the schema owner is I; final DDL goes in `db/migrations/`)

> **Superseded for source tables.** The DDL for `snapshot`, `isolate`, `ast_evidence`, `genotype_evidence`, `mapping_rule` and `case` below is superseded by ADR-003 (real column names, `target_acc` + `antibiotic` as the case key, opaque `case_id`). Engine tables stay as drafted, with these changes: `case_state` gains `phenotype_state` and `genotype_state`; `dependency.dep_type` gains `input_evidence`; add an `antibiotic` lookup table (8 rows, `in_panel`); `applicability` is keyed on `(determinant_identity, candidate_antibiotic)`. Iteration 2 adds `change_draft` (migration 0010, A-13): what the change detection engine found, PENDING until a person applies it (it then names the `change_event` it became) or dismisses it; the database allows only that one move and refuses edits and deletes.

```sql
CREATE TABLE snapshot (snapshot_id text PRIMARY KEY, source text, extracted_at timestamptz,
  query_text text, schema_version text, row_count bigint, content_hash text);

CREATE TABLE isolate (isolate_target_acc text PRIMARY KEY, biosample_acc text, scientific_name text,
  host text, geo_loc_name text, collection_date text, isolation_source text, snapshot_id text REFERENCES snapshot);

CREATE TABLE ast_evidence (ast_evidence_id text PRIMARY KEY, isolate_target_acc text, antibiotic text,
  phenotype text, measurement_sign text, mic double precision, disk_diffusion double precision,
  testing_standard text, snapshot_id text);

CREATE TABLE genotype_evidence (genotype_evidence_id text PRIMARY KEY, isolate_target_acc text,
  element_symbol text, element_class text, element_subclass text, evidence_type text,
  amrfinderplus_version text, refgene_db_version text, snapshot_id text);

CREATE TABLE mapping_rule (mapping_rule_id text, mapping_version text, determinant text, antibiotic text,
  organism text, relation text, status text,  -- active | retired
  PRIMARY KEY (mapping_rule_id, mapping_version));

CREATE TABLE interpretation_rule (rule_key text, interpretation_version text, standard text, organism text,
  antibiotic text, method text, categories jsonb,   -- [{"label":"susceptible","op":"<=","value":2}, ...]
  PRIMARY KEY (rule_key, interpretation_version));

CREATE TABLE version_node (node_type text, node_id text, version text, effective_at timestamptz,
  metadata jsonb, PRIMARY KEY (node_type, node_id, version));

CREATE TABLE "case" (case_id text PRIMARY KEY, isolate_target_acc text REFERENCES isolate,
  antibiotic text, panel_version text);

CREATE TABLE release (release_id text PRIMARY KEY, version_vector jsonb, created_at timestamptz,
  triggered_by_change_id text, status text);   -- DRAFT | VALIDATED | PUBLISHED | BLOCKED | FAILED

CREATE TABLE case_state (state_id bigserial PRIMARY KEY, case_id text REFERENCES "case", release_id text REFERENCES release,
  state_code text NOT NULL, uncertainty_reason text, explanation jsonb NOT NULL,
  verification_status text NOT NULL,  -- EVALUATED | RE_VERIFIED_UNCHANGED | STATE_CHANGED
  evaluator_version text, input_hash text, output_hash text,
  supersedes_state_id bigint REFERENCES case_state, triggered_by_change_id text,
  created_at timestamptz DEFAULT now());

CREATE TABLE dependency (dep_id bigserial PRIMARY KEY, case_id text, release_id text, dep_type text,
  edge_type text, node_type text, node_id text, node_version text, node_context jsonb);
CREATE INDEX ON dependency (node_type, node_id, node_version);
CREATE INDEX ON dependency (case_id, release_id);

CREATE TABLE applicability (case_id text, release_id text, organism text, antibiotic text,
  determinant text, evidence_type text, rule_set_version text);
CREATE INDEX ON applicability (antibiotic, determinant, evidence_type);

CREATE TABLE change_event (change_id text PRIMARY KEY, type text, old_version text, new_version text,
  changed_entities jsonb, declared_scope jsonb, initiator text, created_at timestamptz DEFAULT now());

CREATE TABLE reeval_run (run_id text PRIMARY KEY, change_id text REFERENCES change_event, mode text, -- SELECTIVE | EXHAUSTIVE
  status text,  -- PENDING | RUNNING | COMPLETE | FAILED
  selected_count int, reevaluated_count int, started_at timestamptz, finished_at timestamptz, error text);

CREATE TABLE review_event (review_id bigserial PRIMARY KEY, case_id text, state_id bigint REFERENCES case_state,
  reviewer text, action text,  -- CONFIRM | CORRECT | MARK_UNRESOLVED
  reason text NOT NULL, created_at timestamptz DEFAULT now());

-- Append-only enforcement (database level)
CREATE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'append-only table: % not allowed on %', TG_OP, TG_TABLE_NAME; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER case_state_append_only BEFORE UPDATE OR DELETE ON case_state FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER review_event_append_only BEFORE UPDATE OR DELETE ON review_event FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER change_event_append_only BEFORE UPDATE OR DELETE ON change_event FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
-- Also: the app DB role gets INSERT/SELECT only on these tables (REVOKE UPDATE, DELETE).
```

A reviewer correction (`review_event` with `CORRECT`) must not be silently overwritten by an automated run; the engine appends a new `case_state`, records the conflict, and flags it for review.

### 5.4 API (draft; Z owns implementation, A/I own the domain logic behind it)

| Method and path                      | Purpose                                                                |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `GET /cases?drug=&state=&limit=`     | list cases                                                             |
| `GET /cases/{case_id}`               | case dossier (current state, evidence, versions)                       |
| `GET /cases/{case_id}/history`       | all state versions (as-of reconstruction)                              |
| `GET /cases/{case_id}/dependencies`  | dependency subgraph for graph view                                     |
| `POST /changes`                      | register a typed change event (validate, 422 on invalid)               |
| `GET /changes`, `GET /changes/{id}`  | list/view change events                                                |
| `GET /changes/{id}/impact`           | impact set with reasons and mechanism                                  |
| `POST /changes/{id}/reevaluate`      | run selective re-evaluation (and optionally the exhaustive comparator) |
| `GET /runs/{run_id}`                 | run status and counts                                                  |
| `GET /runs/{run_id}/equivalence`     | equivalence report (3-axis diff, recall/precision, reprocessing ratio) |
| `POST /cases/{case_id}/review`       | append a review event                                                  |
| `GET /cases/{case_id}/review-status` | I-18: UNVERIFIED / CONFIRMED / CORRECTED / MARKED_UNRESOLVED / NOT_REQUIRED for the current published state |
| `GET /review-queue?drug=&state=&limit=&offset=` | I-18: every UNVERIFIED case (by case ID) with the total |
| `GET /drafts?status=`, `GET /drafts/{id}` | A-13: changes drafted by the change detection engine          |
| `POST /drafts/{id}/apply`            | A-13: turn a draft into a change event and store its impact set (`decided_by`, optional `change_id`, `note`) |
| `POST /drafts/{id}/dismiss`          | A-13: dismiss a draft, keeping who and why (`decided_by`, `note`)     |
| `GET /alerts?status=`, `GET /alerts/{id}` | A-18: what the source check found that a person must act on (a new edition with no table, a database the mapping does not cover) |
| `POST /alerts/{id}/acknowledge`      | A-18: record who acted on an alert (`acknowledged_by`, optional `note`) |
| `GET /export?as_of_release=&format=` | reproducible as-of export                                              |
| `GET /health`                        | liveness                                                               |

Errors: structured JSON `{error_code, message, details}`; never return a confident state on failure (explicit `FAILED`/`PENDING`).

### 5.5 Interpretation layer behavior (owner: I) — generic and data-driven

**Interpretation tables are data.** Example file `data/interpretation/<any_name>.yaml`:

```yaml
interpretation_version: <VERSION_ID>
standard: <standard name>
rules:
  - organism: <organism or group>
    antibiotic: <drug>
    method: MIC
    categories:
      - { label: susceptible, op: "<=", value: <number> }
      - { label: intermediate, op: "==", value: <number> }
      - { label: resistant, op: ">=", value: <number> }
```

`rule_key` = canonical string of `(standard, organism, antibiotic, method)`.

**Evaluator behavior with `interpretation_version`:**

1. `None` -> as-reported mode: use the submitted phenotype; no interpretation dependency.
2. Otherwise look up the case's matching rule by (standard, organism, antibiotic, method).
   - **Rule found and a usable MIC (exact or censored):** derive S/I/R when the MIC range touches exactly one category; otherwise `UNRESOLVED`, reason `CENSORED_MIC`. Record a `derived_from` dependency on that rule_key at that version, with `node_context` = `{mic, sign}` (ADR-002 amendment 1).
   - **No rule found:** fall back to the submitted phenotype and record an **applicability** record (evaluated against the interpretation rule space, no match). This is what lets a later table that _adds_ a rule discover these cases.
3. Intermediate -> `UNRESOLVED` (per the state model).

**Generic differ for interpretation tables** (`changes/differs/interpretation.py`): compares two tables rule by rule and emits one `ChangedEntity` per changed, added, or removed rule key, with `changed_region` = the MIC intervals whose category label differs between old and new (computed generically from the categories, not hardcoded).

**Selector refinement (generic):**

- **Level 1 (sound, may over-select):** all cases with a dependency on the changed `rule_key` at the old version. Newly added rule keys use applicability records.
- **Level 2 (precision):** if `changed_region` is present, keep cases whose recorded `node_context` falls inside the changed intervals; censored values whose range overlaps a changed interval are **kept** (conservative). If unsure, keep (rule 6).
- Report both Level 1 and Level 2 sizes in the impact report.

**Expected outcomes are computed, not hardcoded.** For a real-data instance such as the CLSI gentamicin change, expect some divergence between as-reported V1 and the baseline derived from the old table (for example a lab-reported "resistant" at a MIC the old table calls intermediate). **Document divergences; do not hide them.**

---

## 6. Seeded change scenarios (test data, not engine logic)

Fixtures live in `tests/oracle/fixtures/<scenario>.yaml` with fields: `scenario`, `change_event`, `required_case_ids` (must be selected, recall check), `exact_expected_ids` (only for synthetic scenarios where the set is exact), `authored_by`, `authored_in_commit`. The oracle author is not A; the fixture must be committed before the selector is run against it (D-10).

| ID        | Change                                                                           | Expected selection                                                                                                                                                                                                                                    | Priority                             |
| --------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| CLSI-REAL | Interpretation table change (real instance: CLSI Ed32 -> Ed33 gentamicin)        | `required_case_ids` = the 154 exact-MIC cases at the changed categories (recall 100%). The selector may also select more (rule-level over-selection, overlapping censored values); precision is reported against the exhaustive "actual affected" set | **Must** (normal case)               |
| C7        | New rule links a previously unmapped determinant-antibiotic pair (no prior edge) | Cases carrying that determinant for that antibiotic, discovered via **applicability records** (exact set, synthetic)                                                                                                                                  | **Must** (edge case; proves novelty) |
| C2        | Existing mapping retired                                                         | Cases whose current state depended on that mapping (exact set)                                                                                                                                                                                        | **Must**                             |
| C6        | Evaluator/tool version declared for a rule subset                                | All dependent cases including those whose state is unchanged (`RE_VERIFIED_UNCHANGED`)                                                                                                                                                                | **Must**                             |
| C1        | New determinant-to-drug mapping activated                                        | Cases for that drug carrying the determinant                                                                                                                                                                                                          | Should                               |
| C3        | Source phenotype corrected                                                       | The case and declared derivatives                                                                                                                                                                                                                     | Could                                |
| C4        | Isolate determinant set changed                                                  | Cases for that isolate/drug depending on the changed evidence                                                                                                                                                                                         | Could                                |
| C5        | Rule policy for intermediate/missing revised                                     | Cases carrying the affected value and rule dependency (Iteration 2: every case, declared on the case-rule version node, D-29)                                                                                                                                                                                                 | Could                                |

CI uses a small **mini-cohort fixture** (the 154 CLSI cases + ~500 control cases of the same drug + a synthetic C2/C6/C7 set). The full-cohort run is manual or nightly, not per-PR.

---

## 7. Metrics and targets (what the engine must report)

| Measure                                        | Target                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| Impact recall per scenario                     | 100%                                                                    |
| Impact precision                               | reported; >=90% desirable; never traded against recall                  |
| State equivalence to exhaustive                | 100%                                                                    |
| Dependency-version equivalence                 | 100%                                                                    |
| History integrity                              | zero overwrites/deletions; 100% prior-state reconstruction              |
| Determinism                                    | identical content hashes across repeated runs                           |
| Reprocessing ratio                             | reported per scenario (selected / total)                                |
| Failure transparency                           | 100% explicit status; no silent partial success                         |
| Graph measurement (promised in proposal 4.4.7) | node count, edge count, table/index size, traversal latency (task A-04) |
| Workflow cost (A-24)                           | reported per scenario, stage by stage; a case-count reduction is never reported as a speedup |

### 7.1 What each metric counts (A-22, R01 AMR-010, T30)

Every reported metric names its sets, its versions and its denominator. The sets for one change:

| Set | Meaning | Where it comes from |
|---|---|---|
| Current cases (N) | Cases with a published state in the release the selection reads | `_universe` in `reeval/compare.py` |
| Selected (S) | Cases the selector returns | the stored impact set |
| Required (Q) | Cases the oracle says must be selected | the oracle fixture, written from the requirement |
| Allowed (A) | Extra cases the oracle accepts (may change, need not) | the oracle fixture |
| Affected (F) | Cases whose state, uncertainty or dependency explanation differs after the change | the exhaustive run |
| State changed (C) | Cases whose evidence state differs after the change (C is part of F) | the exhaustive run |

| Metric | Formula | Name to use |
|---|---|---|
| Recall | \|S ∩ F\| / \|F\|, and \|S ∩ Q\| / \|Q\| against the oracle | "recall" (both must be 100%) |
| Precision, by effect | \|S ∩ F\| / \|S\| | "precision by any change" (what `reeval/compare.py` reports) |
| Precision, by oracle | \|S ∩ (Q ∪ A)\| / \|S\| | "precision against the oracle" (what `docs/design/ablation.md` reports) |
| Reprocessing ratio | \|S\| / N | "share of cases re-evaluated selectively" |

The two precisions differ when a selected case changes its explanation but not its state. On the D-22 database:

| Change | N | S | Q | F | C | Recall | Precision by any change | Precision against the oracle | Reprocessing |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| CHG-VET01S-ED7 (R3, read as of R2) | 41,858 | 5,556 | 5,556 | 5,556 | 2,679 | 100% | 100% | 100% | 13.27% |
| CHG-CLSI-ED33 (R4, read as of R3) | 41,858 | 116 | 112 | 116 | 112 | 100% | 100% | 96.6% (112 / 116) | 0.28% |
| CHG-NCBI-V2-AST-2 (R6) | 41,858 | 659 | no oracle | 659 | 630 | 100% | 100% | no oracle | 1.57% |
| CHG-NCBI-V2-GENOTYPE (R7) | 41,858 | 24 | no oracle | 24 | 0 | 100% | 100% | no oracle | 0.06% |
| CHG_A28_GROUP_D (R8, read as of R7) | 41,858 | 158 | no oracle | 158 | 71 | 100% | 100% | no oracle | 0.38% |

R6 to R8 have no oracle fixture: their affected set and recall come from the exhaustive comparison only (the gate
for R6 and R7, an Admin audit for R8; A-27, read from the D-22 database on 2026-11-23). In R7 every selected case
changed its dependency explanation and none changed state, which is why F is 24 and C is 0. The original results are
kept as they were recorded; only their names are made exact. The mid-evaluation figures
(254 selected, 98.43%) belong to the D-21 build and the old 154-case oracle and are not compared with these.

### 7.2 Reading the reprocessing target per scenario

The proposal set a median reprocessing ratio below 50%; the mid evaluation reported against a below-5% target. A
fixed share cannot apply to every change, because the share a correct selector must re-evaluate is set by the data:

- **A revision inside existing rules** (CHG-CLSI-ED33) moves breakpoints for cases already on the rule; the oracle needs
  112 of 41,858 (0.27%), and the selector re-evaluates 0.28%. The below-5% target is met here and is the right test.
- **A change that adds rules for a whole group** (CHG-VET01S-ED7) affects every animal case the new rules cover; the
  oracle needs 5,556 of 41,858 (13.27%). No correct selector can go below that, so a below-5% target cannot apply. The
  measure here is that the selection equals the required set (precision 100%).

- **Changes to evidence or to how one rule is used** (R6, R7, R8) also stay inside existing rules and the cases already
  on them: 1.57% for the NCBI V2 AST corrections, 0.06% for the genotype changes and 0.38% for the group D correction.
  All three meet the below-5% target; with no oracle fixture, they are judged by recall and precision against the
  exhaustive comparison (100% each).

Recorded by Aabia (A-22, 2026-11-14): the reprocessing ratio is reported per scenario next to the oracle's required
share, and judged by precision against the oracle; a fixed percentage applies only to changes inside existing rules.
This replaces a single target for every change and is to be confirmed in the next supervision record (SRF05). So far
the target holds for every change inside existing rules (four of five real changes); the one change that adds rules
for a whole group needs 13.27%, as its oracle requires (A-27, 2026-11-23).

### 7.3 What the selective-only workflow costs

Selecting 116 cases where re-running everything takes 41,858 is about 361 times fewer **cases**. What that saves in
time depends on the publication rule:

- **Until 17 Nov 2026** every release was gated by an exhaustive check, so the gated workflow cost slightly more than a
  full recompute (43.9 s against 41.8 s for CHG-CLSI-ED33; A-24, `docs/design/selector_performance.md`). The case
  count fell, the time did not.
- **Since 17 Nov 2026** (supervisor decision, implemented by I-27) a selective run alone may publish and the exhaustive
  run is an optional Admin audit. The published path is selection, selective re-evaluation and publication. Measured
  on the D-22 database (`scripts/workflow_cost.py --repeats 3`, Aabia's laptop; selection and publication median of 3,
  the re-evaluation runs one recorded run each):

| Change | Selected | Selective-only total | Exhaustive run (full recompute and comparison) | Times less |
|---|---:|---:|---:|---:|
| CHG-CLSI-ED33 (R4) | 116 | 2.15 s | 41.77 s | about 19 |
| CHG-NCBI-V2-GENOTYPE (R7) | 24 | 1.59 s | 28.30 s | about 18 |
| CHG_A28_GROUP_D (R8) | 158 | 4.36 s | 52.79 s | about 12 |
| CHG-NCBI-V2-AST-2 (R6) | 659 | 4.28 s | 29.32 s | about 7 |
| CHG-VET01S-ED7 (R3) | 5,556 | 26.81 s | 44.65 s | about 1.7 |

What this does not show:

- **The gain shrinks as the selected share grows.** At 13.3% selected (VET01S) the selective-only path is only about 1.7
  times faster; a change that selects most of the cohort would gain nothing.
- **Per case, selective re-evaluation is slower**, about 15 ms for R4, 26 ms for R8 and 4.8 ms for R3, against about
  1 ms in the exhaustive run; it pays only because it touches few cases.
- **An audit costs a full recompute.** When the Admin runs one (recommended in `docs/design/selection_sufficiency.md`,
  section 5), that run's cost is added; R8's audit took 52.8 s.
- **The exhaustive spans include the comparison**, which is not stored separately, so a full recompute alone is
  somewhat faster than the last column. Each recorded run is a single run (18 Oct, 16 Nov and 23 Nov 2026), on one
  laptop. A larger cohort is expected to widen the gap, because the selective cost follows the size of the change;
  that is reasoning, not a measurement.

---

## 8. GitHub workflow, ownership, and accountability

- **Branch protection on `main`:** PR required, 1 approving review (the assigned reviewer), CI must pass, no force-push, no direct commits. Trunk-based: short-lived feature branches off `main`.
- **Branch naming:** `feat/<task-id>-<slug>` (for example `feat/A-05-impact-selector`), `fix/<task-id>-<slug>`, `docs/<task-id>-<slug>`, `test/<task-id>-<slug>`.
- **Commit messages:** `<TASK-ID>: <imperative summary>` (for example `A-05: add reverse reachability CTE`). Commit small. The worksheet asks to explain large or late commits.
- **Issues:** one GitHub Issue per task ID, titled `[<TASK-ID>] <title>`, assigned to the owner, labelled with the step number. PR description must contain `Closes #<issue>`.
- **Reviewers (rotation):** Aabia's PRs -> **Insharah**; Insharah's PRs -> **Zara**; Zara's PRs -> **Aabia**. Group tasks: reviewer listed per task. Since work is sequential, the two non-drivers read along during each step and ask questions; the reviewer also confirms they can explain the code.
- **CODEOWNERS** (`.github/CODEOWNERS`):

```
/src/amrtrace/evaluator/        @AabiaAli
/src/amrtrace/deps/             @AabiaAli
/src/amrtrace/monitor/          @AabiaAli
/src/amrtrace/interpretation/   @insharahn
/src/amrtrace/ledger/           @insharahn
/src/amrtrace/changes/          @insharahn
/src/amrtrace/reeval/           @insharahn
/data/interpretation/           @insharahn
/db/migrations/                 @insharahn
/tests/oracle/                  @insharahn
/src/amrtrace/ingest/           @ZaraHEREhehe
/src/amrtrace/api/              @ZaraHEREhehe
/web/                           @ZaraHEREhehe
/.github/                       @ZaraHEREhehe
/docker/                        @ZaraHEREhehe
/docker-compose.yml             @ZaraHEREhehe
/scripts/                       @ZaraHEREhehe
/docs/design/graph*             @AabiaAli
/docs/adr/                      @insharahn
```

- **PR template** (`.github/pull_request_template.md`):

```
## Task
Closes #  | Task ID:
## What changed and why
## How to test (exact commands)
## Evidence (test IDs / screenshots / CI link)
## Checklist
- [ ] Tests added/updated and passing locally
- [ ] No secrets committed
- [ ] No hardcoded drug/organism/standard/edition in engine packages (rule 12)
- [ ] Docstrings/comments on non-obvious logic
- [ ] Section 14 status updated
- [ ] LLM assistance used? Describe what and how it was reviewed:
```

- **Tags:** `v0.1-mid-eval` on the evaluation commit. The worksheet uses the full SHA.
- **LLM use declaration:** every PR states whether LLM assistance was used. Every member must be able to explain any file they claim. The handbook scores tool-use disclosure (the "responsible tool-use" item is 0 until the disclosure is submitted).

---

## 9. Task board (reference; execution order is Section 10)

**Legend:** Owner = accountable person (drives the step). Reviewer = approves the PR. Acceptance = observable and testable.

### 9.1 Group / cross-cutting

| ID    | Task                                                                                                                                                                           | Owner                         | Reviewer | Depends on      | Acceptance / evidence                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | -------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-01  | Design session: freeze Section 5 contracts (types, change event, schema adjusted to the real files, API), confirm D-12/D-13/D-14, fill placeholders, write ADRs in `docs/adr/` | Insharah (scribe), all attend | Zara     | Z-01, G-02      | ADR-001 extension points, ADR-002 interpretation modes, ADR-003 schema and data contract, ADR-004 interfaces merged; all three confirm in PR comments |
| G-02  | Inspect the frozen V1 files: record real column names and regenerate per-drug counts by script; resolve OD-1 (report vs slides)                                                | Zara                          | Aabia    | Z-01            | `docs/data_facts.md` generated by a script; mismatch list                                                                                             |
| G-03  | Rehearse the full demo on the **deployed** instance                                                                                                                            | Zara                          | Insharah | Z-12, Z-11      | Recorded checklist; all three have run the steps                                                                                                      |
| G-04  | Tag `v0.1-mid-eval`; collect the clean CI run link and one representative failed run link                                                                                      | Insharah                      | Zara     | all build tasks | Tag exists; links in worksheet                                                                                                                        |
| G-05  | Fill worksheet Sections 1 to 8 from the repo evidence                                                                                                                          | Insharah                      | Aabia    | G-04            | Completed worksheet in `docs/worksheet/`                                                                                                              |
| G-06a | Worksheet Section 9 (individual): Insharah                                                                                                                                     | Insharah                      | Zara     | G-04            | Written by the member; declaration ticked                                                                                                             |
| G-06b | Worksheet Section 9: Zara                                                                                                                                                      | Zara                          | Aabia    | G-04            | same                                                                                                                                                  |
| G-06c | Worksheet Section 9: Aabia                                                                                                                                                     | Aabia                         | Insharah | G-04            | same                                                                                                                                                  |
| G-07  | Update the mid report with the new sections and the design-evolution note                                                                                                      | Insharah                      | Aabia    | A-11, I-14      | Report committed or linked                                                                                                                            |
| G-08  | Maintain the milestone log (owners, dates, honest delays, recovery plan) in `docs/milestones.md`; update after every step                                                      | Zara                          | Insharah | none            | Updated continuously                                                                                                                                  |

### 9.2 Track A: Aabia (evaluator and dependency graph)

| ID   | Task                                                                                                                                                                                                                                                                                                                                                                                                                 | Files                                                      | Depends on       | Acceptance / tests                                                                                  | Reviewer |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------- | -------- |
| A-01 | Port the V1 evaluator as **pure generic functions** (`evaluate_phenotype`, `evaluate_genotype`, `combine`, composed by `evaluate`; ADR-004), as-reported mode first; the interpretation branch uses only the generic rule data in `inputs`                                                                                                                                                                           | `src/amrtrace/evaluator/`                                  | G-01             | Unit tests for each of the five states, missing/ambiguous inputs; `tests/unit/evaluator/`           | Insharah |
| A-02 | **Golden regression test:** evaluator output equals the frozen V1 state for **all** cases (as-reported mode). Report any mismatch list                                                                                                                                                                                                                                                                               | `tests/integration/test_golden_v1.py`                      | A-01, Z-03       | 100% match, or a documented mismatch file explaining each divergence. **Gate for everything after** | Insharah |
| A-03 | **Dependency materializer:** for each case emit realised edges (AST, genotype, mapping rule, interpretation rule key, rule-set, tool version) and applicability records (organism, antibiotic, determinant, evidence type) at the D-05 granularity; explode the five frozen id lists and add the seven version edges (ADR-003 section 5); key applicability on `(determinant_identity, candidate_antibiotic)` (D-19) | `src/amrtrace/deps/materialize.py`                         | A-02, I-02       | Edges/applicability stored for R1; idempotent re-run; `tests/unit/deps/`                            | Insharah |
| A-04 | **Graph measurement script:** node count, edge count, table and index size, traversal latency                                                                                                                                                                                                                                                                                                                        | `scripts/graph_metrics.py`, `docs/design/graph_metrics.md` | A-03             | Numbers committed (replaces proposal estimates)                                                     | Insharah |
| A-05 | **Impact selector, realised edges:** reverse reachability via an indexed **recursive CTE**, with Level 2 region refinement                                                                                                                                                                                                                                                                                           | `src/amrtrace/deps/selector.py`                            | A-03, I-07       | Oracle recall 100% for CLSI-REAL, C2, C6                                                            | Insharah |
| A-06 | **Impact selector, applicability:** cases whose recorded rule space intersects a newly introduced rule                                                                                                                                                                                                                                                                                                               | `src/amrtrace/deps/selector.py`                            | A-05             | Oracle recall 100% for **C7** (a realised-edge-only selector must fail it; keep that as a test)     | Insharah |
| A-07 | Selector performance: indexes, `EXPLAIN` evidence, per-scenario precision and reprocessing ratio                                                                                                                                                                                                                                                                                                                     | `db/migrations/`, `docs/design/`                           | A-05             | Latency numbers recorded; no sequential scans on the hot path                                       | Insharah |
| A-08 | End-to-end runs through select -> re-evaluate -> compare for CLSI-REAL and C7                                                                                                                                                                                                                                                                                                                                        | `tests/e2e/`                                               | A-06, I-09, I-10 | Both green, equivalence = 100%                                                                      | Insharah |
| A-09 | **Determinism test:** repeated identical runs give identical content hashes                                                                                                                                                                                                                                                                                                                                          | `tests/integration/test_determinism.py`                    | A-08             | Hash equality over N>=3 runs                                                                        | Insharah |
| A-10 | Backend subgraph query for the dossier dependency path                                                                                                                                                                                                                                                                                                                                                               | `src/amrtrace/deps/subgraph.py`                            | A-03             | Typed nodes/edges for one case; unit test                                                           | Insharah |
| A-11 | Design-evolution note for the graph (taxonomy, DAG layers, applicability rationale, changes since the proposal)                                                                                                                                                                                                                                                                                                      | `docs/design/graph_design.md`                              | A-06             | Merged; used in the report                                                                          | Insharah |

### 9.3 Track B: Insharah (ledger, interpretation, change registry, re-evaluation, oracle)

| ID   | Task                                                                                                                                                                                                                                                                                                        | Files                                                                                       | Depends on       | Acceptance / tests                                                                                                         | Reviewer |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| I-01 | Schema migrations from ADR-003 and the engine tables in Section 5.3 (all tables, indexes, **append-only triggers**, role grants)                                                                                                                                                                            | `db/migrations/`                                                                            | G-01             | `docker compose up` applies cleanly                                                                                        | Zara     |
| I-02 | Ledger append service: `append_case_state(...)`, release lifecycle (`DRAFT`->`PUBLISHED`), as-of reads                                                                                                                                                                                                      | `src/amrtrace/ledger/`                                                                      | I-01             | Unit tests                                                                                                                 | Zara     |
| I-03 | **Append-only tests:** direct `UPDATE`/`DELETE` on `case_state`, `review_event`, `change_event` rejected at the DB level                                                                                                                                                                                    | `tests/integration/test_append_only.py`                                                     | I-01             | Tests pass; shown in the demo (failure case)                                                                               | Zara     |
| I-04 | Bulk-load V1 states as release **R1** (as-reported mode) with supersession links and hashes                                                                                                                                                                                                                 | `src/amrtrace/ledger/load_release.py`                                                       | A-02, I-02       | Row count = number of cases; history reconstruct test                                                                      | Zara     |
| I-05 | Change registry and version registry; **differ registry**; typed event validation (schema, entity existence, version ordering)                                                                                                                                                                              | `src/amrtrace/changes/`                                                                     | I-01             | Invalid event -> rejected, nothing written; a dummy differ can be registered in a test without editing the registry code   | Zara     |
| I-06 | **Interpretation layer (generic):** YAML table loader, rule lookup, interpretation-table differ producing `ChangedEntity` with `changed_region`, behavior per Section 5.5. Data files for the first tables go in `data/interpretation/`                                                                     | `src/amrtrace/interpretation/`, `changes/differs/interpretation.py`, `data/interpretation/` | A-01, I-05       | Unit tests with synthetic tables (invented drug/standard names) prove the code is generic; plus tests with the real tables | Zara     |
| I-07 | **Oracle fixtures:** hand-write expected sets for CLSI-REAL, C2, C6, C7 (then C1 if time), committed **before** the selector is run                                                                                                                                                                         | `tests/oracle/fixtures/*.yaml`                                                              | G-01, Z-14       | Fixtures merged; commit SHA recorded in each file; author is not A                                                         | Zara     |
| I-08 | Change application service: validate -> run the matching differ if entities not supplied -> register -> call selector -> store impact set                                                                                                                                                                   | `src/amrtrace/changes/service.py`                                                           | I-05, A-05       | Integration test: event -> impact stored                                                                                   | Zara     |
| I-09 | **Selective re-evaluation engine:** run the evaluator on the impact set under new versions in a **transaction**; append V2 states (`STATE_CHANGED` or `RE_VERIFIED_UNCHANGED`); explicit `FAILED` on error; never overwrite reviewer corrections                                                            | `src/amrtrace/reeval/engine.py`                                                             | I-08, I-06, A-01 | Unit and integration tests; mid-batch failure leaves no partial state                                                      | Zara     |
| I-10 | **Exhaustive comparator and equivalence report:** independent V2 over all cases; diff state, dependency explanation, uncertainty; recall/precision/reprocessing ratio; release `BLOCKED` on mismatch                                                                                                        | `src/amrtrace/reeval/compare.py`                                                            | I-09             | Equivalence = 100% for CLSI-REAL and C7; deliberate-bug test fails as expected                                             | Zara     |
| I-11 | **Failure-case tests:** (1) automated run attempts to overwrite a reviewer correction -> rejected; (2) missing/invalid/conflicting mapping; (3) mid-batch failure; (4) deliberately broken selector -> equivalence fails; (5) state unchanged but evidence version changed -> still recorded as re-verified | `tests/integration/test_failure_cases.py`                                                   | I-10             | All pass; documented for the demo                                                                                          | Zara     |
| I-12 | Review event service (`CONFIRM`/`CORRECT`/`MARK_UNRESOLVED`, reason required) and as-of-release export service                                                                                                                                                                                              | `src/amrtrace/ledger/review.py`, `export.py`                                                | I-02             | Correction appends, never overwrites; export of an old release matches the stored snapshot                                 | Zara     |
| I-13 | Case-level before/after diff data (V1 vs V2 state, explanation, versions)                                                                                                                                                                                                                                   | `src/amrtrace/reeval/diff.py`                                                               | I-10             | Unit test                                                                                                                  | Zara     |
| I-14 | Design-evolution note for ledger/re-eval/interpretation                                                                                                                                                                                                                                                     | `docs/design/ledger_reeval.md`                                                              | I-10             | Merged; used in the report                                                                                                 | Zara     |

### 9.4 Track C: Zara (platform: repo, ingest, API, UI, CI/CD, deployment)

| ID   | Task                                                                                                                                                                                           | Files                                        | Depends on       | Acceptance / tests                                                                                 | Reviewer |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------- | -------- |
| Z-01 | Create the repo; protect `main`; add `CODEOWNERS`, PR/issue templates; add members and the supervisor; create one Issue per task ID                                                            | `.github/`                                   | none             | Branch protection screenshot; issues exist for all task IDs                                        | Aabia    |
| Z-02 | `docker-compose.yml` (db, api, web), `.env.example`, Dockerfiles; secrets only via env                                                                                                         | `docker/`, `docker-compose.yml`              | G-01             | `docker compose up` starts all services; health check passes                                       | Aabia    |
| Z-03 | Ingest loaders: read frozen V1 files into Postgres with manifest and hash verification and a QA report                                                                                         | `src/amrtrace/ingest/`, `data/manifest/`     | I-01, G-02       | Counts and hashes match the manifest; fails loudly on mismatch                                     | Aabia    |
| Z-04 | CI skeleton: lint (`ruff`) and Docker build on PR and push to `main`                                                                                                                           | `.github/workflows/ci.yml`                   | Z-01, Z-02       | Green run on a trivial PR                                                                          | Aabia    |
| Z-05 | CI: unit tests job with a **Postgres service container**; coverage report                                                                                                                      | `.github/workflows/ci.yml`                   | Z-04, I-01       | Tests run in CI; coverage artifact uploaded                                                        | Aabia    |
| Z-06 | API read endpoints: `/cases`, `/cases/{id}`, `/cases/{id}/history`, `/cases/{id}/dependencies`, `/health`                                                                                      | `src/amrtrace/api/`                          | I-02, A-03       | API tests                                                                                          | Aabia    |
| Z-14 | **Mini-cohort fixture DB** for CI: real scenario cases + controls + synthetic C2/C6/C7 data; loader script; documented                                                                         | `tests/fixtures/`, `scripts/make_fixture.py` | Z-03, G-02       | CI can load it in about a minute; fixture is deterministic                                         | Aabia    |
| Z-15 | **Genericity guard:** `scripts/check_genericity.py` + denylist, wired into CI (Section 3.2)                                                                                                    | `scripts/`, `.github/workflows/ci.yml`       | Z-05             | CI fails when a denylisted name is added to an engine package (shown with a deliberate failing PR) | Aabia    |
| Z-07 | API: `POST /changes`, `GET /changes`, `GET /changes/{id}/impact`, error model (422 on invalid)                                                                                                 | `src/amrtrace/api/changes.py`                | I-08             | API tests incl. invalid event                                                                      | Aabia    |
| Z-08 | UI: Change Events page and Dependency View (graph for one case)                                                                                                                                | `web/`                                       | Z-06, A-10       | Works against the real API                                                                         | Aabia    |
| Z-09 | API and UI: re-evaluation run page and Equivalence Report page                                                                                                                                 | `src/amrtrace/api/`, `web/`                  | I-10             | UI shows recall, precision, reprocessing ratio, 3-axis diff, PASS/BLOCKED                          | Aabia    |
| Z-10 | CI: integration, oracle, and equivalence jobs; Docker build; `pip-audit` (if time); keep one real failed run link                                                                              | `.github/workflows/ci.yml`                   | Z-05, Z-14, I-07 | All jobs green on `main`; durations recorded                                                       | Aabia    |
| Z-11 | UI: Case Dossier (before/after, dependency path), review action form, export button                                                                                                            | `web/`                                       | I-12, I-13, A-10 | Demonstrable end to end                                                                            | Aabia    |
| Z-12 | **CD:** on tag/merge to `main`, build and push images to GHCR, deploy to a small VM (or Compose-capable host); secrets in GitHub Secrets; rollback = redeploy previous tag (written in README) | `.github/workflows/cd.yml`, `README.md`      | Z-02, Z-10       | Live URL reachable; deploy run link; rollback doc                                                  | Aabia    |
| Z-13 | README: setup, run, test, deploy, rollback, repo map; final pass so a non-author can reproduce from scratch                                                                                    | `README.md`                                  | ongoing          | A teammate who did not write it follows it from scratch                                            | Aabia    |

---

## 10. Strict execution sequence (one step at a time)

**Rules for this section**

- Exactly **one step is active**. The next step starts only when the current step's PR is merged and its gate is met. **Early start (D-15, amended 2026-10-04):** a task may start early if all its dependencies are DONE, it stays inside its owner's directories, and `docs/milestones.md` records it.
- The **driver** writes the code or doc. The other two **read along and ask questions**, and the **reviewer** approves the PR. Pairing at one screen is encouraged.
- If a step uncovers a problem with an earlier step, stop, fix the earlier step (new PR), then continue.
- After each step: update Section 14 and `docs/milestones.md`.

| Step | Task                                                                                                          | Driver   | Reviewer         | Gate (done when)                                                                                                                                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------- | -------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Z-01 Repo, protection, CODEOWNERS, templates, issues                                                          | Zara     | Aabia            | Repo exists; `main` protected; all three can push branches and open PRs; issues created                                                                                                                        |
| 2    | G-02 Inspect frozen files; real columns; regenerate counts; resolve OD-1                                      | Zara     | Aabia            | `docs/data_facts.md` merged with a script that regenerates it                                                                                                                                                  |
| 3    | G-01 Design session and ADR-001..004 (generic engine, interpretation modes, schema/data contract, interfaces) | Insharah | Zara             | ADRs merged; Section 5 matches the real columns; OD-1, OD-3, OD-5, OD-7, OD-10 decided (D-16 to D-20); OD-4 and OD-6 keep their defaults until steps 39 and 28; open points OP-1 to OP-3 have owners (ADR-003) |
| 4    | Z-02 Docker Compose (db, api stub, web stub)                                                                  | Zara     | Aabia            | `docker compose up` runs; health endpoint responds                                                                                                                                                             |
| 5    | I-01 Schema migrations with append-only triggers                                                              | Insharah | Zara             | Migrations apply to an empty DB; tables match ADR-003                                                                                                                                                          |
| 6    | Z-04 CI skeleton (lint + build)                                                                               | Zara     | Aabia            | Green CI run on a PR                                                                                                                                                                                           |
| 7    | Z-03 Ingest loaders with manifest/hash checks                                                                 | Zara     | Aabia            | Frozen cohort loaded; counts and hashes match the manifest                                                                                                                                                     |
| 8    | I-02 Ledger append service and release lifecycle                                                              | Insharah | Zara             | Unit tests green                                                                                                                                                                                               |
| 9    | I-03 Append-only DB tests                                                                                     | Insharah | Zara             | Direct UPDATE/DELETE rejected by the DB; tests green                                                                                                                                                           |
| 10   | Z-05 CI with Postgres service and unit tests                                                                  | Zara     | Aabia            | Tests run in CI on a PR                                                                                                                                                                                        |
| 11   | A-01 Pure generic evaluator (as-reported)                                                                     | Aabia    | Insharah         | Unit tests green for all five states and edge inputs                                                                                                                                                           |
| 12   | **A-02 Golden regression test vs frozen V1**                                                                  | Aabia    | Insharah         | 100% match or documented mismatch list. **Do not continue until resolved**                                                                                                                                     |
| 13   | I-05 Change registry, version registry, differ registry                                                       | Insharah | Zara             | Invalid event rejected; dummy differ registrable without editing registry code                                                                                                                                 |
| 14   | I-06 Interpretation layer (generic loader, lookup, differ; first data tables)                                 | Insharah | Zara             | Tests with invented names pass; real tables load; evaluator interpretation branch works                                                                                                                        |
| 15   | I-04 Load R1 into the ledger                                                                                  | Insharah | Zara             | R1 PUBLISHED; row count equals cases; history reconstructs                                                                                                                                                     |
| 16   | A-03 Dependency materializer                                                                                  | Aabia    | Insharah         | Edges and applicability stored for R1; idempotent                                                                                                                                                              |
| 17   | A-04 Graph measurement script                                                                                 | Aabia    | Insharah         | Node/edge counts, sizes, traversal latency committed                                                                                                                                                           |
| 18   | Z-06 API read endpoints                                                                                       | Zara     | Aabia            | API tests green                                                                                                                                                                                                |
| 19   | Z-14 Mini-cohort fixture for CI                                                                               | Zara     | Aabia            | CI loads it; deterministic                                                                                                                                                                                     |
| 20   | Z-15 Genericity guard in CI                                                                                   | Zara     | Aabia            | A deliberate violation fails CI; clean main passes                                                                                                                                                             |
| 21   | **I-07 Oracle fixtures (before the selector exists)**                                                         | Insharah | Zara             | Fixtures merged with commit SHAs; author is not Aabia                                                                                                                                                          |
| 22   | A-05 Selector: realised edges, region refinement                                                              | Aabia    | Insharah         | Oracle recall 100% for CLSI-REAL, C2, C6                                                                                                                                                                       |
| 23   | A-06 Selector: applicability                                                                                  | Aabia    | Insharah         | Oracle recall 100% for C7; realised-only version fails C7 (test kept)                                                                                                                                          |
| 24   | A-07 Selector performance evidence                                                                            | Aabia    | Insharah         | Latency and EXPLAIN notes committed                                                                                                                                                                            |
| 25   | I-08 Change application service                                                                               | Insharah | Zara             | Event -> impact stored (integration test)                                                                                                                                                                      |
| 26   | Z-07 API: changes and impact                                                                                  | Zara     | Aabia            | API tests incl. invalid event                                                                                                                                                                                  |
| 27   | A-10 Dossier subgraph query                                                                                   | Aabia    | Insharah         | Unit test                                                                                                                                                                                                      |
| 28   | Z-08 UI: change events and dependency view                                                                    | Zara     | Aabia            | Works on real data                                                                                                                                                                                             |
| 29   | I-09 Selective re-evaluation engine                                                                           | Insharah | Zara             | Tests green; mid-batch failure leaves no partial state                                                                                                                                                         |
| 30   | I-10 Exhaustive comparator and equivalence report                                                             | Insharah | Zara             | Equivalence 100% for CLSI-REAL and C7; deliberate-bug test fails as expected                                                                                                                                   |
| 31   | I-11 Failure-case tests                                                                                       | Insharah | Zara             | All five failure cases green and documented                                                                                                                                                                    |
| 32   | A-08 End-to-end scenario runs                                                                                 | Aabia    | Insharah         | CLSI-REAL and C7 green end to end                                                                                                                                                                              |
| 33   | A-09 Determinism test                                                                                         | Aabia    | Insharah         | Identical hashes across repeated runs                                                                                                                                                                          |
| 34   | Z-09 UI: run page and equivalence report                                                                      | Zara     | Aabia            | Shows recall, precision, ratio, 3-axis diff, PASS/BLOCKED                                                                                                                                                      |
| 35   | Z-10 Full CI (integration, oracle, equivalence, build)                                                        | Zara     | Aabia            | All jobs green; one real failed run link kept                                                                                                                                                                  |
| 36   | I-12 Review events and as-of export                                                                           | Insharah | Zara             | Correction appends; old-release export matches                                                                                                                                                                 |
| 37   | I-13 Before/after diff data                                                                                   | Insharah | Zara             | Unit test                                                                                                                                                                                                      |
| 38   | Z-11 UI: case dossier, review form, export                                                                    | Zara     | Aabia            | Demonstrable end to end                                                                                                                                                                                        |
| 39   | Z-12 CD and deployment                                                                                        | Zara     | Aabia            | Live URL; deploy run link; rollback documented                                                                                                                                                                 |
| 40   | Z-13 README final pass                                                                                        | Zara     | Aabia            | A teammate reproduces from scratch                                                                                                                                                                             |
| 41   | G-03 Demo rehearsal on the deployed instance                                                                  | Zara     | Insharah         | Checklist complete                                                                                                                                                                                             |
| 42   | A-11 Graph design-evolution note                                                                              | Aabia    | Insharah         | Merged                                                                                                                                                                                                         |
| 43   | I-14 Ledger/re-eval design-evolution note                                                                     | Insharah | Zara             | Merged                                                                                                                                                                                                         |
| 44   | G-04 Tag `v0.1-mid-eval`, CI links                                                                            | Insharah | Zara             | Tag exists                                                                                                                                                                                                     |
| 45   | G-05 Worksheet Sections 1 to 8                                                                                | Insharah | Aabia            | Completed                                                                                                                                                                                                      |
| 46   | G-06a/b/c Individual Section 9 entries                                                                        | each own | next in rotation | Written by each member                                                                                                                                                                                         |
| 47   | G-07 Report update                                                                                            | Insharah | Aabia            | Committed                                                                                                                                                                                                      |

Continuous (not a step): G-08 milestone log, updated after every step by Zara.

**Biggest risk:** step 12 (golden test). If the ported evaluator does not match frozen V1 exactly, every later claim is unreliable. Stop and debug there. Second risk: step 14 (generic interpretation). If something specific leaks into engine code, the genericity guard (step 20) will catch it, so keep rule 12 in mind from step 11 on.

---

## 11. Open decisions (propose defaults; record the answer in Section 2)

| ID    | Question                                                                                                                                                                                                                                                  | Default if undecided                                                                                                                          | Decider  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| OD-1  | Which per-drug splits are the true frozen V1? (Report and slides differ: for example ciprofloxacin 8,787 vs 8,885; gentamicin 9,715 vs 9,106; meropenem 7,105 vs 7,346; TMP-SMX 9,031 vs 9,301; G+/S 1,288 vs 1,463; unresolved 8,389 vs 16.25% overall.) | **Decided 2026-10-04 (D-16):** the frozen files win; the report numbers are V1. Evidence: `docs/data_facts.md`                                | Zara     |
| OD-2  | Interpretation approach                                                                                                                                                                                                                                   | **Decided: D-12 and D-13**                                                                                                                    | all      |
| OD-3  | Exact string for the fourth state code                                                                                                                                                                                                                    | **Decided 2026-10-04:** `DISCORDANT_PHENOTYPE_R_NO_MAPPED_GENOTYPE` (confirmed against the frozen files)                                      | Aabia    |
| OD-4  | Deployment target (VM provider/host)                                                                                                                                                                                                                      | Open. Default stands (small Linux VM running Docker Compose via SSH deploy); revisit before step 39                                           | Zara     |
| OD-5  | Repo host/name/visibility                                                                                                                                                                                                                                 | **Decided:** private GitHub repo `ZaraHEREhehe/amrtrace-studio`; supervisor invited later by Zara                                             | Zara     |
| OD-6  | Frontend stack                                                                                                                                                                                                                                            | Open. Default stands (lightest option the team ships fastest); revisit before step 28                                                         | Zara     |
| OD-7  | ORM vs raw SQL                                                                                                                                                                                                                                            | **Decided (D-20):** plain numbered SQL migrations; SQLAlchemy Core allowed for queries                                                        | Insharah |
| OD-8  | Granularity ablation (B3 coarse model)                                                                                                                                                                                                                    | Deferred to Iteration 2 (A-16, Section 16)                                                                                                   | Aabia    |
| OD-9  | Panel comments to log (visual components; research contribution through data categorization and link discovery)                                                                                                                                           | Logged as deferred; planned in Iteration 2 (G-09, Section 16)                                                                                | Insharah |
| OD-10 | How the real V1 pipeline (M0-M11) is brought into the repo (copy the code, import as a module, or only use its outputs)                                                                                                                                   | **Decided (D-20):** use its outputs as input data, port only the evaluation logic into `evaluator/`, copy the case-rules spec to `docs/spec/` | Aabia    |

---

## 12. Mid-evaluation evidence map

**Handbook scoring (supervisor-only, 15 minutes, 20 marks; Form 2 demo, Form 3 report):**

- Live core-module demo (25), design artefacts and design evolution (15), previous panel actions (10), iteration plan and milestones (10), requirements and acceptance criteria (10), repo/milestone/member evidence (10), testing and early validation incl. one edge/failure case (10), team and tool ownership (10).
- Report: format (5), problem/R&D (15), scope and success criteria (10), requirements/SRS (15), architecture (15), data/process/behavior design (10), implementation documentation of the completed module, reproducible (15), test plan with early results plus tool/risk disclosure (15).

| Worksheet item                                     | Where the evidence comes from                                                                                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sec. 1 panel comments                              | OD-9; the stakeholder-validation text in the report                                                                                                                                              |
| Sec. 2 core module                                 | Section 3 of this file                                                                                                                                                                           |
| Sec. 2 implementation boundary (mocked/real)       | Real: evaluator, deps, selector, ledger, reeval, interpretation layer, API, UI. Mocked/deferred: Review Copilot, triage, RBAC, live monitoring/pulling, change types C3-C5, granularity ablation |
| Sec. 3 acceptance criteria (6, measurable)         | Recall 100% on CLSI-REAL/C7/C2/C6; equivalence 100%; append-only violation rejected; determinism hashes equal; genericity guard passes; deployed URL reachable; invalid change rejected          |
| Sec. 3 demo sequence and normal/edge/failure cases | Normal: CLSI-REAL. Edge: C7 or C6. Failure: attempted overwrite of a reviewer correction, or the deliberately broken selector failing equivalence                                                |
| Sec. 4 implementation evidence and integration     | Section 4 paths + merged PRs + test IDs                                                                                                                                                          |
| Sec. 5 GitHub workflow                             | Branch protection, PRs, CODEOWNERS, issues linked, tag                                                                                                                                           |
| Sec. 6 CI                                          | `ci.yml`, latest green run, one representative failed run                                                                                                                                        |
| Sec. 7 CD                                          | `cd.yml`, deployed URL, rollback doc, secrets note                                                                                                                                               |
| Sec. 8 testing summary and traceability table      | pytest counts per category, coverage report, requirement -> file -> test -> PR -> demo step                                                                                                      |
| Sec. 9 individual contributions                    | G-06a/b/c, evidence from the Section 9 tables                                                                                                                                                    |

**Also required by the handbook for the report:** SRS-style requirements baseline with at least one measurable non-functional requirement, traceability matrix, API/third-party dependency register, test plan with early results, milestone log, design-evolution note, and tool/LLM disclosure.

---

## 13. Key demo script (target about 15 minutes)

1. Show the deployed URL, then the dashboard (cohort loaded, release R1 published).
2. **Normal case:** register an interpretation-table change. Show the impact set with reasons and both selection levels. Run selective re-evaluation. Show the equivalence report (selective = exhaustive, 100%, PASS). Open one case dossier: before/after state, dependency path, state changed vs re-verified.
3. **Edge case:** register C7 (new rule, no prior edge). Show the cases discovered **only** via applicability records; show that the realised-edges-only selector misses them (the test).
4. **Failure case:** attempt to overwrite a reviewer correction (rejected), or run with the deliberately broken selector (equivalence BLOCKED). Show a direct `UPDATE` on the ledger rejected by the database.
5. **Genericity:** show the guard in CI and that the interpretation table is a data file, not code.
6. Show the repo: branches, PRs, CODEOWNERS, CI runs, the tag.
7. Each member opens and explains one of their files at function level.

---

## 14. Live status (update in every PR)

**Current step:** Iteration 2 (FYP-1 steps 1 to 44 are done; section 16.4 is the live status from here) | **Last updated by / when:** Insharah, 2026-11-22 | **Blockers:** none logged.

| Step | Task      | Driver   | Status    | PR / evidence                       | Notes                                                                                           |
| ---- | --------- | -------- | --------- | ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1    | Z-01      | Zara     | DONE      | PR #2                               | Step 1 gate completed                                                                           |
| 2    | G-02      | Zara     | DONE      | PR #52 (+ #53, #54)                 | Facts generated by Aabia from the frozen files; OD-1 resolved (D-16); reviewed by Insharah      |
| 3    | G-01      | Insharah | DONE | PR #55 | ADR-001..004; D-15 amended, D-16 to D-20 added; open points OP-1 to OP-3 with owners in ADR-003, ADR amendment in PR #58 |
| 4    | Z-02      | Zara     | DONE | PR #88 | Docker Compose stack complete. Aabia re-tested after review fixes with no override: db, api and web start successfully; db and api healthy; web checks pass; API `/health` returns successfully. Compose database renamed to `amrtrace-db` and exposed on host port 5433 so the existing R1/R2 `amrtrace-pg` on 5432 remains untouched. PR #88 approved and merged. |
| 5    | I-01      | Insharah | DONE      | PR #56                                    |                                                                                                 |
| 6    | Z-04      | Zara     | DONE | PR #90 | CI skeleton complete for pull requests and pushes to main: Python 3.12 with pinned Ruff 0.16.10 correctness lint (E9,F63,F7,F82) plus independent API and web Docker image builds. GitHub Actions passed both jobs on PR #90; Aabia reviewed and approved. |
| 7    | Z-03      | Aabia    | DONE      | PR #65                              | Taken over from Zara by agreement; Zara reviewed. Frozen cohort loaded: 10,584 / 57,228 / 413,116 / 43,536 / 41,858 rows, all matching ADR-003. OP-2 confirmed (188) |
| 8    | I-02      | Insharah | DONE      |  PR #59                                   |                                                                                                 |
| 9 | I-03 | Insharah | DONE | PR #60 | Stacked on the I-02 PR; 65 tests pass; db/demo_append_only.sql is the live failure-case demo |
| 10   | Z-05      | Zara     | DONE | PR #92 | CI unit-test job complete with PostgreSQL 16 service, explicit database connectivity check, Python 3.12, pinned pytest-cov 7.1.0, coverage XML generation and artifact upload. GitHub Actions passed Ruff correctness lint, Docker image builds, and Unit tests with PostgreSQL; the z-05-coverage artifact was uploaded. Aabia reviewed and approved PR #92. |
| 11   | A-01      | Aabia    | DONE      | PR #61                              | 91 unit tests; drug-specific genotype rules moved to a versioned policy (ADR-004 amendment 2); OP-1 and OP-3 closed (ADR-003 amendment 1) |
| 12   | A-02      | Aabia    | DONE      | PR #63                              | Gate passed: 41,858 cases, 15 fields each, 0 mismatches against frozen V1 |
| 13   | I-05      | Insharah | DONE      |  PR #66                             |                                                                                                 |
| 14   | I-06      | Insharah | DONE      | PR #71                                    |                                                                                                 |
| 15   | I-04      | Insharah | DONE |  PR #68        |                                                                                                 |
| 16   | A-03      | Aabia    | DONE      | PR #64, PR #69                      | R1 graph stored: 41,858 cases equal to the ledger; 1,196,148 dependency rows and 344,526 applicability rows, matching ADR-003 section 5; a second run writes nothing |
| 17   | A-04      | Aabia    | DONE      | PR #70                              | Measured on R1: 207,651 nodes, 1,196,148 edges, 349.5 MB; typical lookup about 0.5 ms, all lookups use an index. Report in docs/design/graph_metrics.md |
| 18   | Z-06      | Zara     | DONE | PR #96 | FastAPI read endpoints complete: /cases, /cases/{id}, /cases/{id}/history, /cases/{id}/dependencies and /health. Case dossier returns the latest PUBLISHED state, release-linked AST/genotype evidence and release versions; dependency view reuses A-10 case_subgraph. Docker runs the real FastAPI service. GitHub Actions passed, and reviewer Aabia verified all 10 API tests with PostgreSQL and no skips, exercised every endpoint against the mini-cohort R1/R2 data, and approved PR #96. |
| 19   | Z-14      | Zara     | DONE      | PR #76 + follow-up | 660-case deterministic mini-cohort complete. Reviewer Aabia verified all 5 parquet hashes, evaluator parity for all 660 stored states, exactly 154 Ed32-to-Ed33 affected cases (50 MIC 4, 104 MIC 8), and empty-database loading of 660 cases and 660 R1 states in 0.9 s. Follow-up makes load-db CI-safe by removing its data/raw dependency. |
| 20 | Z-15 | Zara | DONE | PR #104 | Genericity guard complete and merged. Aabia locally verified the clean guard across 37 protected Python files / 19 denylist terms, the three regression tests including the C7/C70 boundary case, approved PR #104 and merged it to main on 2026-10-09. |
| 21   | I-07      | Insharah | DONE | PR #73 | Five synthetic scenarios plus CLSI-REAL (154 cases, derived from the raw evidence files). C7 is strict-xfail until A-06. CLSI-REAL is pending the Ed32 baseline release (A-03b, I-04b). Started before Z-14 (see milestones) |
| 22   | A-05      | Aabia    | DONE      | PR #67, PR #82                      | Oracle check done on the real cohort: CLSI-REAL selects all 154 required cases (recall 100%); 8,614 cases have an edge to the changed rule and region refinement narrows them to 254, which is 0.6% of the 41,858 cases. C2, C6, C1, C7, region refinement, the cross-release fixture and the introduced-rule fixture pass |
| 23   | A-06      | Aabia    | DONE      | PR #78                              | Selector passes oracle C7: a new mapping rule has no stored edges, so its cases are found through the applicability table by determinant and antibiotic. A test keeps the realised-edge-only selector failing C7 |
| 24   | A-07      | Aabia    | DONE      | PR #72                              | EXPLAIN plans and latency recorded in docs/design/selector_performance.md; no sequential scan on the hot path; no new index needed for R1 |
| 25   | I-08      | Insharah | DONE      | PR #86 | apply_change (register, select, store impact set in one transaction); migration 0006; real-data runner tests/oracle/real_data.py. Run on the real cohort by Aabia: 254 selected, 154 of 154 required cases, recall 100% |
| 26 | Z-07 | Zara | DONE | PR #105 | Change/impact API complete. POST /changes delegates atomically to I-08 apply_change; write requests commit only on success and roll back failures; structured 422/404/409 errors are preserved. Aabia ran the PostgreSQL read+changes API suite locally: 19 passed, 0 skipped; 346 unit tests and genericity also passed. PR #105 approved and merged on 2026-10-09. |
| 27   | A-10      | Aabia    | DONE      | PR #83                              | src/amrtrace/deps/subgraph.py returns one case's dependency subgraph as typed nodes and edges, plus its rule space, ready to send as JSON. It shows the newest published release that holds rows for the case unless a release is named |
| 28 | Z-08 | Zara | DONE | PR #106 | Change Events and Dependency View complete and verified against Aabia's real database. Reviewer testing exposed that Nginx served .mjs as application/octet-stream, leaving the browser UI inert. Aabia added the required text/javascript MIME rule and a CI smoke assertion for /app.mjs Content-Type. Real-data verification then showed CHG-CLSI-ED33 Level 1 = 8,614 and Level 2 = 254 on R2, and a dependency case loaded from R3 with 48 nodes, 49 edges and 19 rule-space rows. PR #106 merged on 2026-10-09. |
| 29   | I-09      | Insharah | DONE      | PR #93 | reevaluate(): re-evaluates only the stored impact set and appends a partial release in one savepoint; any error leaves a FAILED run row and nothing else; reviewer corrections are never overwritten and are listed for re-check; migration 0007; command ingest/reevaluate_change.py. Run on the real cohort by Aabia: 254 re-evaluated, 246 changed, stored as R3 |
| 30   | I-10      | Insharah | DONE      | PR #95 | compare_with_exhaustive(): every case re-evaluated and compared with the selective result on state, uncertainty and dependency; any mismatch blocks the release (gate_release); recall, precision and reprocessing ratio reported; migration 0008 (equivalence_report); commands ingest/compare_change.py and reevaluate_change --hold. Run on the real cohort by Aabia (dry run, CLSI-REAL against R3): 0 mismatches, recall 100%, precision 98.43%, ratio 0.61% |
| 31   | I-11      | Insharah | DONE | PR #98 | tests/integration/test_failure_cases.py: the five failure cases (overwrite of a reviewer correction, bad mapping or inputs, mid-batch failure, broken selector, unchanged state with a new evidence version) with the real evaluator; docs/demo/failure_cases.md for the demo |
| 32   | A-08      | Aabia    | DONE      | PR #97                              | tests/e2e/test_end_to_end.py runs apply, select, selective re-evaluation and the exhaustive comparison on the Z-14 mini-cohort for CLSI-REAL (Ed32 to Ed33; all 154 required cases selected) and C7 (a new mapping rule found only through the rule space). Both green: equivalent, 0 missed, recall 100%. On the real cohort the stored comparison for CHG-CLSI-ED33 gives recall 100%, precision 98.43%, reprocessing ratio 0.61%, 0 mismatches |
| 33   | A-09      | Aabia    | DONE | PR #101          | tests/integration/test_determinism.py: three runs each. (1) Every mini-cohort case evaluated from a fresh read in as-reported and interpretation mode gives identical input and output hashes (1,320 evaluations). (2) The whole CLSI chain (load, R1 graph, R2, apply, selective re-evaluation to R3, exhaustive comparison) gives identical states, dependency and applicability rows, impact set, equivalence report and subgraph. Run ids and timestamps are excluded, since they are meant to differ |
| 34 | Z-09 | Zara | DONE | PR #107 | Run and equivalence API/UI complete. Aabia ran PostgreSQL-backed read+changes+reevaluation API tests: 24 passed, 0 skipped; 29 web tests and genericity passed. Real stored runs showed recall 100% (250/250), precision 98.43%, reprocessing 0.61%, 0 missed, PASS and PUBLISHED, matching I-10. Duplicate live re-evaluation was correctly refused without writes. PR #107 approved and merged on 2026-10-09. |
| 35 | Z-10 | Zara | DONE | PR #108 | Full CI complete: Ruff, genericity, web tests, PostgreSQL unit tests, full non-golden integration tests, oracle tests, mini-cohort equivalence E2E and Docker build/proxy smoke. Successful full-CI run: 37916599211. Retained genuine failed-run evidence: 37911544703. pytest --durations=10 records slow-test timings. Aabia resolved the stacked CI conflict while preserving the Z-08 /app.mjs Content-Type regression check, reviewed the job split and approved PR #108; merged on 2026-10-09. |
| 36   | I-12      | Insharah | DONE | PR #81| add_review (append-only, reason required, current published state only), get_reviews, get_latest_review; export_as_of, export_json and snapshot_hash for a reproducible as-of export. CORRECT reviews carry corrected_state_code (migration 0005). Early start under D-15 |
| 37   | I-13      | Insharah | DONE | PR #102 | case_diff() in src/amrtrace/reeval/diff.py: before/after state, explanation, versions and dependency records for one case; tests/integration/test_reeval_diff.py |
| 38 | Z-11 | Zara | DONE | PR #109 | Case Dossier reviewer workflow complete end to end. Aabia ran 34 PostgreSQL-backed API tests with 0 skipped and 35 web tests, then verified the dossier against her real database: identity, R3 published state, AST/genotype evidence, version vector, R1 -> R2 -> R3 history, R2 -> R3 state/version/dependency diff, Ed32 -> Ed33 rule-edge swap, dependency graph and reproducible export all worked. Review/export/diff behavior remains delegated to I-12/I-13/A-10 services. PR #109 approved and merged in the reviewed stack on 2026-10-09. |
| 39   | Z-12      | Zara     | DONE | PR #111 implementation; PR #112 evidence; final closeout PR | Aabia approved and merged Z-12 implementation PR #111 and evidence PR #112 on 2026-10-10. Main CI and GHCR publication passed; Azure journal confirmed automatic deployment of sha-f8bec640..., and both installed scripts byte-matched reviewed sources. Distinct V2/V1 preflight tags and healthy running V1 followed by a verified V2 restoration (three HTTP 200 endpoints; V2_LAST_GOOD_CONFIRMED). The first rollback script success line was not retained; this evidence limit remains explicitly recorded and Aabia described an additional capture as non-blocking. Production runbook now documents guarded manual roll-forward. Final status/issue #40 closure is proposed in the closeout PR, subject to Aabia's review and merge. |
| 40 | Z-13 | Zara | DONE | PR #114 (proposed; pending reviewer approval and merge); CI 38044039343 | README final pass: Aabia reproduced the clean Windows 11 + Docker Desktop setup (all 8 migrations, 660-case R1 PUBLISHED, API/UI available; 389 integration passed/5 deselected, 27 oracle passed/1 skipped, 2 E2E, 35 web, genericity passed). Initial Windows unit result was 346 passed/3 failed due to native Windows Bash temp-path handling in Linux-only Z-12 tests; this PR adds a Windows-only class skip while keeping the tests active on Linux. Corrected PowerShell health output, optional full-data baseline commands and merged Z-12 runbook reference. Updated PR CI has all 8 jobs green (run 38044039343). This DONE entry is proposed in the unmerged PR only: Aabia must confirm post-fix Windows unit rerun (3 expected skips, no failures) and approve before merge closes #41; do not claim the rerun is complete yet. |
| 41 | G-03 | Zara | DONE | G-03 documentation PR (pending Insharah approval and merge); docs/demo/g03_deployed_rehearsal.md | Rehearsal completed 2026-10-10 by Zara, Aabia and Insharah using the same deployed instance and records: CASE_00378b93dcfcf19c39fbbad946566afc4502d919f4b1fdf677f2dbcec77f327b, RUN-6a4778be85af and CHG-CLSI-ED33. All three completed the 5-point checklist (15/15 PASS): application access, change impact, dependency graph/rule space, stored run/equivalence and case dossier/history/diff/reviews. Stored report passed=true. Read-only demo; no new production change/review/re-evaluation. This DONE record is proposed in the PR, subject to reviewer approval, passing CI and merge closing #42. |
| 42   | A-11      | Aabia    | DONE | PR #85        | docs/design/graph_design.md: the graph as built (taxonomy with R1 and R2 counts, layers, why the stored graph is flat), the applicability rationale, how selection uses it, changes since the proposal, and limits |
| 43   | I-14      | Insharah | DONE | PR #103 | docs/design/ledger_reeval.md: what the plan proposed for the ledger, re-evaluation, the equivalence gate and the interpretation layer, what is built, and why it changed |
| 44   | G-04      | Insharah | DONE      | Tag v0.1-mid-eval: ffd957812a4531db6676456351768a3034bae52d (PR 116) | Tag v0.1-mid-eval on ffd9578 (main after G-03, PR #115). Green main CI: https://github.com/ZaraHEREhehe/amrtrace-studio/actions/runs/38046718486. Representative failed run (Z-10): https://github.com/ZaraHEREhehe/amrtrace-studio/actions/runs/37911544703. Tag and links prepared by Aabia on Insharah's behalf. |
| 45   | G-05      | Insharah | TODO      |                                     |                                                                                                 |
| 46   | G-06a/b/c | each own | TODO      |                                     |                                                                                                 |
| 47   | G-07      | Insharah | TODO      |                                     |                                                                                                 |
| -    | G-08      | Zara     | TODO      |                                     | continuous                                                                                      |

**Unplanned work (no step number; found while building the CLSI scenario, 2026-10-07):**

| Task  | Driver   | Status      | PR / evidence                              | Notes |
| ----- | -------- | ----------- | ------------------------------------------ | ----- |
| A-01b | Aabia    | DONE        | PR #74                                     | Evaluator interpretation mode (ADR-004 amendment 3). Closes the I-06 gate item "evaluator interpretation branch works" |
| A-03b | Aabia    | IN-PROGRESS | PR #75 (dry run merged)                    | Interpretation baseline release with the Ed32 table. Dry run done; storing the release, the 1,529 question and the cross-release selector fix are still to do |
| I-04b | Insharah | DONE   | I-04b PR #77 (feat/I-04b-load-later-release)   | load_later_release in the ledger: a later full or partial release whose states supersede the latest published state. 13 new tests; full suite 491 passed, 1 skipped, 1 xfailed. Unblocks A-03b storing the Ed32 release |
| I-07b | Insharah | DONE  | PR #80 | Oracle fixture for selection across more than one release (latest edges decide). Strict xfail until the selector fix. world.py can now build later partial releases |
| I-07b pt 2 | Insharah | DONE   | PR #80 | Oracle fixture: interpretation rule introduced, no prior match (null-version no-match edge). No harness change |

**Reassignments log (step, from, to, reason, date):** step 2 (G-02): driver of record Zara; script and data facts written by Aabia; reviewed and merged by Insharah instead of Aabia (the rotation names Aabia as reviewer), 2026-10-04

---

## 15. Glossary (quick reference)

- **Case:** isolate x antibiotic. **Snapshot:** frozen source extract with manifest and content hash. **Release:** a published, immutable set of case states under a version vector (R1 = V1 baseline).
- **Version vector:** the combined set of source, curation, tool, reference DB, mapping, interpretation, case-rules, panel, and evaluator versions.
- **Realised edge:** a dependency a case actually has (it used that evidence/rule). **Applicability record:** the rule space a case was evaluated against, kept whether or not a rule matched.
- **Selected / Re-evaluated / State changed / Explanation changed / Uncertainty changed / Actual affected:** the six impact categories (D-07).
- **Selective vs exhaustive:** selective re-evaluates only the impact set; exhaustive recomputes everything and is the oracle.
- **Oracle (impact):** hand-written expected impact set, independent of the selector's author.
- **Re-verified:** re-evaluated under the new versions with the same resulting state, still a new ledger entry.
- **Differ:** a small generic component that compares an old and a new version of something (a table, a mapping set) and lists exactly which entities changed. One per change type.
- **Producer:** anything that creates a typed change event (a person, a script, or the change detection engine). The engine does not care which.
- **Draft (change draft):** a change event proposed by the change detection engine and not yet applied. Only a person applies or dismisses it (D-25).
- **As-reported mode:** the evaluator trusts the lab's submitted S/I/R label. **Interpretation mode:** it derives S/I/R from the MIC using a loaded table.
- **B0/B1/B2/B3 baselines:** frozen non-versioned pipeline / exhaustive recomputation / manual analyst workflow / coarse-dependency ablation.

---

## 16. Iteration 2 (after the FYP-1 mid evaluation)

Iteration 2 builds everything the mid evaluation mocked or deferred (D-11), plus the gaps found while building and evaluating the core module. The target is the **end of November 2026**, before the FYP-1 final evaluation (date not yet announced; expected early December). The core module does not change shape: every new producer still emits typed change events (D-13, D-14), and every hard rule in Section 0.4 still applies. Decisions D-23 to D-28 (Section 2) were agreed by all three members on 2026-10-26. The scope may be revisited once Iteration 2 is complete, not before.

### 16.1 Scope

| Area | What Iteration 2 adds | Where it lives |
| ---- | --------------------- | -------------- |
| Producers | **Change Detection Engine:** a registry of source watchers (NCBI Pathogen Detection snapshots; AMRFinderPlus software and reference database versions; breakpoint-standard editions such as CLSI M100 and VET01S) that turn a detected change into a draft typed change event or, where the source is a licensed document, an alert for a person (D-25) | `src/amrtrace/monitor/` (a producer, not an engine package) |
| Change types | Mapping differ (C1, C2, C7); evidence changes C3 (phenotype corrected) and C4 (genotype set changed); C5 (rule policy for intermediate or missing values revised); a register form for every type | `src/amrtrace/changes/differs/`, `tests/oracle/fixtures/`, `web/` |
| Review | Unverified label and review queue; Review Copilot; triage ranking of impacted cases (D-27, D-28) | `src/amrtrace/ledger/`, `src/amrtrace/copilot/`, `src/amrtrace/triage/`, `web/` |
| Access | Roles Analyst, Reviewer and Admin, with an Admin page for user accounts (D-26) | `src/amrtrace/api/`, `web/` |
| Exports | An Exports page for the existing as-of export (UC-5) | `web/` |
| Engine and research | Remaining dependency types (contradiction, composite, alternative-support); granularity ablation B3 (OD-8); release safety for baseline releases; response to panel comments (OD-9) | `src/amrtrace/deps/`, `src/amrtrace/ledger/`, `docs/design/` |
| Platform | Deployment of the D-22 database and the Iteration 2 build | `deploy/` |

Not in Iteration 2: a second organism, clinical claims, wet-lab validation, private patient data, authoring new mappings, and any use of generated text as evidence (Section 1.4 exclusions still hold).

### 16.2 Task board (Iteration 2)

**Priority:** Must = needed for the final evaluation; Should = planned, cut only with team agreement; Could = only if time remains. **Week** = target week: W1 27 Oct–2 Nov, W2 3–9 Nov, W3 10–16 Nov, W4 17–23 Nov, W5 24–30 Nov.

| ID | Task | Owner | Reviewer | Depends on | Priority | Week | Acceptance / evidence |
| -- | ---- | ----- | -------- | ---------- | -------- | ---- | --------------------- |
| A-17 | **Release safety:** a baseline release (R1 or a new full release) stays DRAFT until its dependency graph is stored and checked; only then is it PUBLISHED | Aabia | Insharah | none | Must | W1 | Failure test: a graph step that fails leaves the release DRAFT and nothing selectable against it; existing chain tests still pass |
| I-15 | **Mapping differ:** compares two mapping versions and lists added, retired and newly linked determinant-antibiotic pairs (C1, C2, C7) | Insharah | Aabia | none | Must | W1 | Registered without editing registry code; C1, C2 and C7 fixtures produce the same changed entities as the hand-declared events; genericity guard passes |
| Z-21 | **Exports page** for the existing as-of export (UC-5): choose a release, download JSON, show the snapshot hash | Zara | Aabia | none | Must | W1 | Export from the UI matches the API export byte for byte; web tests |
| I-16 | **Evidence change types C3 and C4:** typed events for a corrected phenotype and a changed genotype set, with differs over evidence versions and oracle fixtures (written by Insharah, not the selector author, D-10) | Insharah | Aabia | I-15 | Must | W1–W2 | Invalid events rejected; fixtures committed before the selector runs against them |
| A-12 | **Selector for evidence changes:** reverse reachability from changed AST and genotype evidence nodes, including declared derivatives | Aabia | Insharah | I-16 | Must | W2 | C3 and C4 oracle recall 100%; precision and reprocessing ratio reported; selective equals exhaustive |
| I-18 | **Unverified label and review queue:** a case whose label was changed by interpretation (`labels_changed` > 0) and has no review on its current published state is UNVERIFIED; reviewers confirm or correct it with the existing append-only reviews | Insharah | Zara | none | Must | W2 | API returns the verification status and a queue; confirming or correcting appends a review and never edits a state; tests for both paths |
| Z-16 | **Register forms for every change type** in Change Events, with the API validation errors shown next to the field | Zara | Aabia | I-15, I-16 | Must | W2–W3 | Each type registers end to end from the UI; web tests cover each form; a rejected event shows the 422 reason |
| A-13 | **Change Detection Engine, part 1:** the watcher registry and the NCBI Pathogen Detection snapshot watcher (download, manifest and hash check, compare through the registered differs, draft events). Runs on demand ("check now") and optionally on a schedule | Aabia | Zara | I-15, I-16 | Must | W2–W3 | Replay test on two stored snapshots drafts the expected events and nothing else; a failed pull drafts nothing; no engine package changed |
| Z-17 | **Review queue page** with the unverified badge in the explorer and the dossier | Zara | Insharah | I-18 | Must | W3 | Queue filters by drug and state; confirm and correct work end to end; web tests |
| A-18 | **Change Detection Engine, part 2:** AMRFinderPlus software and database watcher (drafts tool-version and mapping events) and breakpoint-standard watcher (raises an alert for a new edition; a person enters the licensed table and the existing interpretation differ drafts the event) | Aabia | Insharah | A-13 | Must | W3 | A new tool or database version drafts the expected events; a new edition raises an alert; loading its table drafts the expected interpretation event |
| I-19 | **Review Copilot:** a plain-language summary of why a case changed, built only from the stored diff, dependency subgraph and evidence; templates first, then an optional language-model layer (D-27); shown in the dossier, labelled as generated, stored apart from evidence | Insharah | Aabia | I-18 | Must | W3–W4 | Test proves the copilot output is never read by the evaluator, selector or release gate (rule 9); every sentence links back to a stored record; works with no network (templates) |
| Z-18 | **Roles and Admin page:** Analyst, Reviewer and Admin (D-26); accounts created by an admin script; the Admin page lists users and their roles. The acting user is stored on every change, run and review | Zara | Insharah | Z-16, Z-17 | Must | W3–W4 | Write endpoints return 403 for the wrong role; tests per role; no secrets in the repo (rule 10) |
| A-14 | **Triage ranking:** a fixed, documented ordering of an impact set for review (newly discordant, then state changed, then label changed, then re-verified; ties by case ID) with the reason shown (D-28) | Aabia | Insharah | I-18 | Must | W4 | Same inputs give the same order; reason shown per case; API sort option and UI column |
| A-16 | **Granularity ablation (B3, OD-8):** coarse dependency models (rule without region, whole table, snapshot), selectable only for the measurement, compared with the fine graph | Aabia | Insharah | A-12 | Must | W4 | `docs/design/ablation.md` with selected counts, precision and reprocessing for CLSI-REAL, VET01S, C2, C6 and C7 under both models |
| G-09 | **Panel comments (OD-9):** visual components (a state-transition chart across releases and an impact overview) and a note on the research contribution through data categorisation and link discovery | Zara (visuals), Aabia (note) | Insharah | A-16 | Must | W4–W5 | Visuals on the dashboard and dossier; note in `docs/design/`; panel-actions table updated |
| A-15 | **Remaining dependency types:** contradiction, composite and alternative-support materialised and followed by the selector | Aabia | Insharah | A-12 | Should | W5 | Synthetic fixtures for each type pass with recall 100%; `docs/design/graph_design.md` updated. If cut, stated as a limitation |
| I-17 | **C5 rule policy revised** (intermediate or missing values): typed event, differ and oracle fixture | Insharah | Aabia | I-16 | Should | W5 | Fixture passes with recall 100%; selective equals exhaustive |
| I-20 | **Evidence version loading:** load a later snapshot's new and edited evidence rows as a new version, and re-evaluate AST_CORRECTED and GENOTYPE_CHANGED changes with the rows the change names (D-30); the command line and the API runner both read the evidence in force | Insharah | Aabia | A-12, A-13 | Must | W3 | Drafted changes between two snapshots are applied, re-evaluated and compared with an exhaustive run over the evidence in force: selective equals exhaustive, recall 100%; a draft that adds a row can be applied once its snapshot is loaded |
| Z-20 | **Deployment refresh:** the D-22 database and the Iteration 2 build on the deployed instance; date decided by the team | Zara | Aabia | Z-18 | Could | W5 | Deployed health checks pass; demo case opens on the deployed instance |
| G-11 | **Iteration 2 close-out:** tag, clean CI run, demo rehearsal, report and milestone updates | Insharah | Zara | all Must tasks | Must | W5 | Tag exists; rehearsal checklist done by all three; report and `docs/milestones.md` updated |

### 16.3 Execution order (Iteration 2)

Iteration 2 runs as **three parallel tracks** (D-24). Each member works through their own tasks in the order below; a task starts only when everything in its "Depends on" column is DONE. Cross-track dependencies are marked with an arrow. Review rotation and the PR rules in Section 8 still apply.

| Step | Track A: Aabia | Step | Track B: Insharah | Step | Track C: Zara |
| ---- | -------------- | ---- | ----------------- | ---- | ------------- |
| 48 | A-17 Release safety | 54 | I-15 Mapping differ | 59 | Z-21 Exports page |
| 49 | A-12 Selector for evidence changes (← I-16) | 55 | I-16 Evidence change types C3, C4 | 60 | Z-16 Register forms (← I-15, I-16) |
| 50 | A-13 Detection engine, part 1 (← I-15, I-16) | 56 | I-18 Unverified label and queue | 61 | Z-17 Review queue page (← I-18) |
| 51 | A-18 Detection engine, part 2 | 57 | I-19 Review Copilot | 62 | Z-18 Roles and Admin page |
| 52 | A-14 Triage ranking (← I-18) | 58 | I-17 C5 rule policy revised | 63 | G-09 Visual components (← A-16) |
| 53 | A-16 Ablation, then G-09 note, then A-15 | 58a | I-20 Evidence version loading (← A-12, A-13) | 64 | Z-20 Deployment refresh |
| | | | | 65 | G-11 Iteration 2 close-out (all three; driver Insharah) |

### 16.4 Live status (Iteration 2; update in every PR)

| Step | Task | Driver | Status | PR / evidence | Notes |
| ---- | ---- | ------ | ------ | ------------- | ----- |
| - | UI redesign (prototype look, Dashboard, Case Explorer) | Aabia | DONE | PR #120 | Post-mid work merged 2026-10-24; `GET /summary` and paging on `/cases` added |
| - | I-07c Independent re-run of the D-22 oracles | Insharah | DONE | PR #121 | Re-run of `build_d22_oracles.py` matched (5,556 / 112); `independent_rerun` set to done |
| 48 | A-17 | Aabia | DONE | PR #142 (closes #123) | The baseline loader stores R1 as a draft; `materialize_baseline` publishes it only after the graph is stored and checked, in one transaction. `make_fixture.py load-db` now builds the R1 graph too. 6 new tests in `tests/integration/test_materialize_baseline.py` |
| 49 | A-12 | Aabia | DONE | PR #152 (merged 2026-11-09) | Selector: a new evidence row has no stored edge, so its cases are found through the row itself (`evidence_owner`): a new AST row selects the case of its isolate and drug, a new genotype row every case of its isolate; an unstored new row stops the selection with `UnplacedEvidence` (the drafts API answers 422 `evidence_not_loaded`). C3-ADDED and C4-ADDED oracle fixtures pass. ADR-004 Amendment 4 |
| 50 | A-13 | Aabia | DONE | Part 1: PR #151; part 2: PR #155 (closes #130); both merged 2026-11-09 | `src/amrtrace/monitor/`: watcher registry, SHA-256 snapshot check, AST, genotype and mapping watchers (rows matched by stable keys, because V1 AST and summary ids include the snapshot id), `change_draft` table (migration 0010, PENDING -> APPLIED/DISMISSED only), `python -m amrtrace.monitor.check`, `/drafts` API. Part 2: the September extraction and curation code moved unchanged to `pipeline/ncbi_v1/`; `scripts/build_monitor_snapshot.py` reruns it for a later snapshot (query hashes checked against V1, CURATION_RULES_V1, new snapshot id, V1 cohort kept, evidence only) into `data/snapshots/<id>/`; tested on fake pulls without BigQuery. First real V2 (2026-11-09): 1,046 AST phenotype corrections in 137 isolates and 6 isolates re-run with a newer AMRFinderPlus database drafted, nothing else. Design: `docs/design/change_detection.md` |
| 51 | A-18 | Aabia | DONE | A-18 PR (closes #132) | Snapshot watcher `amrfinderplus`: isolates moved to new software draft one `EVALUATOR_VERSION` change (version level, D-05). Source check `python -m amrtrace.monitor.source_check` reads `data/sources/standards_catalogue.yaml` and `amrfinderplus_releases.yaml` (`--fetch` updates them from the CLSI product pages and NCBI): an edition newer than the table in force with no table raises an alert; a stored newer table drafts `INTERPRETATION_VERSION` with the existing differ; a database the mapping does not cover (published or in a snapshot) and newer software raise alerts. Mapping events are not drafted: building rules for a new database is not automated, so it is an alert. Migration 0011 `source_alert`, `GET /alerts`, `POST /alerts/{id}/acknowledge`. First real run (D-22 database): alert CLSI M100 Ed36; the Breakpoint Reference shows Ed34 to Ed36 change none of the five panel drugs, so `clsi_m100_ed36_vet01s_ed7.yaml` (Ed33 values) was entered and the check now reports it as the same as the table in force, drafting nothing. `--fetch`: NCBI database 2026-10-29.1 is not covered by the mapping (alert; no isolate uses it yet) |
| 52 | A-14 | Aabia | DONE | PR #153 (merged 2026-11-09) | `triage/`: `classify` gives each state a tier (newly discordant, state changed, label changed, re-verified) and a reason from its previous state; `GET /review-queue?sort=triage` and `GET /releases/{id}/triage`; Priority column and sort in the review queue page. `docs/design/triage.md` |
| 53 | A-16, G-09 note, A-15 | Aabia | IN-REVIEW | A-16: PR #154 (closes #136, merged); G-09 note PR; A-15 PR (this one) | A-16: `deps/granularity.py` selects one change at four levels (fine, rule without region, whole table, snapshot B3); the selector gained `as_of` (read the graph as it stood at an earlier published release) and `use_region`. `scripts/ablation.py --scratch` / `--real`; results in `docs/design/ablation.md`. Recall 100% at every level. Synthetic fixtures: 31 / 38 / 55 / 66 of 66 cases selected. Real D-22 (41,858 cases): CLSI-REAL 116 / 5,705 / 39,323 / 41,858; VET01S 5,556 / 5,556 / 39,323 / 41,858. G-09 note: `docs/design/research_contribution.md` (data categorisation and link discovery, with the real-data evidence). A-15 (Should): the genotype policy may return its support groups; the evaluator records contradiction, composite and alternative-support rows in `support_structure` (migration 0012), outside the hash and the equivalence comparison; the selector predicts each selected case's `expected_effect` (`support_may_fall`, `conflict_may_resolve`, `alternative_support_holds`) and never selects fewer cases, because a case whose state holds still has a changed explanation. Oracle fixtures may now declare `support` rows and `expected_effects`; the three A-15 fixtures are for Insharah to write (D-10) |
| 54 | I-15 | Insharah | DONE | PR #143 (closes #124) | `changes/differs/mapping.py`: one differ class registered for MAPPING_ADDED and MAPPING_RETIRED through `register_default_differs` (registry code unchanged). Rules are matched by `mapping_rule_id`; each added, retired or edited rule is one `mapping_rule` entity, and `compare()` also lists newly linked pairs (no rule for the pair in the old version). C1, C2 and C7 give exactly the hand-declared entities, and the service derives them with the selection still meeting the oracle (`tests/oracle/test_mapping_differ_fixtures.py`); 12 unit tests in `tests/unit/test_mapping_differ.py`; genericity guard passes. No database loader for mapping versions yet: the A-13 watcher builds the two sets from snapshots |
| 55 | I-16 | Insharah | DONE | PR #144 (Closes #126) | `changes/differs/evidence.py`: one differ class for evidence versions, registered for AST_CORRECTED (`ast_evidence` rows) and GENOTYPE_CHANGED (`genotype_evidence` rows) through `register_default_differs`. Rows are matched by id; each added, removed or edited row is one entity, `changed_region` always null; `compare()` also names the changed fields. Invalid events are rejected: a differ may now add its own entity checks (`validate_entities`, called generically by `validate_shape`), and the evidence types accept only rows of their own node type, at the event's versions, with no region. Four oracle fixtures (C3, C3-ADDED, C4, C4-ADDED) committed before the differ and before A-12: C3 and C4 pass with today's selector; C3-ADDED and C4-ADDED (a row no edge points at yet) are marked pending until A-12 (strict xfail). `tests/oracle/world.py` can now put several cases on one isolate and store evidence rows. Tests: `tests/unit/test_evidence_differ.py`, `tests/oracle/test_evidence_differ_fixtures.py`; genericity guard passes. No database loader for evidence versions yet: the A-13 watcher builds the sets from snapshots |
| 56 | I-18 | Insharah | DONE | PR #146 (Closes #128) | `ledger/verification.py`: a case is UNVERIFIED when its current published state has `labels_changed` > 0 and no review of that state (D-28); the latest review of the current state gives CONFIRMED, CORRECTED or MARKED_UNRESOLVED, otherwise NOT_REQUIRED. A review never carries over to a newer state, and draft releases never count. Read only: confirming or correcting uses the existing append-only `POST /cases/{case_id}/review`. API: `GET /cases/{case_id}/review-status`, `GET /review-queue` (drug and state filters, paging with a total), and `review_status` on `GET /cases` and the dossier for the Z-17 badge. Queue order is by case ID until A-14 ranks it. Tests: `tests/unit/test_review_status.py`, `tests/integration/test_review_queue.py`, `tests/integration/test_api_review_queue.py` (both paths: a review is appended and every `case_state` row is unchanged) |
| 57 | I-19 | Insharah | DONE | PR #163 (closes #133), merged 2026-11-10 | `copilot/`: template sentences (`COPILOT_TEMPLATES_V1`) built only from the stored before/after diff, dependency records, evidence rows, change event and review status; every sentence names the stored records it came from. An optional model (local Ollama, then Groq from `.env`) may only reword, sentence by sentence, and a reworded sentence that loses or adds an identifier or number falls back to its template (D-27). `GET`/`POST /cases/{id}/copilot`, labelled as generated; stored in `copilot_summary` (migration 0015, append-only; renumbered from 0014 after Z-18); `POST` needs a signed-in Reviewer or Admin (Z-18), apart from evidence. Dossier card "Review Copilot (generated)". Rule 9 tests: no engine package imports the copilot; the chain still passes with poisoned summaries stored and their table hidden; every source exists; templates run with the network off. `docs/design/review_copilot.md` |
| 58 | I-17 | Insharah | DONE | PR #147 (Closes #139) | Should. `changes/differs/policy.py`: a rule policy version is a set of rules, one per (policy, value), each a `policy_rule` node keyed `<policy_id>|<value>` (rule-level, D-05). The differ, registered for RULE_POLICY_REVISED through `register_default_differs`, gives one entity per added, removed or changed rule; `validate_entities` checks policy_rule entities (event versions, no region, key shape) and leaves other declared node types to the generic checks. C5 fixture (`c5_rule_policy_revised.yaml`) committed before the differ (D-10) and passes with recall 100%. `tests/integration/test_rule_policy_reevaluation.py` runs the real selector, re-evaluation, exhaustive comparison and gate: selective equals exhaustive on all three axes, recall and precision 1.0, release PUBLISHED; a selector that misses a case is BLOCKED. Known limitation (D-29, 2026-11-09): the evaluator does not record per-value policy_rule edges, so a real C5 change is declared on the case_rule_version node and selects every case (tested: still sound and equal to exhaustive, precision lower). The end-to-end test supplies the policy around the evaluator to show what fine-grained edges would give; adding them is future work and needs every stored release graph rebuilt |
| 58a | I-20 | Insharah | DONE | PR #162, merged 2026-11-10 | Migration 0013: AST `source_row_id` and genotype signature are unique per snapshot. `python -m amrtrace.ingest.load_evidence_version --old <snapshot> --new <snapshot>` stores only the new and edited rows of the new snapshot, matched with the snapshot check's stable keys; `ingest/evidence_in_force.py` applies the evidence changes a release lists (`evidence_changes` in its version vector, D-30) to the frozen rows. `reevaluate_change` and `compare_change` now take AST_CORRECTED and GENOTYPE_CHANGED changes, and the API runner (`POST /changes/{id}/reevaluate`) reads the evidence in force from the database. Interpretation changes and the interpretation release also read it, so a later edition never undoes a corrected phenotype. Mini-cohort V1 to V2 test: 4 AST edits and 1 removed plus 1 added detailed row, selective equals exhaustive through both paths |
| 59 | Z-21 | Zara | DONE | PR #148 (Closes #125) | Published-release Exports UI with SHA-256 verified JSON, release-specific hash downloads, and frontend/API tests. Browser JSON exports for R1-R4 matched API byte for byte; automated regression passed (957 tests before final cleanup). Manual mobile/offline/interaction QA deferred. |
| 60 | Z-16 | Zara | DONE | PR #149 (Closes #129) | Seven registered change types via read-only `GET /changes/types`; existing Change Events page now has a type selector and repeatable affected-entity inputs, supported interpretation-version derivation, manual declarations for other types, and field-specific `422`/`409` feedback. CI on PR #149: web 75 passed, unit 477 passed, integration 438 passed (5 deselected), oracle 62 passed (2 skipped, 4 expected failures), mini-cohort E2E 2 passed; Ruff, genericity, and Docker jobs passed. Manual browser interaction QA not yet verified. |
| 61 | Z-17 | Zara | DONE | PR #150 (Closes #131) | `web/`: Review Queue page backed by I-18 `GET /review-queue` (drug/state filters, total-based pagination), current-state recheck before review, append-only `POST /cases/{id}/review` with explicit `state_id` and CORRECT state code, status badges in Explorer and Dossier, and badge refresh after dossier review. Tests: eight focused queue-helper tests plus API, route and static regression cases; separate isolated Chromium QA passed all queue filter, CONFIRM/CORRECT, refresh and mobile checks; full 103-case Node frontend suite passed. PR #150 merged 2026-11-09. |
| 62 | Z-18 | Zara | DONE | PR #159 (Closes #134), merged 2026-11-10 after review | Identity migration 0014 (after source alerts 0011, support structure 0012 and evidence versions 0013; renumbered from 0013 when latest main with I-20 was merged into the branch), authenticated Analyst/Reviewer/Admin workflows, Admin directory and actor attribution. A-18 alert acknowledgements require Admin and record session identity. Current-main local verification: 1,299 passed, 10 documented skips, 0 failed (PostgreSQL, unit, integration, oracle, E2E, web); Ruff, genericity and both Docker builds passed. PR #159 was merged after review; production migration/secure-cookie preflight remains a separate deployment gate. No production rollout was authorized by this PR |
| 63 | G-09 visuals | Zara | TODO | | |
| 64 | Z-20 | Zara | TODO | | Could |
| 65 | G-11 | Insharah | TODO | | |
| R01 | I-21 | Insharah | DONE | PR #193 (Closes #164), merged 2026-11-15 | R01 review follow-up (AMR-001/021, rule 5). One publication guard: `ledger/publication.py` `check_publication`, called by `publish_release`, refuses a release that names a triggering change unless the latest stored comparison of that release by that change passed (`PublicationRefused`). The engine, the `reevaluate_change` command and `POST /changes/{id}/reevaluate` now always leave the release a DRAFT; only the gate after a stored, passing comparison publishes it. `--hold` is accepted but no longer needed. Tests: `tests/integration/test_publication_guard.py` (missing, other release, other change, failed, latest decides, passing), engine refusal in `test_reeval_engine.py`, API selective-only and ungated runs in `test_api_reevaluation.py`; the three A-19 negative cases for the API, CLI and engine default (`tests/integration/test_publication_negative_cases.py`) now pass and their xfail markers are removed; older tests that published directly now gate through a stored comparison |
| R01 | I-23 | Insharah | DONE | PR #194 (Closes #166), merged 2026-11-15 | R01 review follow-up (AMR-012, T25, SRF03). The gate trusts the stored report, not the object it is handed. The comparator stores a `binding` in the report (the release's states, newest state id, dependency and applicability rows, the published releases it was compared against, and the versions); `check_publication` refuses unless the newest stored report names the COMPLETE selective and exhaustive runs of this change for this release, the release still matches the binding, and the versions agree. `gate_release` refuses a passing report that is not the stored, newest row for its release (`ReportNotBound`); a failing report may still block. No migration. Tests: wrong release, another selective run, a failing report altered to pass, never stored, stale (newer report, release changed after comparison, older release published later), other versions, stored without binding, and a correctly bound report publishes (`test_reeval_compare.py`, `test_publication_guard.py`); the two A-19 I-23 negative cases now pass and their xfail markers are removed |
| R01 | I-24 | Insharah | DONE | PR #196 (Closes #167), merged 2026-11-15 | Review Copilot chat panel (extends I-19). The dossier's Review Copilot card gains an "Ask about this case" box that calls `POST /cases/{case_id}/copilot/chat` (I-25) and shows each answer sentence with the records it cites; the generated caption is always shown with an answer and cannot be switched off by the response; the mode is shown in plain words; "Save answer" (`POST .../copilot/chat/saved`) is enabled only for a Reviewer or Admin. Logic in `web/copilot.mjs`, client calls in `web/api.mjs`. Tests: `web/tests/copilot_chat.test.mjs` against a stub of the agreed shape (answer with sources, caption always shown, mode text, empty, records-only and error responses, question limits, both routes); checked against the real endpoint in a browser at desktop and phone widths |
| R01 | I-25 | Insharah | DONE | PR #195 (Closes #168), merged 2026-11-15 | Review Copilot chat backend (extends I-19, D-27, rule 9). `copilot/chat.py` retrieves only the case's stored records (before/after comparison, current dependency subgraph, the evidence it reads, the change event, review status) as template sentences that name their records. `POST /cases/{case_id}/copilot/chat` (read-only) answers in the agreed I-24/I-25 shape: a question on a known topic gets the template sentences (a model may reword them under the I-19 fact check: mode `local`/`hosted`, else `template`); any other question goes to the model with the numbered records, keeping only sentences that cite existing records and name nothing those records do not hold; with no model, `records_only` returns the records. `POST .../copilot/chat/saved` (Reviewer or Admin) answers again on the server and stores it in `copilot_chat_answer` (migration 0016, append-only). Tests: `tests/integration/test_copilot_chat.py` (sources exist, asking writes nothing, no network, rewording and grounding checks, rule 9 with saved answers poisoned and their table hidden, the HTTP contract, Reviewer/Admin saving) |
| R01 | Z-26 | Zara | TODO | Issue #179 | Fresh peer reproduction on the final build (T26); after I-21, I-23 and Z-22. |
| R01 | G-12 | Zara | TODO | Issue #180 | Current diagrams, faculty recheck, and report and poster owners (T38, T40). |
| R01 | G-13 | Aabia, Insharah, Zara | TODO | Issue #181 | Assistance and ownership evidence, own workbook entries, and personal API keys (T27, SRF10). |
| R01 | G-14 | Aabia | DONE | G-14 PR (Closes #174); workbook updated 2026-11-16 | Workbook sections 1 to 3 and SR01 corrections (SRF15, SRF16). In the shared workbook: 2B rows E54 to E58 (R21 publication guard, R22 real NCBI V2 evidence changes R6 and R7, R23 declared entities, R19 copilot, R12 V3 snapshot and source check), with the requirement references filled; 1A commit 2d87c10 and the mid report version on record; 1B range R1 to R23; 2F publication, cost and real-data lines; T19 traced on the D-22 database; T38 owners; E36 figure; 4A importer checks; the 10 Nov 2026 Supervision record. Left for others: Section 3 items (2) (Zara) and (4) (no owner yet); E57 test counts (Insharah); the template task row in 2A is kept. |
| R01 | Z-23 | Zara | DONE | PR #182 (Closes #176), merged 2026-11-14; CI passed | CLI prints trusted validation reasons for invalid username, password length/control characters, and password mismatch; DB diagnostics remain redacted. 11 focused local tests passed with an isolated psycopg stub; full GitHub CI passed before merge. |
| R01 | I-22 | Insharah | DONE | PR #183 (Closes #165), merged 2026-11-14 | R01 review follow-up (T24, T39, D-10). Five fixtures in `tests/oracle/fixtures/independent/`, written from the requirement texts and committed (stamped on cef3129) before the runner and before any selector output on them was seen; each states its derivation. A-20: an omitted entity in a declared mapping change (the omitted added and retired rules' cases must be found, or the declaration refused naming them) and a same-id mapping pair edit (the newly applicable case ED_B must be found, or the edit refused); both fail on main and are marked pending A-20 (#170) in a separate commit. A-15: alternative support, composite support and contradiction with the expected effect of each selected case, checked in their own test apart from selection; all pass on main. Runner: `tests/oracle/test_independent_cases.py` |
| R01 | Z-22 | Zara | DONE | PR #184 (Closes #175), merged 2026-11-14 after Aabia approval; CI 8/8 passed | Release-bound dossier and comparison reads, exact-byte JSON export SHA-256 and release response identity, 422 refusal messages and regression checks. Full GitHub CI passed and Aabia approved before merge; non-blocking identity-query and real-DB test follow-ups tracked separately. |
| R01 | A-24 | Aabia | DONE | PR #192 (Closes #178), merged 2026-11-14 | R01 review follow-up (AMR-010, T30). `scripts/workflow_cost.py` reports every stage of the gated workflow for a stored change, read-only: recorded `reeval_run` spans for selective and exhaustive re-evaluation, re-measured selection and publication. D-22 database (Aabia's laptop): CHG-VET01S-ED7 71.4 s (selection 0.19, selective 26.6, exhaustive and comparison 44.7, publication 0.003); CHG-CLSI-ED33 43.9 s (0.37, 1.77, 41.8, 0.004). The exhaustive check is 63% and 95% of the totals, so with the gate on every release the selective path saves no time end to end; the 361-fold figure is a case-count reduction, not a speedup. Results and limits in `docs/design/selector_performance.md`; 4 tests in `tests/integration/test_workflow_cost.py`. |
| R01 | A-22 | Aabia | DONE | PR #190 (Closes #172), merged 2026-11-14 | R01 review follow-up (AMR-010, AMR-018, T29, T30, SR01 correction 6). Section 7.1 names the sets behind every metric (current, selected, required, allowed, affected, state changed) and the two precisions: CLSI Ed33 is 100% by any change and 96.6% (112 / 116) against the oracle; original results kept. Section 7.2 reads the reprocessing target per scenario: below 5% applies to changes inside existing rules (Ed33: 0.28%), not to a change that adds rules for a whole group (VET01S needs 13.27%); recorded for confirmation in the next supervision record (SRF05). Section 7.3 bounds the 361-fold figure as a case-count reduction, using A-24's measured cost. `docs/design/ablation.md` and `research_contribution.md` updated to match; the research note now compares narrowly with the closest frozen-snapshot study, does not claim the field lacks versioned history (DVC), and states what case-level tracking adds and its tested limits. |
| R01 | A-21 | Aabia | DONE | PR #189 (Closes #171), merged 2026-11-14 | R01 review follow-up (AMR-005, T19). `docs/adr/ADR-005-host-and-not-defined-policy.md` records the D-21 and D-22 interpretation policy in one place: which labels may be re-read, which table for which host, what an unrecorded or unknown host means, the label flag, the sources, and the limits. Explains R2's zero changes (a consistency check of the implementation, not a biological authority), R3's 5,556 of 41,858 (13.27%) and R4's 116 selected against 112 in the oracle. Includes the T19 applicability rationale (pair and rule-key keys, with a query to trace one case). Supervisor's written confirmation of AMR-005 is requested in the record's approval table. |
| R01 | A-20 | Aabia | DONE | PR #187 (Closes #170), merged 2026-11-14 | R01 review follow-up (AMR-009, AMR-024, T24, SRF02). The change service compares a declared change with the entities its differ finds between the two versions, when both versions can be read: an omission is refused (`UndeclaredEntities`, API 422) and names each missing entity; extra entities are kept (rule 6). Mapping versions are read from the rules stored under each `mapping_version` through the differ's own `load_version`; a version with nothing stored cannot be read, so the declaration stands as before. The selector now also looks up the current pair of an edited mapping rule in the applicability records, so a rule that keeps its id but links another pair finds its newly covered case. Insharah's I-22 fixtures `a20_omitted_entity` and `a20_same_id_pair_edit` pass, and their pending markers are removed; `tests/integration/test_declared_entities.py` adds 8 tests. Input contract in `docs/design/change_detection.md`. |
| R01 | A-19 | Aabia | DONE | PR #185 (Closes #169), merged 2026-11-14 | R01 review follow-up (AMR-001/021, T23, SRF01, SRF09). `tests/integration/test_publication_negative_cases.py`, written from the publication rule (D-08, D-09) before the I-21 fix: a selective-only API request with both flags explicit (`run_exhaustive=false`, `gate=false`), the engine default and the CLI default each publish on current main (strict xfail, pending I-21); a passing report that was never stored and one that names another change each publish through `gate_release` (strict xfail, pending I-23); a failed comparison blocks the release (passes). A request with only `run_exhaustive=false` is a 422 before any run, so it is kept as its own test and not used as the bypass case. `load_baseline_release` now defaults to `publish=False` (SRF09); ledger-only test worlds ask for `publish=True` explicitly. Interruption and retry: a load that fails half way keeps nothing and its retry is a DRAFT; a graph step that fails leaves the DRAFT with no rows, and the retry stores the graph and publishes. |
| R01 | A-23 | Aabia | DONE | PR #191 (Closes #173), merged 2026-11-14 | CLSI source and validation guide, phases A and B. `scripts/clsi_import.py` builds a draft interpretation table from a pinned local snapshot of the AMR R package's `clinical_breakpoints` data and compares it rule by rule with the active table: species row first, then the Enterobacterales group row; urinary-only rows left out; conflicting, missing, dose-dependent or wider-than-one-dilution rows refused; I derived from the dilution between S and R; the VET01S grey-row fallback applied per ADR-005; deterministic output; never writes to `data/interpretation/`. Source record `data/sources/amr_clinical_breakpoints.yaml` (commit 49a0f37, SHA-256, licence, reuse status, and the year-to-edition mapping, supported for human rows by three dated revisions); five specs in `data/sources/clsi_import/` hold no breakpoints. On the pinned snapshot all 100 rules of the five active tables match. No AMR-derived value is committed. 11 tests on synthetic data, including a corrupted-threshold canary. Note: `docs/design/clsi_import.md`. |
| R02 | A-25 | Aabia | IN-REVIEW | A-25 PR (closes #199) | R02 follow-up (AMR-009/023, T24, SRF21). `docs/design/operational_scope.md`: for each of the seven change types, whether it registers, has its entities worked out or checked, is drafted by the monitor, selects cases, and re-evaluates; interpretation, AST and genotype changes run through the API and the CLI, and mapping, rule-policy and evaluator-version changes are refused with 422 before anything is written. Limits of a declared change stated. Requirement status split into module and API; deployed status left to Z-27. `tests/integration/test_operational_scope.py` (9 tests) pins the run boundary to the code. A run path or a formal deferral for the other four types is a supervisor decision. |
| R02 | A-26 | Aabia | TODO | Issue #205 | R02 follow-up (AMR-005/025, T19, T39, SRF24). Source trail and verification for M100 Ed32, Ed33, Ed36 and VET01S Ed7; CLSI licensing document updated and sent to the supervisor; written source-use conditions pending. |
| R02 | A-27 | Aabia | IN-REVIEW | A-27 PR (closes #206) | R02 follow-up (AMR-010/018, T29, T30, SRF20, SRF25). Section 7.1 adds R6, R7 and R8 with named sets (no oracle fixture: affected set from the exhaustive comparison). Section 7.2 reads the below-5% target for evidence and rule-use changes (1.57%, 0.06%, 0.38%; met for every change inside existing rules). Section 7.3 states the cost of the agreed selective-only workflow (2.15 s against 41.77 s for CHG-CLSI-ED33; about 1.7 to 19 times less), with its limits. `selector_performance.md`, `research_contribution.md`, `ablation.md` and `selection_sufficiency.md` updated to match. |
| R02 | A-28 | Aabia | IN-REVIEW | A-28 PR (closes #200) | VET01S Ed7 Group D correction. `report_only` marker and one table-level `report_only_policy` (default unchanged), migration 0018; differ and selector see the marker (mutants M11, M12). D-31: option a (`not_defined`) in `CLSI_M100_ED36_VET01S_ED7_R1`, with cat gentamicin on the dogs row; horse noted in ADR-005 amendment 1 (no horse data). Run on D-22 2026-11-23: change `CHG_A28_GROUP_D`, release R8 SELECTIVE, 158 selected, 71 changed state; Admin audit 0 mismatches, 0 missed (`docs/design/d22_host_breakpoints.md`). |
| R02 | A-29 | Aabia | IN-REVIEW | A-29 PR (closes #201) | Supervisor decision 17 Nov 2026 (selective run alone may publish). Evidence that selection is sufficient: written argument, selector mutation testing, replay of the four real changes, selective-only timing, bounded conclusion. Done 23 Nov 2026: `docs/design/selection_sufficiency.md` (argument, assumptions, when to audit); `scripts/selector_mutants.py`, 10 of 10 mutants killed with and without unit tests (M3 gap closed in `tests/integration/test_selector.py`); stored comparisons for R3 to R7; selective-only workflow 1.6 to 26.8 s against 28.3 to 44.7 s exhaustive. |
| R02 | I-26 | Insharah | IN-REVIEW | I-26 PR (Closes #207) | R02 follow-up (SRF10, SRF22). Plan records: I-21 (#193), I-23 (#194), I-24 (#196) and I-25 (#195) set to DONE here and in `docs/milestones.md`; the section 14 header now points to 16.4 as the live status. Workbook cells (P23 publication modes, 1C T5R6 and 4A T20R3 V2 evidence boundary, E57 copilot test counts, own Section 4 entries for 10 to 16 Nov) are edited in the shared workbook, not in the repository. |
| R02 | I-27 | Insharah | IN-REVIEW | Issue #208 | Supervisor decision 17 Nov 2026. Selective-only publication is allowed and marked SELECTIVE ("selectively verified"); a passing exhaustive gate marks EXHAUSTIVE. Exhaustive run and gate are Admin-only (release_gate), also as a later audit (POST /releases/{id}/audit, compare_change --audit); failed audits show in the review queue. Migration 0017 adds release.verification_level and a BEFORE UPDATE trigger that refuses an unverified change publication at database level. Set-aside comparison is fail-closed for releases published before I-27. Design: docs/design/ledger_reeval.md. |
| R02 | I-28 | Insharah | IN-REVIEW | Issue #202 | Supervisor decision 17 Nov 2026. Seeded randomised change testing on the mini-cohort (tests/integration/randomised_changes.py): breakpoint edits, rule removed and added, mapping edits, AST corrections; each step publishes SELECTIVE and is compared with an exhaustive run. CI runs 16 trials and checks that a forgetful selector is caught. Recorded run 22 Nov 2026: seed 20261117, 300 trials, 437 steps, 0 misses. Design: docs/design/randomised_change_testing.md. |
| UX | I-29 | Insharah | IN-REVIEW | I-29 PR | Copilot redesign agreed with the team on 24 Nov 2026 (prototype review). Review Copilot narrative: a headline, a short story and code-found checks on top of the I-19 template sentences, which become a trace grouped by outcome, cause, versions, evidence, rules, lab results and review (`COPILOT_TEMPLATES_V2`). Every line cites trace sentences; a model may compose the headline and story, kept only when grounded (identifiers and numbers a subset of the cited sentences, no state-assigning words), else the code's narrative. Dossier card rebuilt: citation chips with a popover and page links, "worth a look" box, follow-up questions, collapsible trace. `copilot/narrative.py`, `docs/design/review_copilot.md`. |
| UX | I-30 | Insharah | IN-REVIEW | I-30 PR | Copilot redesign (24 Nov 2026). Generated text is kept once per set of inputs: `copilot_cache` (migration 0019) keyed by a SHA-256 fingerprint of the case, its two ledger states, the cited records, the comparison, the template, narrative and prompt versions and the models; the model is asked again only when an input changes, and a failed model answer is not kept. Reviewers and admins pin a summary or answer to the case (`copilot_pin`, append-only, holds its own copy). `POST /cases/{id}/copilot` (append on every press) is replaced by `POST`/`GET /cases/{id}/copilot/pins`; 0015 and 0016 become read-only history. Rule 9 test caches and pins false claims and hides both tables. `copilot/cache.py`. |
| UX | I-31 | Insharah | IN-REVIEW | I-31 PR | Copilot redesign (24 Nov 2026). Ask AMRTrace backend: `POST /copilot/ask` answers the latest question of a conversation (last 8 turns sent by the browser, server stateless) with the page in view as context. Records are looked up read-only before one model call (case records, named cases and changes, a change's reach per release, determinant symbols); each sentence must cite them and pass the I-29 grounding and no-state-assignment check, else code answers. Sources carry links to workbench pages; transition, table and determinant blocks are drawn by code. Answers are cached under a fingerprint (I-30) and pinnable by reviewers. `copilot/assistant.py`. |
| UX | I-32 | Insharah | IN-REVIEW | I-32 PR | Copilot redesign (24 Nov 2026). Ask AMRTrace on the page: a launcher on every page opens one panel that floats (draggable), docks beside the page (page reflows, choice remembered) or is a bottom sheet on phones. The page in view is a removable context chip; the conversation is kept in the tab and the last 8 turns go with each question. Answers show numbered citation chips with popovers linking to the record's page, transition/table/determinant blocks, sources, Copy and a reviewer-only Pin to case. Replaces the dossier's chat box; the Review Copilot's follow-up questions open the panel. `web/assistant.mjs`, `web/assistant_ui.mjs`. |
| R02 | Z-27 | Zara | IN-REVIEW | Issue #209 | R02 follow-up (SRF22, SRF23, T20, T22). Z-18 reviewer 1,290 versus separate PR-reported 1,299 passes and distinct SHAs reconciled with source caveat (2B E53); A-25 PR #217 head 3f7d760 8/8 CI linked in T10/T22/T26; T40 linked to G-12 #180; Z-24 PR #188 draft with post-A-28 RAW_046/cat provenance correction pending; Zara's Section 4 disclosure and provenance clarified. Last observed October Azure image is not a verified current deployed commit or date; read-only Z-20 VM check pending. |
| R02 | Z-28 | Zara | TODO | Issue #203 | R02 follow-up (final demo). Isolated demo environment: options note, one-command stack from pinned images with the mini-cohort, reset script, README, checked from scratch by Aabia; used for Z-26. |
| R02 | G-15 | Aabia, Insharah, Zara | TODO | Issue #204 | R02 follow-up (AMR-017/018, T38, Form 5). Report v2.0 in the committee LaTeX template, chapters by track; coordinator to be confirmed with the supervisor. |
