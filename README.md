# Application API

A REST API to **create**, **list** and **change the status of** job applications, with a visual web app that shows how the API works and records validation evidence. All records are synthetic practice data.

| | |
|---|---|
| **Live demo** | **https://athreyip-stack.github.io/application_api/** |
| **Repository** | https://github.com/athreyip-stack/application_api |

The live demo needs no install. It runs the same API code in your browser (see [Live demo](#live-demo)). To run the real server, follow the [Quick start](#quick-start-on-a-mac).

| | |
|---|---|
| Runtime | Node.js 18.17 or newer (tested on Node 22) |
| Server | Express 4: one dependency, no build step |
| Web app | Plain HTML, CSS and JavaScript modules, served by the same server |
| Storage | JSON working copy in `output/`, built from `data/original/practice-data.csv` |
| Tests | `node:test` (9 tests) and 13 validation cases with saved evidence |

## Screenshots

| Node map | Applications |
|---|---|
| ![Node map](docs/screenshots/1-overview.png) | ![Applications](docs/screenshots/2-applications.png) |
| **Ticket counter** | **Request journey** |
| ![Ticket counter](docs/screenshots/3-create.png) | ![Request journey](docs/screenshots/4-journey.png) |
| **Control room** | |
| ![Control room](docs/screenshots/5-validation.png) | |

---

## Quick start on a Mac

```bash
# 1. One time: install Node.js (skip if `node --version` prints v18.17 or newer)
brew install node

# 2. Install and start
cd application-api
npm install
npm start
```

Then open **http://localhost:3000** in your browser.

| Open | Link |
|---|---|
| Web app | http://localhost:3000 |
| List API | http://localhost:3000/api/applications |
| Health check | http://localhost:3000/api/health |

Press **Ctrl+C** in the terminal to stop. If port 3000 is busy, run `PORT=3001 npm start` and open http://localhost:3001.

| Command | What it does |
|---|---|
| `npm start` | Starts the API and the web app on port 3000 |
| `npm test` | Runs the automated tests |
| `npm run validate` | Runs the 13 validation cases and writes the evidence to `output/` |
| `npm run reset` | Deletes the working copy so the next start rebuilds it from the original data (stop the server first) |
| `npm run build:demo` | Builds the static live demo into `dist/` |

## The web app

| Page | Shows | Endpoint |
|---|---|---|
| **Node map** | Every part of the project as boxes and lines, from the input files to each endpoint. Select an endpoint to see its rules and responses | all |
| **Applications** | The status workflow with live counts, plus every application on a departures board. Select a state to filter, select a row to move it | `GET`, `PATCH` |
| **Ticket counter** | A ticket form that creates an application. Each response is printed as a receipt: 201 CREATED, or stamped with the reasons it was rejected | `POST` |
| **Request journey** | Any request drawn as a parcel passing Router → Validator → Workflow → Working copy, showing where it was accepted or sent back | all |
| **Control room** | One lever per validation case and one signal per endpoint. Pull all levers to save the evidence files | all |

**Reset data** in the top bar rebuilds the working copy from the original file.

## Live demo

**https://athreyip-stack.github.io/application_api/**

GitHub Pages can only serve static files, so it cannot run the Node server. The demo therefore runs the API **inside the browser**:

- `scripts/build-demo.js` copies the web app and bundles the shared API code into `js/demo-engine.js`: the request handler (`src/handlers.js`), field rules and workflow (`src/rules.js`), the input checks (`src/profile.js`), the store (`src/store.js`) and the validation cases (`src/cases.js`). The server uses exactly the same files, so the demo gives the same responses, status codes and trace headers.
- The four supplied files are embedded unchanged, and the same start-up checks run on them.
- Changes are kept in the visitor's own browser storage, so each visitor gets their own copy. **Reset data** starts again from the original file.
- In the Control room, all 13 cases run in the page. Use **Download CSV** to keep the results. Only the local server writes the files in `output/`.
- A yellow **Live demo · runs in your browser** label in the top bar shows when you are in demo mode.

`.github/workflows/pages.yml` rebuilds and publishes the demo on every push to `main`. It runs `npm test` and `npm run validate` first, so a failing test stops the deployment.

## API

Base URL: `http://localhost:3000`. Requests and responses are JSON. Errors always look like `{ "error": "CODE", "message": "…", "details": [ { "field", "message" } ] }`.

### Create: `POST /api/applications`

```bash
curl -i -X POST http://localhost:3000/api/applications \
  -H 'Content-Type: application/json' \
  -d '{"role":"agent","reviewer_role":"recruiter","submitted_date":"2026-12-18"}'
# 201 Created · Location: /api/applications/APPLICATION-0025
# {"application":{"application_id":"APPLICATION-0025","role":"agent","status":"pending", ...}}
```

| Field | Rule |
|---|---|
| `role` | Required. `owner`, `agent` or `requester` (any letter case) |
| `reviewer_role` | Required. `recruiter` or `viewer` |
| `submitted_date` | Required. ISO 8601 date or date-time, for example `2026-12-18` or `2026-12-18T10:30:00Z` |
| `status`, `application_id` | Must not be sent. New applications always start as `pending` and get the next free id |
| anything else | Refused as an unknown field |

Responses: **201** created · **400** `VALIDATION_FAILED` (with one entry per problem) or `INVALID_JSON`.

### List: `GET /api/applications`

```bash
curl 'http://localhost:3000/api/applications?status=pending&reviewer_role=recruiter'
# 200 {"total":6,"filters":{...},"items":[ ... ]}
```

Optional filters: `status`, `role`, `reviewer_role` (case-insensitive). Each item also carries `allowed_next` (the statuses it can move to) and `submitted_date_is_iso`.

Responses: **200** · **400** `INVALID_FILTER`. `GET /api/applications/{id}` returns one application, or **404**.

### Change status: `PATCH /api/applications/{id}/status`

```bash
curl -i -X PATCH http://localhost:3000/api/applications/APPLICATION-0001/status \
  -H 'Content-Type: application/json' -d '{"status":"open"}'
# 200 {"previous_status":"pending","application":{... "status":"open" ...}}
```

Allowed moves, from the candidate workflow designed earlier:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> pending : create
    pending --> open : start review
    open --> pending : return to queue
    open --> closed : close
    pending --> closed : withdraw
    closed --> open : reopen
```

| Code | When |
|---|---|
| 200 | The move is allowed. The working copy is saved and the change is added to its history |
| 400 | `status` is missing, empty, not text or not `pending` / `open` / `closed`, or the body has other fields |
| 404 | No application has that id |
| 409 | `INVALID_TRANSITION`: the move is not in the diagram, or the application already has that status. The record is not changed and the response lists `allowed_next` |

### Trace header

Every API response carries `X-Request-Trace`, for example `router:ok,validator:ok,workflow:fail`. It lists the stages the request passed and where it stopped. The Request journey page draws it.

Helper endpoints used by the web app (not part of the three required ones): `GET /api/meta`, `GET /api/requests`, `GET /api/history`, `POST /api/reset`, `GET /api/validation/cases`, `POST /api/validation/run`.

## Inputs

All four supplied files are in `data/original/` and are read-only: nothing in the project writes to them.

| File | Used for |
|---|---|
| `practice-data.csv` | The source of the 24 applications (5 fields each) |
| `mock-input.json` | Cross-checked on every start: it holds the same 24 records as the CSV, field for field |
| `data-dictionary.csv` | Field meanings. The loader checks every CSV column is described there, and the node map shows them |
| `validation-template.csv` | Its columns (`test_id, test_case, expected, observed, pass_fail, evidence`) are used for `output/validation-results.csv` |

Input profile, as the loader reports it at start-up (also on the Node map page):

| Measure | Value |
|---|---|
| Rows | 24 |
| Status | 10 pending · 9 open · 5 closed |
| Role | 10 owner · 8 agent · 6 requester |
| Reviewer role | 15 recruiter · 9 viewer |
| `mock-input.json` | matches `practice-data.csv` |
| Empty values | none |
| `submitted_date` | 24 of 24 are placeholders (`Submitted Date 1` … `5`), not ISO dates |

## Original-to-output workflow

```mermaid
flowchart LR
    A[data/original/practice-data.csv] --> L[Loader: check columns, ids, values, dates]
    B[data/original/mock-input.json] -->|cross-check| L
    C[data/original/data-dictionary.csv] -->|field meanings| L
    L -->|first start or reset| W[output/applications.working.json]
    R[POST / PATCH requests] -->|validated changes + history| W
    W --> G[GET responses]
    T[data/original/validation-template.csv] -->|columns| V[output/validation-results.csv]
    X[13 validation cases] --> V
    X --> E[output/evidence/T01–T13.json]
```

1. **Original input.** `data/original/` holds the supplied files unchanged.
2. **Load and check.** On start, the loader reads the CSV, checks the columns against the data dictionary and the API fields, checks every id, status, role and reviewer role, looks for duplicates and empty values, and cross-checks `mock-input.json`. Errors stop the server with a message. Warnings, such as the placeholder dates, are shown on the Node map.
3. **Working copy.** The first start writes `output/applications.working.json`, a separate copy with a `history` list. Every successful create or status change is saved there, so changes survive a restart. **Reset data** (or `npm run reset`) rebuilds it from the original.
4. **Output.** The API responses, plus the evidence files from the control room or `npm run validate`.

What changes between input and output: records keep their five fields exactly as supplied, and gain `source` (`practice-data.csv` or `api`). API responses add the computed `allowed_next` and `submitted_date_is_iso`. Nothing is filled in or replaced.

## Validation evidence

Run `npm run validate`, or press **Pull all levers and save evidence** in the Control room. Each case sends a real HTTP request to a fresh, in-memory copy of the original data, so the results can be repeated and the working copy is never touched. A case is marked PASS only when the observed response matches the expected one.

Saved files:

- `output/validation-results.csv`: the template's columns, one row per case
- `output/validation-results.json`: the same, plus the full request and response
- `output/evidence/T01.json` … `T13.json`: request, response status, trace header, response body and time for each case

T01–T03 are the template's three rows (normal input, missing or empty input, constraint violation). T04–T13 cover the rest of each endpoint. Results of the last run:

| test_id | test_case | expected | observed | pass_fail | evidence |
|---|---|---|---|---|---|
| T01 | Normal input: create an application with valid fields | 201; new id APPLICATION-0025; status pending | 201; id APPLICATION-0025; status pending | **PASS** | [T01.json](output/evidence/T01.json) |
| T02 | Missing or empty input: create with an empty body | 400 VALIDATION_FAILED; role, reviewer_role and submitted_date are required | 400 VALIDATION_FAILED; role is required; reviewer_role is required; submitted_date is required | **PASS** | [T02.json](output/evidence/T02.json) |
| T03 | Constraint violation: move a closed application back to pending | 409 INVALID_TRANSITION; closed → pending is not allowed; record unchanged | 409 INVALID_TRANSITION; current closed; allowed next: open | **PASS** | [T03.json](output/evidence/T03.json) |
| T04 | List every application | 200; total 24 (rows in practice-data.csv) | 200; total 24; items 24 | **PASS** | [T04.json](output/evidence/T04.json) |
| T05 | List with filter status=pending | 200; 10 items, all pending | 200; total 10; statuses pending | **PASS** | [T05.json](output/evidence/T05.json) |
| T06 | List with an unknown status filter (banana) | 400 INVALID_FILTER | 400 INVALID_FILTER; status must be one of: pending, open, closed | **PASS** | [T06.json](output/evidence/T06.json) |
| T07 | Move APPLICATION-0001 from pending to open | 200; previous pending; now open | 200; previous pending; now open | **PASS** | [T07.json](output/evidence/T07.json) |
| T08 | Change status with an empty body | 400 VALIDATION_FAILED; status is required | 400 VALIDATION_FAILED; status is required | **PASS** | [T08.json](output/evidence/T08.json) |
| T09 | Change status to an unknown value (banana) | 400 VALIDATION_FAILED; status must be pending, open or closed | 400 VALIDATION_FAILED; status must be one of: pending, open, closed | **PASS** | [T09.json](output/evidence/T09.json) |
| T10 | Change status of an id that does not exist | 404 NOT_FOUND | 404 NOT_FOUND; Application APPLICATION-9999 was not found. | **PASS** | [T10.json](output/evidence/T10.json) |
| T11 | Create with a placeholder date ("Submitted Date 9") | 400 VALIDATION_FAILED; submitted_date must be ISO 8601 | 400 VALIDATION_FAILED; submitted_date must be an ISO 8601 date or date-time, for example 2026-12-18 | **PASS** | [T11.json](output/evidence/T11.json) |
| T12 | Create with a status already set (closed) | 400 VALIDATION_FAILED; status must not be sent | 400 VALIDATION_FAILED; status must not be sent: new applications always start as pending | **PASS** | [T12.json](output/evidence/T12.json) |
| T13 | Create with a body that is not valid JSON | 400 INVALID_JSON | 400 INVALID_JSON; The request body is not valid JSON. | **PASS** | [T13.json](output/evidence/T13.json) |

## Automated tests

`npm test` runs 9 tests with Node's built-in test runner:

- all 24 rows load, the counts are right and `mock-input.json` matches
- list filters by status, role and reviewer role, and refuses unknown values
- create assigns the next id, starts as `pending`, sends a `Location` header and leaves the original placeholder dates untouched
- create refuses unknown fields, wrong types and impossible dates such as `2026-02-30`
- **every** pair of statuses: the 5 allowed moves return 200, the other 4 return 409 and leave the record unchanged
- the trace header shows the path a request took
- the working copy is written separately, survives a restart, and the original CSV is never changed
- the CSV writer handles commas, quotes and line breaks
- all 13 validation cases pass

## Assumptions

- **Allowed values** come from the supplied data: status `pending` / `open` / `closed`, role `owner` / `agent` / `requester`, reviewer role `recruiter` / `viewer`.
- **Status moves** reuse the candidate workflow designed earlier: pending → open → closed, with return to queue, withdraw and reopen. Asking for the status an application already has counts as an invalid move (409).
- **Placeholder dates.** `data-dictionary.csv` says `submitted_date` is an ISO date/time, but every supplied value is a placeholder like `Submitted Date 1`. They are kept exactly as supplied and flagged with `submitted_date_is_iso: false`. They are not replaced with made-up dates. New applications must send a real ISO date.
- **IDs.** New ids continue the supplied pattern: the highest number plus one, four digits (`APPLICATION-0025`).
- **New applications** always start as `pending`. Sending `status` on create is refused instead of being ignored.
- **Status codes.** 400 for bad input, 404 for an unknown id, 409 for a move the workflow does not allow.

## Limitations

- **Local sandbox only.** There is no sign-in and no permission check. Anyone who can reach the server can create and change applications. It listens on `127.0.0.1` only.
- **No delete or edit endpoint.** Only the three required operations, plus reading one application.
- **File storage.** The working copy is one JSON file, saved on every change. That is fine for one person on one machine, but it is not for many users at once.
- **Request log and trace** are kept in memory and cleared on restart or reset.
- **Live demo** runs the API in the browser, not on a server. It cannot be called with curl, and its data is kept per browser. Use the local server for API testing.
- **Fonts** load from Google Fonts when online. Offline, the app falls back to system fonts and still works.
- **Synthetic data only.** No real people, credentials or personal information are in this repository.

## Project structure

```
application-api/
├── server.js                    starts the API and web app on port 3000
├── src/
│   ├── handlers.js              the API: create, list, status (+ trace header), shared by server and demo
│   ├── app.js                   Express server that calls handlers.js
│   ├── rules.js                 allowed values, ISO date check, status workflow
│   ├── profile.js               checks the input files and reports what it found
│   ├── store.js                 the applications and their history (working copy)
│   ├── file-store.js            reads data/original and saves the working copy to output/
│   ├── cases.js                 the 13 validation cases
│   ├── validation.js            runs the cases over real HTTP and writes the evidence
│   ├── browser-engine.js        runs handlers.js in the browser for the live demo
│   └── csv.js                   CSV reader and writer
├── public/                      web app (index.html, styles.css, js/views/*)
├── data/original/               the four supplied files, never modified
├── output/                      validation results and evidence (working copy is created here)
├── scripts/                     validate.js, reset.js, build-demo.js
├── .github/workflows/pages.yml  builds and publishes the live demo
├── test/api.test.js             automated tests
└── docs/screenshots/
```

## Reproduce the results

```bash
npm install
npm test            # 9 passing
npm run validate    # 13 of 13 passed, files written to output/
npm start           # open http://localhost:3000
```
