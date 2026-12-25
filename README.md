# TruthSync

**Which chatbot answers stopped being true when a policy changed?**

TruthSync verifies responses against versioned documents, finds previously approved answers affected by a new policy and gives reviewers a correction with the relevant source passages. A refund claim can be correct for January and outdated for December.

**[Try the live demo](https://truthsync-demo.onrender.com/)** · [Watch the two-minute walkthrough](https://github.com/AyushKumar-FSD/TruthSync/raw/refs/heads/main/docs/walkthrough.mp4) · [Evaluation report](docs/benchmark.md) · [Architecture and API](docs/engineering.md) · [Run locally](#run-locally)

No sign-in required. Select **January 2026**, then **December 2026** to see the same refund answer change from verified to outdated. The tour and sample results open without waiting for the AI server. Custom text goes to the live verifier, which can take about a minute to [wake after 15 minutes of inactivity](https://render.com/docs/free#spinning-down-on-idle).

![TruthSync showing how the refund policy changes](docs/overview.png)

## Try the demo

1. Open the **60-second tour**. Switch between retail, shipping, HR and the experimental Spanish example. The public tour replays results generated with an isolated sample database.
2. Select **Publish v2 & recheck**. The live answer moves from verified to outdated. A second answer pinned to January stays verified. Inspect both versions and apply the proposed correction.
3. In **Time machine**, drag the date across December 1, 2026. In **Update impact**, compare the old and new text. A historical replay is labelled separately from an actual publication.
4. Ask the **AI playground** about refunds or gift cards. Compare monitoring with suggested corrections. Open **Why this verdict?** for decision details. Switch to **Knowledge base → Conflicts** to inspect the handbook and FAQ.
5. [Run locally](#run-locally) to use **My workspace** to add a policy, verify a batch and publish a later version under the same title. Inspect the review queue and the original answer in the audit log.

The demo contains 13 fictional source versions and 1,428 sample submissions with simulated timestamps. The verifier computes the results. Saved demo records are separate from your own workspace.

![TruthSync version comparison and impact report](docs/impact.png)

## Results at a glance

| Test | Measured result |
| --- | --- |
| Dated policy challenge | 67/84 correct vs 63/84 for a date-aware MiniLM baseline |
| Outdated detection | 100% precision, 75% recall, 85.71% F1 on 20 outdated positives |
| False verifications on the policy challenge | 0/63 for TruthSync and 5/63 for the date-aware baseline |
| Independent MultiNLI sample | 66.4% accuracy vs 82.6% for the undated classifier |
| Update replay | All four outdated sample answers verified after applying corrections |
| Local HTTP load | 720 requests, 0 failures, 1–32 concurrent clients, 705.89 ms p95 at 32 |

The project-authored policy challenge tests dates, conflicting sources and paraphrases. MultiNLI measures general language inference, where policy-specific filtering misses many contradictions. The results support a focused workflow with human review. Read the [methodology, limitations and errors](docs/benchmark.md) or inspect [all predictions](evaluation/results.json).

## Run locally

Use Python 3.12, Node.js 22.20+ and npm. On Windows PowerShell, run the following in the repository root.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.lock
.\.venv\Scripts\python download_model.py
npm ci
npm run build
npm start
```

On Linux or macOS replace `.\.venv\Scripts\python` with `.venv/bin/python`. The script verifies SHA-256 digests for about 217 MB of pinned tokenizers and ONNX models. Browse to [localhost](http://127.0.0.1:8000). Verification and the built-in chatbot work offline after setup. For hot reload, stop the production server and use `npm run dev`.

### Docker and hosting

- **Private workspace** — Copy `.env.example` to `.env`. Set two independently generated, long alphanumeric values for `POSTGRES_PASSWORD` and `TRUTHSYNC_KEY`. Run `docker compose up --build`. The app binds to loopback on port 8000 and uses PostgreSQL for My workspace.
- **[Static demo](docs/engineering.md#static-demo)** — The tour, dashboard and sample checks work while the free web service sleeps. The site sends new claims to the public verifier.
- **Read-only public demo** — The [Render blueprint](render.yaml) serves only a separate sample database. External models, saved submissions, document uploads, reviewer actions and private workspace endpoints are disabled. [Create a deployment from this repository](https://render.com/deploy?repo=https://github.com/AyushKumar-FSD/TruthSync). Check available RAM, account limits and ingress controls before sharing a public URL.
- **CI** — The [workflow](.github/workflows/ci.yml) builds the frontend, tests PostgreSQL and SQLite, runs browser tests and smoke-tests the Docker image. The deployment blueprint waits for successful checks once connected.

## Testing

| Command | What it runs |
| --- | --- |
| `npm test` | Unit, API, PDF and OCR, review, temporal, access control and background job tests |
| `npm run test:ui` | Playwright against a temporary workspace, with desktop and 390 px mobile checks |
| `npm run benchmark` | Four evaluation suites, policy replay, history scaling and HTTP load |

Set `TRUTHSYNC_TEST_DATABASE` to a **dedicated empty PostgreSQL database** to include its integration test. The test writes sample data there. For browser tests, build first and use installed Edge on Windows or run `npx playwright install chromium` on Linux. Install `requirements-benchmark.txt` into the same virtual environment for the independent dataset.

To reproduce the silent, captioned walkthrough, set `TOUR=1` when running the browser suite, then run `python -m evaluation.walkthrough` with FFmpeg on PATH or set `FFMPEG` to the executable path.

![TruthSync analytics on simulated activity](docs/dashboard.png)

## Technology and research

React, TypeScript and Vite serve the interface. FastAPI runs the verifier and review service. SQLite supports local operation, with PostgreSQL available for the shared workspace. CPU inference uses ONNX Runtime with [MiniLM for inference](https://huggingface.co/cross-encoder/nli-MiniLM2-L6-H768) and [multilingual MiniLM for retrieval](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2). Both model repositories identify Apache 2.0 licensing.

The claim-level evaluation draws on [Amazon RAGChecker](https://github.com/amazon-science/RAGChecker). The approach to historical evidence was inspired by [HoH](https://arxiv.org/abs/2503.04800). Independent inference labels come from [MultiNLI](https://huggingface.co/datasets/nyu-mll/multi_nli). This repository implements its own evaluation and reports its own measurements.
