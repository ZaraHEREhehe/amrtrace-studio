# Live replay handoff

## What this branch adds

`feature/live-replay` adds an admin-only **Live replay** tab to AMRTrace Studio. It walks through the existing source detector, draft approval, dependency-based case selection, selective reevaluation, exhaustive comparison, case trace and report. The feature is off by default and appears only when `AMRTRACE_REPLAY_ENABLED=true`, which the replay stack sets for you; a normal development stack does not show it.

The branch is based on the latest `main` commit `2e03fb2` (2026-12-01). There is one app, at `http://localhost:8080/`. The replay stack serves it, so a normal development stack that also uses port 8080 must be stopped first (for example `docker compose down` in that stack).

## What “live” means in this demo

The detector runs fresh during the demonstration, and the replay writes new drafts, changes, selections, runs, releases, traces and reports into its isolated session database. However, the incoming historical rule table is a **pinned local file** in the repository. This demo does not poll an external standards website or fetch a newly published rule table over the network. Describe it as a live detector run against a prepared historical change; do not claim live upstream monitoring.

The frozen case evidence comes from local V1 files and is held constant during replay. Those files are not committed to this repository. `start.ps1` uses the `data` folder inside the clone when it has these files; otherwise set `AMRTRACE_DATA_DIR` in `deploy/replay/.env` to the folder that does. A teammate needs an authorized copy of the same dataset before baseline preparation will work. Required files include `manifest/sha256.txt` and `raw/analysis_v1/final_case_states_v1.parquet`.

## Isolation and ports

`deploy/replay/compose.yml` starts its own PostgreSQL volume, control database, prepared R1/R2 baseline database, API and web UI. The database has no host port. The web UI binds to `127.0.0.1:8080`. Each replay session gets its own database cloned from the verified baseline. The developer database of a normal stack is not used or modified by replay.

`deploy/replay/.env` is generated locally with random credentials and ignored by Git. Never commit it. The first Admin account is created separately using the password-prompting helper.

## The assistant's language model (optional)

The Ask AMRTrace assistant answers from stored records and fixed sentences. It needs no model. A model only rewords answers about a case, a change or a gene, and every sentence it writes must still cite stored records. The replay stack leaves it off unless `deploy/replay/.env` sets a key. To turn it on, add a line `GROQ_API_KEY=<your key>` to that file (it is ignored by Git, so the key stays on your machine), then run `deploy/replay/start.ps1` again. With a key set, the text of the stored records the answer uses is sent to Groq. Remove the line and run `start.ps1` again to turn it off. Questions that only ask what a word means, such as "what is an isolate?", are answered from a fixed glossary and never go to a model.

## Prepare and start

1. Start Docker Desktop and confirm the authorized V1 data directory has the two required files above.
2. From the repository root, run `deploy/replay/start.ps1` (Windows PowerShell 5.1 or PowerShell 7). It creates the local `.env` if needed, builds the images, migrates the control database, and prepares the R1/R2 baseline. This preparation is not part of the timed demonstration and can take several minutes on first run.
3. Create an Admin account:

   ```powershell
   .\deploy\replay\create-admin.ps1 -Username <admin-name>
   ```

4. Open `http://localhost:8080/`, sign in, choose **Live replay**, and prepare a fresh session before starting the five-minute story.
5. Stop the isolated services with `deploy/replay/stop.ps1`. It preserves the database volume and saved replay history.

## Keeping the demo going

The replay session lives on the server, so a run carries on while you visit other pages. When you open **Live replay** again, the page returns to the same session at the stage you left, or at the stage an operation finished on while you were away, and shows the final results of that stage. The browser remembers the session id, so a reload does the same. **Prepare fresh replay** is a separate button next to the session id. It asks for a second click, starts a new isolated session, and leaves the earlier one saved on the server.

## Demo scenario and flow

The scenario compares the published `CLSI_M100_ED32` baseline with the pinned historical `CLSI_M100_ED32_VET01S_ED7` table, using the frozen V1 evidence. The source table’s SHA-256 is shown in the app. It is an archived veterinary-policy scenario, not a statement about current clinical guidance.

1. **Inputs:** point out the frozen evidence, published baseline rules and pinned incoming table. The accordion details expose actual stored rows and provenance, but they are supporting detail rather than the opening explanation.
2. **Detect:** click **Check source changes**. The existing standards watcher runs against the session’s baseline and the pinned incoming file and stores a new draft.
3. **Select:** click **Approve draft and select cases**. The authenticated actor approves the draft; the existing selector uses stored dependency/applicability records and records why cases were selected.
4. **Run & verify:** click **Run and verify**. The app reevaluates the selected cohort, recomputes the full cohort, compares state, uncertainty and dependencies, then applies the exhaustive release gate. This is a background operation; the displayed phase changes while it runs.
5. **Trace:** inspect a changed case and its recorded dependency lineage.
6. **Report:** show the saved record IDs, measured counts, verification and downloadable JSON evidence report.

