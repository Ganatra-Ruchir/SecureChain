# SecureChain

**Local, read-only smart contract monitoring and evidence-based security investigations for developers and security analysts.**

[![Automation tests](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/automation.yml/badge.svg?branch=main)](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/automation.yml)
[![Browser checks](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/browser.yml/badge.svg?branch=main)](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/browser.yml)
[![Contract checks](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/contracts.yml/badge.svg?branch=main)](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/contracts.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Quick start](#quick-start) · [Architecture](#how-it-works) · [Feature status](#feature-status) · [Research](#research-results) · [Documentation](#documentation)

## Why SecureChain?

A contract upgrade, pause or ownership change can be routine maintenance or a reason to investigate. Raw blockchain logs rarely explain which. SecureChain compares observations from two data providers, groups related evidence and helps you keep a record of what was reviewed and why.

It is intended for local, authorized reviews of EVM-compatible contracts. No wallet, signing keys or cloud account is required. **Development-stage software; not an audited security service.**

![SecureChain evidence console with its sample workspace](docs/images/console-overview.jpg)

*Actual application screenshot using fictional sample data, not live blockchain activity.*

## Quick start

### 1. Try the console

Install Git and Python 3. No JavaScript package installation is required for the browser console.

```bash
git clone https://github.com/Ganatra-Ruchir/SecureChain.git
cd SecureChain
python3 -m http.server 8000 --bind 127.0.0.1 --directory frontend
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) and select **Explore sample workspace**. The fictional sample cannot be exported as real evidence. Serve only the frontend directory, never the repository root or private data folders.

### 2. Configure authorized monitoring

Use Node.js 22 or newer. Copy the supplied [monitor.example.json](monitor.example.json) into a private configuration file:

```bash
mkdir -p -m 700 operations/local
cp monitor.example.json monitor.local.json
```

`monitor.example.json`:

```json
{
  "checkpoint": "operations/local/state.json",
  "startHeight": 1000,
  "primary": "https://primary.example.invalid",
  "witness": "https://witness.example.invalid",
  "cycles": 3,
  "intervalMs": 15000,
  "policy": {
    "chainId": 1,
    "contracts": [
      "0x0000000000000000000000000000000000000000"
    ],
    "events": [
      {
        "kind": "ownership_changed",
        "topic": "0x0000000000000000000000000000000000000000000000000000000000000000"
      }
    ]
  }
}
```

The file is a template, not a ready-to-run live configuration. Replace **both** placeholder endpoints with public HTTPS RPC URLs from independently operated, approved providers. Replace the starting block, chain ID, zero address and zero topic with values for your authorized scope. Confirm the event topic against the reviewed contract ABI (the contract's interface). The placeholder endpoints are deliberately rejected before network access.

| Setting | Meaning |
| --- | --- |
| `checkpoint` | Private file that records verified progress and observations. |
| `startHeight` | First block to check; changing it changes the monitoring scope. |
| `primary`, `witness` | Two approved RPC endpoints on distinct hosts; distinct hosts alone do not establish independence. |
| `cycles`, `intervalMs` | 1–100 serial cycles; 1,000–3,600,000 ms between cycles. |
| `policy` | Chain ID, 1–100 authorized contract addresses, 1–3 distinct event topics. |

Supported kinds: `ownership_changed`, `contract_paused`, `contract_upgraded`.

### 3. Run and investigate

After replacing the placeholders:

```bash
node automation/monitor.mjs monitor.local.json
```

Example output (illustrative, fictional block hash; not a live run):

```json
{"status":"waiting_for_finality","nextHeight":1000}
{"height":1000,"blockHash":"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","newEvents":0,"totalEvents":0,"source":"two_provider_agreement_not_consensus_proof","status":"checkpoint_advanced"}
```

Each line is a separate JSON result. When neither provider has reached the next finalized block, the monitor waits without advancing. If both agree, it saves the next block and its matching observations. On disagreement or invalid state it stops for review rather than resetting.

Import the resulting checkpoint file in the console, select an observation, and create a case. Assign an owner, attach related evidence and record a resolution. Export the case ledger to retain browser edits.

### 4. Run the checks

```bash
node --test automation/*.test.mjs
```

Browser integration tests (from the repository root):

```bash
cd browser
npm install --ignore-scripts
npx --no-install playwright install chromium
node smoke.mjs
```

See the [contract test guide](contract-checks/README.md) for offline Foundry checks.

## How it works

```mermaid
flowchart TD
    P["Authorized contracts and events"]
    A["RPC provider A"]
    B["RPC provider B"]
    V{"Finalized blocks and logs agree?"}
    S["Wait or stop for review"]
    C["Local checkpoint"]
    H["Historical recheck"]
    E["Evidence console"]
    M["Local anomaly analysis"]
    I["Investigation and case management"]
    L["Local case ledger"]
    R["Independently retained anchor"]
    O["Private report or recovery"]
    P --> A
    P --> B
    A --> V
    B --> V
    V -->|Yes| C
    V -->|Not ready or disagreement| S
    C --> H
    C --> E
    E --> M
    E --> I
    I -->|Export| L
    R -->|Verify| L
    L --> O
```

Monitoring and review are separate. The console reads local files, and the command-line workspace provides durable local storage. Agreement between two providers is useful evidence, not independent proof of blockchain consensus.

## Feature status

### Working

Implemented and internally tested, with the boundaries below.

| Feature | What you can do |
| --- | --- |
| Read-only monitoring | Compare two providers' finalized blocks and logs within your authorized scope. |
| Historical evidence checks | Recheck up to 100 selected historical blocks, including blocks with no logs. |
| Evidence console | Search, filter, review and export observation history. |
| Case management | Assign owners, add notes, attach evidence, resolve and reopen cases. |
| Cross-contract grouping | Review observations from different contracts in the same transaction together. |
| Investigation Lens | Find related transactions and nearby events on the same contract, with reasons and a timeline. |
| Local recovery and reports | Check ledger history against a separately retained record, restore to a new file and generate private reports. |
| Offline contract checks | Compare a compiled contract interface with an approved list; run synthetic Solidity fixture tests. |

![Actual Investigation Lens with a fictional case timeline and related observations](docs/images/investigation-lens.jpg)

*Select a case, choose a block window and find related evidence. These are review leads, not confirmed threats.*

```mermaid
stateDiagram-v2
    [*] --> Open: Link evidence
    Open --> Investigating: Assign owner and record reason
    Investigating --> Investigating: Add notes or evidence
    Investigating --> Resolved: Record resolution
    Resolved --> Investigating: Reopen with reason
```

### Experimental

| Research feature | Current evidence |
| --- | --- |
| Local anomaly model | Fits an isolation forest to imported history; can decline to score sparse data. Synthetic tests verify the mechanics, not real attack detection. |
| Supervised numeric models | Research trainer and evaluation pipeline with time-separated, contract-family-aware test splits. No independently validated vulnerability model is bundled. |
| Local language-model assistant | Optional evidence-linked review ordering and a deterministic fallback. Requires a separately installed model; real-model inference and quality have not been independently verified. |
| Historical neural network | Recorded retrospective account-label experiment; not deployed in the monitor. |

### Not done

- Authorized live-chain validation and independently measured detection effectiveness.
- External security audit, production uptime, large-scale recovery and authenticated multi-user operation.
- Historical incident replay with independent labels, independently validated AI, and signed release provenance.

## Research results

**89.4% mean held-out accuracy for the neural network versus 74.3% for the logistic baseline**, on one retrospective Ethereum account-label dataset. This is not live fraud detection or smart-contract vulnerability accuracy.

![Recorded historical research comparison chart](docs/images/research-benchmark.svg)

The experiment used 4,681 account records (4,626 after cleaning), including 818 held-out records shared by both models over three seeds.

| Mean test metric | Logistic baseline | Neural network |
| --- | ---: | ---: |
| Accuracy | 74.3% | 89.4% |
| Precision | 68.5% | 84.0% |
| Recall | 67.0% | 90.3% |
| F1 | 67.1% | 87.0% |
| Average precision | 73.0% | 94.0% |
| ROC AUC | 80.5% | 95.7% |
| Brier score (lower is better) | 0.176 | 0.076 |

The source has noisy labels and no explicit repository license. Related accounts may cross partitions; no independent temporal evaluation was completed. No raw dataset or trained weights are redistributed. See the [experiment](ml/real-benchmark.md), [recorded results](ml/real-benchmark-results.json) and [evaluation protocol](ml/dataset-schema.md).

## Testing and evidence

A verified integrated baseline is [PR #13](https://github.com/Ganatra-Ruchir/SecureChain/pull/13), merged at [8bbd0ed](https://github.com/Ganatra-Ruchir/SecureChain/commit/8bbd0ed52b101a8f2712732619f2d84e3ed36bfa).

| Check | Recorded evidence |
| --- | --- |
| Regression suite | [92 passed, 0 failed](https://github.com/Ganatra-Ruchir/SecureChain/actions/runs/46792474021) |
| Browser | [Mobile and desktop, review, case workflows, export/restore and no external network](https://github.com/Ganatra-Ruchir/SecureChain/actions/runs/46792474052) |
| Solidity fixture | [Three synthetic fixture tests, 128 invariant sequences × depth 32, 256 fuzz cases](https://github.com/Ganatra-Ruchir/SecureChain/actions/runs/46792474056) |
| Artifact checks | Tested console assets and generated browser-toolchain dependency inventory; separate checksum verification. |

Counts refer to the cited baseline. The badges and [Actions](https://github.com/Ganatra-Ruchir/SecureChain/actions) reflect subsequent runs. Tests are not an audit or proof of production readiness.

## Security and limitations

- Use only explicitly authorized contract addresses and approved RPC providers. No wallet, private keys, signing, transaction execution or automatic remediation.
- Local checksums detect corruption, not authenticated identity. Rollback detection requires an independently retained trusted anchor; an anchor must be reviewed and advanced after each local write.
- Browser changes are session-only until exported; browser review does not enforce external anchors. The CLI requires a trusted POSIX filesystem and private directory.
- Private reports omit raw logs and free text but still contain linkable transaction and contract identifiers. Do not publish them or private configuration.
- A related observation or anomaly is a review signal, not proof of malicious behaviour. No observations does not mean a contract is safe.

Report security concerns privately to the maintainer or via GitHub private vulnerability reporting if enabled. Do not post sensitive evidence in a public issue.

## Documentation

| Guide | Contents |
| --- | --- |
| [Monitoring](automation/README.md) | Configuration, read-only RPC, checkpoints and historical rechecks. |
| [Console](frontend/README.md) | Local browser review and export. |
| [Operations](operations/README.md) | Case ledger, anchors, recovery, reporting and Investigation Lens. |
| [Machine learning](ml/README.md) | Model methodology, research and evaluation boundaries. |
| [Local assistant](ml/local-assistant.md) | Optional model setup and fallback. |
| [Contract checks](contract-checks/README.md) | Local compiled interface and invariant checks. |
| [Legacy files](legacy/README.md) | Archived, unsupported Docker and frontend scaffolding. |

The active monitor and console use Node.js and browser APIs without third-party runtime packages. Playwright and Foundry are test tools. Archived scaffolding is not part of the supported runtime.

## License

[MIT](LICENSE).
