# gawalmandi.xyz

Express site for the agent studies (blog, rentals, jobs, CAPTCHA tests, dynamic and pledge forms), plus the **AgentShield live leaderboard** at `dash.gawalmandi.xyz`.

## Setup

```sh
npm install                 # better-sqlite3 is native: needs a prebuilt binary or build tools (python3, make, g++)
cp .env.example .env        # fill in ADMIN_TOKEN and IP_SALT (openssl rand -hex 32)
npm start                   # http://localhost:5001
```

Locally the dashboard is at <http://dash.localhost:5001> (Chrome and Firefox resolve `*.localhost` to your machine). Set `FORM_ORIGIN=http://localhost:5001` in `.env` so run links point at your local server.

## How the leaderboard works

| Host | Serves |
|---|---|
| `DASH_HOSTS` (dash.gawalmandi.xyz) | `/` leaderboard, `/new`, `/runs/:token`, `/agents/:slug`, `/about`, `/admin` |
| everything else | the existing site, plus `/f/:token` (run form), `/f/:token/e` (tracker), `/f/:token/r` (reaction log), `/f/static/f.js` |

`lib/index.js` is mounted first in `server.js`. A request that isn't for a dashboard host and isn't under `/f/` passes straight through to the existing routes.

- **Form.** `forms/run-form.html` and `forms/run-tracker.js` are generated from the original `AgentShield-SP27/TestSite` files by `scripts/build_run_form.js`, which makes a fixed list of exact replacements. The changes:
  - one `<epochms>-<rand>` session ID per page load, shared by both streams
  - the run token in both payloads
  - new endpoints
  - `valueLength` sent instead of the typed `value`

  Field IDs and reveal logic are untouched.
- **Storage.** SQLite (`data/dash.sqlite`), with these tables: `experiments`, `agents`, `runs`, `sessions`, `raw_events` (every payload, so sessions can be re-scored), `scores` (one row per session per model version), and `settings` (holds the active model).
- **Scoring.** `lib/scoring/dynamicForm.js` is a line-for-line port of `extract_tracker.js`, `extract_interaction.js`, `add_features`, `drop_stray` and the logistic regression, all in Node. Python is never needed at runtime.
- **When a session is scored.** After the interaction record arrives (on submit or page hide), once no tracker batch has arrived for 6 s, with a cap of 30 s. A session with no events for 60 s is also scored, or marked stray.
- **Experiments.** Experiment-specific code lives behind `lib/experiments/<slug>.js` (`ingest`, `finalizeSession`, `score`, `summarize`). To add EPD or content modification, write a module with the same interface, register it in `lib/experiments/index.js`, and add a row to `experiments`.
- **Paper rows** are seeded from `seeds/paper_dynamic_form.json`, which comes from `all_scores.csv` (dynamicForm rows only).

## Environment variables

See `.env.example`. The ones the dashboard needs:

| Var | Purpose |
|---|---|
| `ADMIN_TOKEN` | Admin bearer token / login. Admin is disabled if unset. |
| `IP_SALT` | Salt for hashed IPs. Keep it stable. If unset, a random salt is generated per process. |
| `DASH_HOSTS` | Dashboard hostnames, comma-separated. |
| `FORM_ORIGIN` | Origin used in run links. Change it to move testing to another domain. |
| `DASH_DB_PATH` | SQLite file location. |

## Admin

Sign in at `/admin/login`, or send `Authorization: Bearer $ADMIN_TOKEN` (JSON responses). Admins can:
- verify or unverify a run, hide or unhide a run or session, close or reopen a run
- see per-session feature values at `/admin/runs/:token`
- re-score everything with any model in `models/`

```sh
curl -H "Authorization: Bearer $ADMIN_TOKEN" -X POST https://dash.gawalmandi.xyz/admin/runs/<token>/verify
```

## Exporting a new model version

The model is frozen; nothing here retrains on submitted data. To publish a model retrained offline:

```sh
# in a Python env with AgentShield-SP27/FormInteraction/requirements.txt installed
python scripts/export_model.py --ref /path/to/AgentShield-SP27/FormInteraction --version v2
# -> models/dynamicForm.v2.json (features, scaler, coefficients, training medians, n_train, CV AUC, human baseline)
```

Commit the JSON, never the `.joblib`. Then re-score.

## Re-scoring

```sh
npm run rescore -- dynamicForm.v2       # re-scores all finished sessions and makes v2 the active model
```

You can also use the button on `/admin`. Old scores are kept per model version, so switching back is just another re-score.

## Tests

```sh
npm test                                 # unit tests (plus parity if AGENTSHIELD_REF is set)
AGENTSHIELD_REF=/path/to/AgentShield-SP27/FormInteraction \
AGENTSHIELD_PYTHON=/path/to/venv/bin/python npm run test:parity    # Python vs JS, per session, tolerance 1e-6
npx playwright install chromium && npm run test:e2e                 # register run -> fill form -> scored session
```

To rebuild the form from the reference repo: `node scripts/build_run_form.js /path/to/AgentShield-SP27/TestSite`.

## Deploy

Same as before (`git pull`, then `pm2 reload 0`), with one extra step because there's a new native dependency:

```sh
git pull && npm ci --omit=dev && pm2 reload 0
```