Back buttons and stage navigation revisit prior views; they do not undo database records or repeat operations. Prepare a new session for a second run.

## Observed result from the laptop run

The completed run used **41,858 cases**. The watcher found **18 introduced rules**; dependency selection chose **5,556 cases (13.27%)**; **2,679 final states changed**. The exhaustive verification passed all three axes—state, uncertainty and dependency—across all 41,858 cases, with **zero mismatches and zero missed cases**. The selective and exhaustive evaluation took about **70 seconds**; session creation through the completed report took about **4 minutes 10 seconds** with the baseline already prepared.

These are observed results from the prepared laptop dataset, not constants to display or promise for another dataset. The baseline remains separate from the per-session published release.

## Handoff: remaining work before the CS panel

The workflow uses real inputs and existing detector/evaluation services, but the current Inputs screen can still look like unrelated technical data. The user specifically flagged the collapsed rows and raw IDs (for example, “AST evidence row” and “Baseline provenance stamp”) as hard to explain and visually unconvincing. Improve the first view so evaluators can follow a clear lineage—source snapshot → stored evidence → baseline rule → affected case—using a small, human-readable example and meaningful counts. Keep the raw rows available as drill-down evidence rather than making them the main story.

The source-acquisition boundary also needs a deliberate decision. If the panel requires an actual upstream fetch, implement and rehearse that acquisition safely; this branch currently runs detection on a prepared local historical table. Do not present the current button as fetching from the internet.

Before claiming panel-ready, have another teammate:

- obtain the authorized dataset and follow the setup from a clean checkout;
- verify the five-minute core flow on that machine and record its timing;
- improve the Inputs presentation and make the detector’s live phases/results obvious;
- rehearse backtracking and show a changed case plus an unchanged selected case;
- confirm report export and that the real data on the normal pages stays unaffected after a replay run.

The baseline preparation can take longer than the demonstration, so prepare it beforehand. The evaluation itself was measured at about 70 seconds on Zara’s laptop; leave time for explanation and UI latency.

## One application: real data, with Live replay in Admin

There is a single application at http://localhost:8080/. Its dashboard, case explorer, dossiers, dependency views and accounts use the application database `amrtrace`, which `restore-real-data.ps1` fills from a dump of the real data (all published releases). Live replay sits under Administration and is visible to administrators only.

Live replay never touches the application data. Each session clones a prepared baseline (R1 and R2) into its own database `amrtrace_rp_<id>` and works there, so a run only changes that copy. The only thing replay adds to `amrtrace` is one small table that lists replay sessions. Every line in the Live activity feed is recorded from a real request or a real run phase, with its real time.

The source step reads an archived, pinned rule table and checks its SHA-256. It is labelled as archived on purpose; it is not presented as a live download.

Everything runs inside the isolated replay Postgres container, so the developer database is not touched. Restore the real data once after the first `start.ps1`:

```powershell
.\deploy\replay\restore-real-data.ps1 -Dump <path to the dump file>
```

## Reviewing on another machine

Live replay shows up only in the replay stack. The normal development stack does not have it, and its sidebar never lists it. Opening `/replay` there gives a message that Live replay is not available on that server.

1. Pull the branch and start Docker Desktop.
2. Put the authorized dataset in the `data` folder of the clone. It needs `manifest/sha256.txt` and `raw/analysis_v1/final_case_states_v1.parquet`. Ask Zara for a copy.
3. Run `.\deploy\replay\start.ps1`. The first run builds everything and prepares the baseline, which takes a few minutes.
4. Create your own Admin account: `.\deploy\replay\create-admin.ps1 -Username <your name>`. It asks for a password.
5. Open http://localhost:8080/ , sign in, and open Live replay under Administration.
6. Optional: for real data on the normal pages, ask Zara for the dump and run `.\deploy\replay\restore-real-data.ps1 -Dump <path>`. The restore replaces the accounts, so run `create-admin.ps1` again afterwards.

If a request to prepare a replay fails with a 504 page or "API returned invalid JSON", the web container is older than this change: rebuild it with `docker compose -p amrtrace-live-replay -f deploy/replay/compose.yml --env-file deploy/replay/.env up -d --build web`.

Without the dump, the normal pages are empty, but Live replay still works because it uses its own baseline.
