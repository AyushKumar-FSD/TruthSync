<p align="center">
  <img src="public/logo.svg" width="58" alt="">
</p>

<h1 align="center">TruthSync</h1>

<p align="center">
  Which AI answers became outdated when a policy changed?
</p>

<p align="center">
  <strong><a href="https://truthsync-demo.onrender.com/">Try the live demo</a></strong> ·
  <strong><a href="docs/TruthSync-Guide.pdf">Own-document guide (PDF)</a></strong> ·
  <a href="https://github.com/AyushKumar-FSD/TruthSync/raw/refs/heads/main/docs/walkthrough.mp4">Video</a> ·
  <a href="docs/benchmark.md">Benchmarks</a> ·
  <a href="docs/engineering.md">Architecture &amp; API</a> ·
  <a href="#run-locally">Run locally</a>
</p>

<p align="center">
  <a href="https://github.com/AyushKumar-FSD/TruthSync/actions/workflows/ci.yml"><img src="https://github.com/AyushKumar-FSD/TruthSync/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build and test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6542ee" alt="MIT License"></a>
</p>

TruthSync checks AI-generated answers against the documents in force on a given date. When a policy changes, it rechecks saved answers, flags claims that need attention and shows reviewers the source passages behind each suggested correction.

| What you want to try | Where to start |
| --- | --- |
| Check a new answer against built-in policies | Open the [public demo](https://truthsync-demo.onrender.com/) and choose **Check an answer**. |
| Try your own policy with no installation | On the [live website](https://truthsync-demo.onrender.com/), choose **My workspace → Start workspace**. Follow the [illustrated guide](docs/TruthSync-Guide.pdf) or [download the PDF](https://github.com/AyushKumar-FSD/TruthSync/raw/refs/heads/main/docs/TruthSync-Guide.pdf). |
| Keep records beyond the demo or use OCR on scans | [Run locally](#run-locally) with SQLite or PostgreSQL. |

[![TruthSync comparing a chatbot's refund answer with the active policy](docs/overview.png)](https://truthsync-demo.onrender.com/)

## Verify your own documents

Open [TruthSync](https://truthsync-demo.onrender.com/) and select **My workspace → Start workspace**. In the dashboard, the same option appears in the **Sample workspace** menu. Wait for the private session bar and the empty **Knowledge base**. No signup or local setup is required.

**Use non-sensitive test documents.** Your browser reads the file. The server processes published text and answers in a separate, in-memory database. The session lasts **up to 30 minutes** and can end earlier if the free service sleeps, restarts or redeploys. Keep this tab open and export results before leaving.

### Try a policy change with your own files

A clinic shortens its cancellation deadline from 48 hours to 24 hours. Upload the example files or paste the text in the [screenshot guide](docs/TruthSync-Guide.pdf). You can substitute your own rules and dates.

1. In **My workspace → Knowledge base**, choose **Add document**. Upload [cancellation-v1.txt](docs/examples/cancellation-v1.txt), enter `Appointment Cancellation Policy` as the title, set the effective date to January 1, 2025 and publish it.
2. In **Verifications → Verify response**, enter `Customers must cancel at least 48 hours before their appointment.` Save it once with the date blank and once with June 15, 2025 selected. Both checks should show **Verified**.
3. Open the policy in **Knowledge base** and select **Add new version**. Upload [cancellation-v2.txt](docs/examples/cancellation-v2.txt), effective December 1, 2025. After publication, the live check becomes **Outdated**. The June check stays **Verified**.
4. Open the outdated result, compare the two citations and select **Review correction → Approve & recheck**. Open **History** to see the original answer, the automatic recheck and the approved correction.
5. In **Verifications → Verify response → Bulk verification**, import [answers.txt](docs/examples/answers.txt). The four results should be **Verified**, **Outdated**, **Contradiction** and **Unsupported**, in that order.
6. Close the result, choose **Export CSV**, then select **End session → Delete workspace**. Closing the tab alone does not request immediate deletion.

**Check that sample policies are excluded.** Start a fresh session, publish this [library policy PDF](docs/examples/library-policy.pdf) and verify “Library books can be borrowed for 21 days.” It should be **Verified**. Now try “You can request a refund within 30 days.” It should be **Unsupported** because the library policy says nothing about refunds.

| Live session limits | Allowance |
| --- | --- |
| Upload | TXT, Markdown or a text PDF up to 10 pages. Each file can be up to 5 MB. |
| Documents | 6 versions total, up to 8,000 characters and 40 statements per version, 80 statements across the workspace |
| Verification | 25 saved answers, up to 10 per batch, 2,000 characters and 5 claims per answer |

The free service limits concurrent sessions, request rates and storage. If it is full, try again later or use the sample tour.

[See the screenshots and expected results in the PDF](docs/TruthSync-Guide.pdf) · [See the automated browser test](tests/workspace.spec.js)

## Try a policy change in 60 seconds

A chatbot tells a customer, **“You can request a refund within 30 days.”** The company shortens the refund window to 15 days. What happens to the answers it already gave?

1. Open the [live demo](https://truthsync-demo.onrender.com/) and select **60-second tour**. Two answers use the same wording. One tracks the current policy and one is pinned to January 15, 2026.
2. Select **Publish v2 & recheck**. The December policy makes the current answer outdated. The January answer stays verified because the 30-day rule applied then.
3. Select **Apply correction**. Inspect the 15-day answer and the passage from Refund Policy v2 that supports it.

The public demo requires no sign-in. The tour and dashboard replay results from 13 fictional document versions and 1,428 sample submissions. Custom text goes to the live verifier, which can take [about a minute to start after inactivity](https://render.com/docs/free#spinning-down-on-idle). **My workspace** always uses the live verifier and only your published sources. A failed live request never substitutes a sample result.

## How TruthSync evaluates a claim

TruthSync splits an answer into claims. A date in the claim takes priority over the selected date. If neither is present, TruthSync uses today's UTC date.

The verifier combines keyword search with multilingual embeddings to find relevant passages. It then weighs source authority, quantities and a MiniLM inference model's verdict. When equally authoritative sources disagree, the claim goes to review.

| Verdict | Sample claim | Evidence in the December 2026 demo |
| --- | --- | --- |
| **Verified** | You can request a refund within 15 days. | The active refund policy supports the claim. |
| **Outdated** | You can request a refund within 30 days. | Version 1 allowed 30 days. Version 2 allows 15. |
| **Contradiction** | The product warranty lasts 36 months. | The warranty specifies 24 months. No earlier version supports 36. |
| **Unsupported** | Gift cards never expire. | The available documents leave expiry unresolved. |

An evidence score reflects the model output, retrieval match and source authority. It is not a calibrated probability that the claim is true.

## Workspace features

Review the extracted PDF, Markdown or plain text before publishing. A self-hosted installation also supports OCR for scanned pages, batches of up to 100 answers and [chatbot integration](docs/engineering.md#integrate-a-chatbot). Compare rules across dates in **Time machine**, inspect conflicts in **Knowledge base** and track corrections in **Audit log**.

Use the hamburger menu to show or hide navigation. The theme selector offers **Light**, **Dark** and **System default**. The browser remembers your choice.

![Policy version comparison and affected answers in Update impact](docs/impact.png)

<details>
<summary>View the analytics dashboard with simulated activity</summary>

![TruthSync analytics dashboard showing verification outcomes](docs/dashboard.png)

</details>

## Evaluation

On the **84-case policy challenge**, TruthSync identified 15 of 20 outdated claims with zero false positives. It missed five, including a paraphrase about a laptop loan deadline.

| Measure | Date-aware MiniLM baseline | TruthSync |
| --- | ---: | ---: |
| Correct classifications | 63/84 | 67/84 |
| Outdated precision | 92.86% | 100% |
| Outdated recall | 65% | 75% |
| Outdated F1 | 76.47% | 85.71% |
| False verifications among 63 cases that should not pass | 5/63 | 0/63 |

The policy cases were written for this project. On 500 independently labelled MultiNLI examples, TruthSync scored 66.4% accuracy and the **undated** MiniLM classifier scored 82.6%. Policy-specific filters missed many general-language contradictions.

- **Policy update replay** — All four affected answers passed re-verification after correction in a controlled test.
- **Local load test** — Across 720 HTTP requests with 1–32 concurrent clients, there were zero failures. At 32 clients, the 95th percentile response time was 705.89 ms.

[Read the evaluation and limitations](docs/benchmark.md) · [Inspect all 656 predictions](evaluation/results.json) · [Reproduce the benchmarks](docs/benchmark.md#reproduce)

## Run locally

Use Python 3.12, Node.js 22.20+ and npm. First [download and extract the project](https://github.com/AyushKumar-FSD/TruthSync/archive/refs/heads/main.zip) or clone it with Git. Open a terminal in the folder containing `package.json`. In PowerShell, run the following commands.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.lock
.\.venv\Scripts\python download_model.py
npm ci
npm run build
npm start
```

<details>
<summary>Linux and macOS commands</summary>

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.lock
.venv/bin/python download_model.py
npm ci
npm run build
npm start
```

</details>

Open [TruthSync on localhost](http://127.0.0.1:8000) and select **My workspace**. The setup script downloads about 217 MB of models and tokenizers and checks their SHA-256 digests. Verification and the sample chatbot then run offline. For hot reload, stop the server and run `npm run dev`.

### Where to read the code

| Start here | Responsibility |
| --- | --- |
| [App](src/app.tsx) and [workspace data](src/api.ts) | Navigation, workspace selection and requests |
| [Knowledge base](src/knowledge.tsx) and [checks](src/checks.tsx) | Document uploads, verification and human review |
| [API routes](server/app.py) | Validate requests and enforce role and workspace permissions |
| [Verifier](server/engine.py) | Resolve dates, retrieve passages, compare claims and cite evidence |
| [Storage and jobs](server/store.py) | Keep document versions, recheck saved answers and record events |
| [Visitor sessions](server/sessions.py) and [PDF reader](src/pdf.ts) | Isolate temporary data, expire access, limit usage and extract text in the browser |
| [Public demo](src/showcase.ts) | Replay sample results only in the sample workspace |

### Architecture and deployment

| Layer | Technology |
| --- | --- |
| Interface | React, TypeScript, Vite |
| API and review workflow | Python, FastAPI |
| Retrieval and inference | Multilingual MiniLM, MiniLM cross-encoder, ONNX Runtime on CPU |
| Storage | SQLite locally, PostgreSQL with Docker Compose |

- **Private workspace** — Copy [`.env.example`](.env.example) to `.env`, set independent long random alphanumeric values for `POSTGRES_PASSWORD` and `TRUTHSYNC_KEY`, then run `docker compose up --build`. The app binds to localhost on port 8000. See [access and operations](docs/engineering.md#access-and-operations).
- **Public demo** — The [Render blueprint](render.yaml) runs a read-only sample workspace and temporary, isolated visitor sessions. The persistent workspace, server-side PDF extraction and external model calls remain disabled on the public service. Follow the [static site guide](docs/engineering.md#static-demo) to serve the tour independently.

### Tests

| Command | Coverage |
| --- | --- |
| `npm test` | Verification, API, PDF and OCR, reviews, access control and background jobs |
| `npm run test:ui` | Playwright desktop and mobile flows, themes, uploads and re-verification in an isolated local database |
| `npm run build:showcase` then `npm run test:ui` with `SHOWCASE=1` | Public build against a local public-mode verifier, including private sessions, PDF extraction, export, deletion, expiry and a sleeping backend |
| `npm run benchmark` | Four evaluation suites, update replay, history scaling and HTTP load |

Build before running browser tests. Use installed Edge on Windows or run `npx playwright install chromium` on Linux. Point `TRUTHSYNC_TEST_DATABASE` at a dedicated empty PostgreSQL database for the integration test. It writes sample data. Install [benchmark dependencies](requirements-benchmark.txt) before running the evaluation.

[GitHub Actions](.github/workflows/ci.yml) tests both databases, the browser flows and the isolated Docker image. To regenerate the captioned walkthrough, set `TOUR=1` for the browser suite, then run `python -m evaluation.walkthrough` with FFmpeg on PATH or set `FFMPEG` to its executable.

## Research and attribution

[Amazon RAGChecker](https://github.com/amazon-science/RAGChecker) informed the claim-level evaluation. [HoH](https://arxiv.org/abs/2503.04800) informed the use of historical evidence. [MultiNLI](https://huggingface.co/datasets/nyu-mll/multi_nli) supplies the independent inference examples.

## License

Copyright © 2026 Ayush Kumar. TruthSync's original code is available under the [MIT License](LICENSE). The separately downloaded [inference model](https://huggingface.co/cross-encoder/nli-MiniLM2-L6-H768) and [retrieval model](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) use Apache 2.0. Third-party datasets and dependencies retain their own licenses.
