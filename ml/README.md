# Machine learning evidence and limitations

The browser isolation forest is genuinely fitted to the imported checkpoint history on demand. No external API, private keys, remote inference, or pretrained weights are required. Each fit uses 64 randomized trees, six aggregate event features, at most 512 complete 16-block windows, a fixed seed and chronological training/calibration/target separation. Empty windows within the inferred observed interval are retained; partial edge windows are omitted. Insufficient, sparse or constant history produces abstention. The anomaly score ranks isolation, not attack likelihood. Feature comparisons are descriptive, not causal attributions. The checkpoint checksum is not proof of provenance and contaminated history can bias the model.

The unit tests use deterministic synthetic fixtures only; they demonstrate mechanics and rejection behavior, not real-chain accuracy, precision, recall or detection quality.

## Public supervised research candidate

Alsunaidi, S., Aljamaan, H. and Hammoudeh, M. (2026), DIVE: A Multi-Label Smart Contract Vulnerability Dataset, Scientific Data 13:664, DOI 10.1038/s41597-026-07025-5. Dataset DOI 10.5281/zenodo.18519253; CC BY 4.0 according to the publication. The paper describes 22,330 verified Ethereum smart contracts and aggregated vulnerability labels from analysis tools. These are not guaranteed ground truth or event-level incident labels. No dataset bytes were retrieved and no supervised model was trained on DIVE in this revision.

For future supervised training, use only approved offline contract artifacts and numeric pre-deployment features; record dataset version and checksums, strip identifiers and label-derived features, group related bytecode families before splitting, retain a chronological external holdout, report per-class precision/recall, PR-AUC and false positives, and reject unsupported inputs. Do not apply vulnerability labels to administrative event anomalies. No raw vulnerable contracts or third-party dataset records are redistributed here.

## Supervised baseline

The offline numeric trainer implements three regularized multi-label logistic heads, family-disjoint chronological splits, train-only scaling, validation threshold selection, test metrics, per-label abstention and checksummed model manifests. See [dataset schema](dataset-schema.md). Synthetic fixtures verify mechanics; no DIVE-trained weights or real-world performance are claimed. The model is research-only, not deployed as a contract scanner.

## Optional local language model

See [local assistant](local-assistant.md) for model provisioning and evidence-bound reports. This is constrained LLM-assisted prioritization, not free-form vulnerability diagnosis. No model weights or real-model benchmark results are bundled.

## Real-data neural benchmark

The separate [Farrugia account-label benchmark](real-benchmark.md) was actually executed on 4,681 historical Ethereum account records (4,626 after cleaning). It includes three seeds, the same held-out test set for the neural and logistic models, validation-only early stopping and threshold selection, and aggregate confusion/ROC/PR/Brier metrics in [results](real-benchmark-results.json). It does not train the DIVE contract-vulnerability heads or establish real-world attack detection accuracy. Reproduction requires a separately authorized copy of the pinned source; no raw data or weights are distributed. CI checks the report arithmetic and runner rejection behavior, not a fresh external data training run.
