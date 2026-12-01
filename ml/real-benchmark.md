# Real Ethereum research benchmark

Executed on the original Farrugia repository's pinned Complete.csv, with 4,681 rows (2,502 normal-tagged and 2,179 illicit-tagged per publisher). See real-benchmark-results.json for the measured aggregate metrics. No source rows, addresses or trained weights are published. No explicit data license was found; further redistribution and deployment require review.

The model is a real two-hidden-layer tanh neural network (8–16–8–1), trained by backpropagation with mini-batch SGD. A logistic baseline uses the same splits and preprocessing. Three fixed initialization seeds are evaluated with the same held-out partition, not three independent test datasets. Threshold selection and early stopping use validation only. Address duplicates and identical-feature groups are controlled; ambiguous feature groups are excluded. Only timing/count aggregates are used; identifiers and flags are excluded from features.

Reproduce locally with a separately obtained, authorized copy of the pinned CSV: node ml/real-benchmark.mjs Complete.csv new-report.json. The CLI checks the expected Git blob hash before training. The initial benchmark used the pinned GitHub file retrieval, not a separate local checksum calculation.

The data is historical account-level aggregate data, not contract vulnerabilities or live events. There are no reliable temporal or related-entity groups. The study is retrospective and can be affected by label noise, campaign leakage and excluded ambiguous samples. Do not use scores to accuse individuals or make automatic enforcement decisions. No model is deployed or bundled. Independent temporal validation remains required.

Future benchmark reruns include validation-only temperature scaling selected by negative log likelihood and before/after Brier, log loss, equal-width-bin calibration error, and reliability counts for validation and held-out test partitions. These diagnostics do not make the historical data independent or prospective. The previously published report is unchanged; no calibrated real-data result is claimed until an authorized rerun is performed.
