# Evaluation report

Measured on 25 December 2026 on Windows AMD64 with 16 logical processors and Python 3.12.10. The [raw report](../evaluation/results.json) includes predictions for all 656 cases, input text for the policy sets and pair IDs for the independently labelled material. Open **Benchmarks** to change dataset, choose a method and click any confusion matrix cell.

## Where temporal checks help

| Dataset | Cases | Undated MiniLM | Dated MiniLM | Keyword | Semantic | Hybrid |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Development policies | 48 | 60.4% | 93.8% | 100% | 79.2% | 100% |
| Library policies | 24 | 58.3% | 87.5% | 95.8% | 83.3% | 95.8% |
| Policy challenge | 84 | 35.7% | 75.0% | 78.6% | 69.0% | **79.8%** |
| MultiNLI | 500 | **82.6%** | 61.6% | 59.6% | 57.4% | 66.4% |

The challenge is the most relevant of these tests for dated policies. TruthSync got 67 of 84 cases right, four more than dated MiniLM and one more than keyword retrieval. The small gap and repeated templates warrant caution. For applications where CPU cost matters, measure the keyword variant on your own policies.

The undated baseline classifies the best lexical hit with a local MiniLM cross-encoder. It has no outdated class. The stronger baseline filters by date and tests the highest-ranking historical hit when the current one contradicts a claim. Keyword, semantic and hybrid retrieval use the same policy rules, source priorities and inference model. All five run on identical examples.

### Policy challenge

The [generator](../evaluation/datasets.py) prepares 24 document versions, 10 policy domains with eight cases each and four special cases covering exceptions, authority ties and day qualifiers. These examples are project-authored. The development and library sets are regression tests and have also informed implementation.

| Metric | Dated baseline | TruthSync |
| --- | ---: | ---: |
| Outdated accuracy, one vs rest | 90.48% | 94.05% |
| Outdated precision | 92.86% | 100% |
| Outdated recall | 65% | 75% |
| Outdated F1 | 76.47% | 85.71% |
| Contradiction accuracy, one vs rest | 91.67% | 94.05% |
| False verifications among 63 negatives | 5 | 0 |
| Mean verification time with caches cleared | 7.969 ms | 12.550 ms |
| Mean time for immediate repeat | 0.039 ms | 0.102 ms |

Outdated detection had 15 true positives, 5 misses and 0 false positives. Zero observed false verifications does not establish a zero error rate. The citation check found the required source versions on **46 of 62** eligible claims. It checks the title and active version, plus the previous version for outdated claims. It counts missing evidence as a miss. It does not grade the quality of the quotation.

One failure involved “The laptop loan period is 48 hours.” The source switched from 48 to 72 hours. TruthSync abstained on the paraphrase, missing a stale answer. Other misses involved advance notice and collection deadlines. Preserve review for unresolved cases.

### Independent general inference check

The [MultiNLI](https://huggingface.co/datasets/nyu-mll/multi_nli) mismatched validation split supplies 100 labelled premise–hypothesis pairs from each of five genres. Sampling orders pair IDs by MD5 for deterministic selection. The download is revision-pinned and checked with SHA-256. Entailment maps to verified, neutral to unsupported and contradiction to contradiction. Each example uses a single premise and has no temporal label.

The undated classifier got 413 of 500 right. TruthSync got 332 right, with **6 false verifications out of 323 negatives** compared with 18 for undated MiniLM. TruthSync missed 105 of 163 contradictions. Its conservative policy filters can lose valid inferences. Keep the application focused on policy evidence. Independent evaluation of historical policy changes remains open.

## Update and latency tests

Four previously verified sample answers became outdated after four policy replacements. Replaying and validating all four suggested corrections left zero outdated answers in this fixture. This is a scripted test, with no claim of reduced production incidents.

| Stored responses | Distinct texts | Changed | Recheck time |
| ---: | ---: | ---: | ---: |
| 100 | 4 | 100 | 51.41 ms |
| 1,000 | 4 | 1,000 | 78.44 ms |
| 5,000 | 4 | 5,000 | 217.81 ms |
| 100 | 100 | 100 | 84.53 ms |

The first three trials reuse four texts. The last combines the same four underlying claims into distinct four-statement answers. Rechecks run inside an in-memory SQLite transaction with a built index, cleared model-result caches and within-run memoization. These figures exclude queue delay, index creation, network time and durable disk commit.

| Concurrent clients | HTTP requests | Errors | Requests/s | Mean | p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 144 | 0 | 28.4 | 35.05 ms | 65.68 ms |
| 4 | 144 | 0 | 64.6 | 61.38 ms | 105.48 ms |
| 8 | 144 | 0 | 84.0 | 91.11 ms | 173.32 ms |
| 16 | 144 | 0 | 82.9 | 172.06 ms | 391.12 ms |
| 32 | 144 | 0 | 56.6 | 433.21 ms | 705.89 ms |

These are short loopback tests against one Uvicorn process with real SQLite writes. Each level warms the same 48 cases before the series, then submits each case three times per level. At 32 clients latency rose and throughput fell. The tested concurrency is not a maximum user count. Model startup and source indexing are excluded from per-claim means. Hardware contention and caches affect latency.

## Reproduce

Install the runtime as described in the [README](../README.md). Then run the following from the project root.

```powershell
.\.venv\Scripts\python -m pip install -r requirements-benchmark.txt
npm run benchmark
```

The first run downloads the pinned MultiNLI validation file into the ignored test directory. The benchmark uses temporary databases and replaces the local results JSON. To rerun the load, update and history experiments while retaining existing classifier measurements, run `.\.venv\Scripts\python -m evaluation.benchmark --timings-only`. The archived [early baseline](../evaluation/initial-results.json) predates the new retrieval methods and has a different evaluation scope.
