# Engineering guide

## Request path

```mermaid
flowchart LR
  UI[React dashboard] --> API[FastAPI]
  Bot[Trusted chatbot] --> API
  API --> Auth[Workspace and role checks]
  Auth --> Ingest[PDF extraction and OCR]
  Auth --> Split[Split claims and resolve dates]
  Ingest --> DB[(SQLite or PostgreSQL)]
  DB --> Index[Versioned evidence index]
  Split --> Retrieve[Keyword and semantic retrieval]
  Index --> Retrieve
  Retrieve --> Judge[Authority, quantities and MiniLM inference]
  Judge --> Result[Verdict, evidence and correction]
  Result --> DB
  Result --> UI
  DB --> Jobs[Publication and clock jobs]
  Jobs --> Split
  Jobs --> Hook[Optional HTTPS webhook]
```

### Decisions and constraints

- Publication preserves source versions under a case-insensitive title. An effective date is inclusive. The next version or expiration ends a version exclusively. Expiry never revives a superseded version.
- A date in a claim takes priority over a pinned verification date, then the UTC clock. Month-only statements use the first day. Separate multiple dates into different claims. Numeric date formats other than ISO can be ambiguous, so supply an explicit ISO date.
- The [verifier](../server/engine.py) searches policy sentences by token overlap and multilingual embedding similarity. Authority ranking is Official, Standard, Reference. It considers up to six distinct passages per rank for active evidence. A disagreement at equal priority requires review.
- **Verified** requires support from active evidence. **Outdated** requires both current contradiction and support from an older version of the same policy. **Contradiction** indicates disagreement without that historical support. **Unsupported** includes unresolved conflicts and evidence gaps.
- The response shows the most severe finding, ordered contradiction, outdated, unsupported, verified. Evidence strength combines the rule or inference score, retrieval match and authority. Coverage counts conclusive claims. Neither is a calibrated probability of real-world truth.
- A correction quotes the higher-priority source. A reviewer can edit it. Approval requires a new verified result and preserves explicit historical dates. Reviewers should confirm that an edit preserves the meaning and scope of the original answer.

## Data model

```mermaid
erDiagram
    DOCUMENTS o|--o{ RUNS : triggers
    RUNS ||--o{ CHANGES : records
    CHECKS ||--o{ CHANGES : undergoes
    CHECKS o|--o{ EVENTS : generates
    EVENTS ||--o| ACTORS : attributes
    RUNS ||--o| NOTIFICATIONS : queues
    DOCUMENTS {
        int id PK
        string title
        int version
        string effective
        string expires
        string authority
        string body
    }
    CHECKS {
        int id PK
        string text
        string as_of
        string result
        string status
        int revision
        int reviewed
    }
    RUNS {
        int id PK
        int doc_id
        string day
        string state
        int scanned
    }
    EVENTS {
        int id PK
        string action
        string snapshot
        string at
    }
```

These are logical relationships. Citations and previous evidence are stored in result snapshots. The clock table stores the last processed UTC day. The demo uses SQLite even if a PostgreSQL URL is configured. Setting a new URL selects a separate database and does not migrate existing SQLite history.

Up to 100 saved responses are rechecked in the publication transaction. Larger histories create a durable queued run. Every three seconds the maintenance task looks for scheduled changes and queued runs. It deduplicates inputs, computes results outside the write lock and commits changes under a serialized write transaction. A restart retries queued work. While a run is pending, new publications and reviews return HTTP 409. New verifications use the new index. Normal API reads may show the last completed results until the queued run finishes.

Matching evidence is compared before creating a revision, so unrelated reviews remain closed. Scheduled changes check live responses only. A newly published backdated version can affect pinned checks. A report counts new conflicts by comparing pairs of source titles and statements. Historical demos without publication records replay up to 100 recent live responses.

## Integrate a chatbot

Use a backend service to keep keys off the client. The following Node.js example expects `TRUTHSYNC_VERIFY_KEY` when remote authentication is enabled.

