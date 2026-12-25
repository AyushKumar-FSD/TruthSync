<p align="center">
  <img src="public/logo.svg" width="58" alt="">
</p>

<h1 align="center">TruthSync</h1>

<p align="center">
  Which AI answers became outdated when a policy changed?
</p>

<p align="center">
  <strong><a href="https://truthsync-demo.onrender.com/">Try the live demo</a></strong> ·
  <a href="https://github.com/AyushKumar-FSD/TruthSync/raw/refs/heads/main/docs/walkthrough.mp4">Watch the walkthrough</a> ·
  <a href="docs/benchmark.md">Benchmarks</a> ·
  <a href="docs/engineering.md">Architecture &amp; API</a> ·
  <a href="#run-locally">Run locally</a>
</p>

<p align="center">
  <a href="https://github.com/AyushKumar-FSD/TruthSync/actions/workflows/ci.yml"><img src="https://github.com/AyushKumar-FSD/TruthSync/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build and test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6542ee" alt="MIT License"></a>
</p>

TruthSync checks AI-generated answers against the documents in force on a given date. When a policy changes, it rechecks saved answers, flags claims that need attention and shows reviewers the source passages behind each suggested correction.

[![TruthSync comparing a chatbot's refund answer with the active policy](docs/overview.png)](https://truthsync-demo.onrender.com/)

## Try a policy change in 60 seconds

A chatbot tells a customer, **“You can request a refund within 30 days.”** The company shortens the refund window to 15 days. What happens to the answers it already gave?

1. Open the [live demo](https://truthsync-demo.onrender.com/) and select **60-second tour**. Two answers use the same wording. One tracks the current policy and one is pinned to January 15, 2026.
2. Select **Publish v2 & recheck**. The December policy makes the current answer outdated. The January answer stays verified because the 30-day rule applied then.
3. Select **Apply correction**. Inspect the 15-day answer and the passage from Refund Policy v2 that supports it.

The public demo requires no sign-in. The tour and dashboard replay results from 13 fictional document versions and 1,428 sample submissions. Custom text goes to the live verifier, which can take [about a minute to start after inactivity](https://render.com/docs/free#spinning-down-on-idle). [Run locally](#run-locally) to upload documents and save reviews.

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

## Work with your own policies

- **Publish a source.** Import PDF, Markdown or plain text. Check extracted text, including OCR results for scanned pages, then set its authority and effective date. Use the same title for later versions.
- **Verify answers.** Paste one response, check up to 100 at once or [connect a chatbot](docs/engineering.md#integrate-a-chatbot). Inspect the citation for each claim and export results as CSV.
- **Review changes.** Compare source versions in **Update impact**. Edit a suggested correction and verify it before approval. The audit log retains earlier verdicts and reviewer actions.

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

Use Python 3.12, Node.js 22.20+ and npm. From the repository root, run these commands in PowerShell.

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

### Architecture and deployment

| Layer | Technology |
| --- | --- |
| Interface | React, TypeScript, Vite |
| API and review workflow | Python, FastAPI |
| Retrieval and inference | Multilingual MiniLM, MiniLM cross-encoder, ONNX Runtime on CPU |
| Storage | SQLite locally, PostgreSQL with Docker Compose |

- **Private workspace** — Copy [`.env.example`](.env.example) to `.env`, set independent long random alphanumeric values for `POSTGRES_PASSWORD` and `TRUTHSYNC_KEY`, then run `docker compose up --build`. The app binds to localhost on port 8000. See [access and operations](docs/engineering.md#access-and-operations).
- **Public demo** — The [Render blueprint](render.yaml) runs an isolated, read-only sample service with uploads, saved submissions, private endpoints and external models disabled. Follow the [static site guide](docs/engineering.md#static-demo) to serve the tour independently.

### Tests

| Command | Coverage |
| --- | --- |
| `npm test` | Verification, API, PDF and OCR, reviews, access control and background jobs |
| `npm run test:ui` | Playwright desktop and mobile flows against a temporary workspace |
| `npm run benchmark` | Four evaluation suites, update replay, history scaling and HTTP load |

Build before running browser tests. Use installed Edge on Windows or run `npx playwright install chromium` on Linux. Point `TRUTHSYNC_TEST_DATABASE` at a dedicated empty PostgreSQL database for the integration test. It writes sample data. Install [benchmark dependencies](requirements-benchmark.txt) before running the evaluation.

[GitHub Actions](.github/workflows/ci.yml) tests both databases, the browser flows and the isolated Docker image. To regenerate the captioned walkthrough, set `TOUR=1` for the browser suite, then run `python -m evaluation.walkthrough` with FFmpeg on PATH or set `FFMPEG` to its executable.

## Research and attribution

[Amazon RAGChecker](https://github.com/amazon-science/RAGChecker) informed the claim-level evaluation. [HoH](https://arxiv.org/abs/2503.04800) informed the use of historical evidence. [MultiNLI](https://huggingface.co/datasets/nyu-mll/multi_nli) supplies the independent inference examples.

## License

Copyright © 2026 Ayush Kumar. TruthSync's original code is available under the [MIT License](LICENSE). The separately downloaded [inference model](https://huggingface.co/cross-encoder/nli-MiniLM2-L6-H768) and [retrieval model](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) use Apache 2.0. Third-party datasets and dependencies retain their own licenses.