```js
const response = await fetch('http://127.0.0.1:8000/api/workspace/verify', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + process.env.TRUTHSYNC_VERIFY_KEY,
  },
  body: JSON.stringify({ text: 'You can request a refund within 30 days.' }),
})
if (!response.ok) throw new Error(await response.text())
const { status, claims } = await response.json()
for (const claim of claims) console.log(claim.status, claim.day, claim.citations)
```

Publish trusted policy versions in **My workspace** first. The sample corpus is separate. An empty workspace produces unsupported answers. For an isolated example send the same text and `"as_of": "2026-12-24"` to `POST /api/sandbox/preview` using a workspace user's key. The machine verifier key is deliberately restricted to writes in My workspace.

The following routes use the `/api/workspace` prefix. The full machine-readable schema is available at [OpenAPI](http://127.0.0.1:8000/api/openapi.json) on a running instance.

| Method and path | Input or result |
| --- | --- |
| POST /documents | title, authority, body, effective and optional expires. Returns id, run, changed and queued. |
| GET /documents/{id} | Full source text and version dates |
| POST /verify | text and optional as_of. Omit as_of for a live answer. |
| POST /batch | responses array of 1–100 strings, optional as_of. All entries must pass validation. |
| POST /preview | Same payload as verify without persistence |
| POST /chat | question and optional external flag |
| GET /summary | Activity, documents, conflicts, role and latest recheck |
| GET /impact/{id} | Source comparison and re-verification report |
| GET /checks | Filter by q, pending, status, run, days or changed. Set export=true for CSV. |
| POST /checks/{id}/review | Current revision and optional correction. Omit correction to mark reviewed. |
| GET /events | Audit records, optionally filtered by check_id |

A stale revision returns 409. Invalid input or an unverified correction returns 422. Responses allow 8,000 characters and up to 40 statements of 1,000 characters. Documents allow 100,000 characters. POST requests require Content-Length. Raw PDF extraction uses `POST /api/extract` with application/pdf. The 5 MB upload limit, 100-page PDF limit and ten scanned pages per upload apply. Verify OCR results before publishing.

## Static demo

The [recruiter demo](https://truthsync-demo.onrender.com/) serves the dashboard and tours from a [Render static site](https://render.com/docs/static-sites). It replays the verifier’s saved results for the sample questions and policy dates. Opening the page makes one background health request. Custom text requires the live verifier and never falls back to a sample verdict.

1. To refresh the sample results after changing policies or verification logic, run `python -m evaluation.export_demo` in the project environment. It creates a temporary demo database with a fixed clock and writes `showcase/samples.json`. Review and commit the generated file.
2. On the static site, set `SKIP_INSTALL_DEPS=true` to skip Python dependencies. Build with `npm ci && npm run build:showcase` and publish `dist-showcase`. For a separate deployment, change the public server URL in `src/api.ts` before building.
3. On the Docker web service, set `TRUTHSYNC_PUBLIC_DEMO=1` and `TRUTHSYNC_DEMO_ORIGIN=https://truthsync-demo.onrender.com`. Use your own static site's exact HTTPS origin with no trailing slash. Leave this setting unset for a private installation.
4. Redeploy both services from the same revision after changes. For repositories connected by public URL, use **Manual Deploy → Deploy latest commit** in each service. To test both paths, build the static demo, set `SHOWCASE=1` and run `npm run test:ui`. Playwright starts the static build and an isolated local public-mode API. The tour tests block the API. Session tests send requests to the local verifier. Set `LIVE_DEMO=1` instead only when intentionally smoke-testing this project's hosted deployment. This runs two flows with fictional documents, then deletes each test workspace.

### Temporary visitor sessions

- `POST /api/sessions` issues a random bearer token for an empty database. The browser uses session storage and sends the bearer only on `/api/temporary/*` calls. Do not share a session tab, duplicate it on a shared device or log bearer values. The public service denies access to `/api/workspace`.
- Each session has a separate in-memory SQLite database. Requests for one session serialize under its own lock. Server-side checks enforce an absolute 30-minute deadline. Maintenance sweeps idle databases every three seconds. `POST /api/temporary/end` revokes access and closes the database. Expiry and deletion also clear cached document indexes, evidence and model inputs. Restarts and sleep discard all visitor databases.
- Keep one process and one replica. A maximum of 12 sessions can exist. This is an admission limit, not a measured concurrency guarantee. There are at most 12 starts and 300 private API calls per minute, with 30 writes or previews per session per minute. Ending a session is always available. The SQLite limit is 512 pages per workspace. See [document and verification limits](../README.md#verify-your-own-documents).
- The browser lazy-loads [PDF.js](https://mozilla.github.io/pdf.js/) for text extraction. The public API accepts JSON, never raw PDFs. Published text and checks go to the server. Local OCR, persistent storage and external provider credentials stay outside this flow. Use non-sensitive examples only.
- For a zero-cost Render demo use Free compute and a static site on a Hobby workspace without a payment method. [Monthly allowances](https://render.com/docs/free#monthly-usage-limits) are shared. At the free bandwidth limit, services may be suspended. [Adding a payment method can enable overage charges](https://render.com/docs/outbound-bandwidth).

## Access and operations

| Environment variable | Purpose |
| --- | --- |
| TRUTHSYNC_DATA | Local database directory, default data |
| TRUTHSYNC_DATABASE_URL | PostgreSQL connection URL for private workspace |
| TRUTHSYNC_KEY | Owner's bearer key. Enables authenticated mode. |
| TRUTHSYNC_USERS | JSON map of names to objects with role and token. Tokens must be unique and at least 24 characters. |
| TRUTHSYNC_VERIFY_KEY | Separate machine key. Requires owner key. Only POST verify and batch in My workspace. |
| TRUTHSYNC_HOST | Additional trusted hostname without scheme or port |
| TRUTHSYNC_PUBLIC_DEMO | Set to 1 for read-only samples, previews and temporary visitor sessions |
| TRUTHSYNC_CHAT_URL, TRUTHSYNC_CHAT_MODEL, TRUTHSYNC_CHAT_KEY | Optional HTTPS chat completions endpoint, model identifier and key |
| TRUTHSYNC_WEBHOOK | Optional HTTPS destination for private workspace completion counts |

Admins publish and review. Reviewers verify and approve. Developers verify and inspect records. All three named roles can read workspace history and citations. This application assumes one trusted organization. For example, configure a user through your deployment secret manager.

```json
{"alex":{"role":"reviewer","token":"<replace-with-a-unique-random-secret>"}}
```

The browser holds the key in memory. Sign out from the profile or reload. Without owner or named keys, access is restricted to loopback. Keep development servers local. Serve remote instances behind HTTPS with rate and body limits. In persistent installations, restrict source uploads to trusted administrators. Keep the raw PDF extraction endpoint closed to anonymous users. Use protected storage, backups, retention controls and encrypted database connections. Audit records retain old responses and corrections. They can be modified by a database administrator.

External chat is opt-in and sends the question to the configured endpoint. Webhooks send aggregate counts with a run ID, retry failed delivery up to three total attempts and can be duplicated after a crash. Receivers should deduplicate by run ID. Investigate rows with three failed attempts in notifications. Structured application logs include request ID, route template, status and elapsed time. Disable raw proxy or Uvicorn access logs where search queries could contain confidential text. `GET /api/health` is a process liveness check.

Use a single server process for the current worker. Source vectors are held in memory. Model-result caches are bounded, but the worker collects distinct inputs per run and scans the saved history. Benchmark on the target corpus and hardware before increasing load. English policy checks are the primary supported workflow. The Spanish example checks exact text and a changed numeric value. Open-ended multilingual inference, adversarial uploads and autonomous high-stakes decisions require additional validation.
