# Local model-assisted evidence review

The optional assistant uses a separately installed Ollama runtime via a fixed loopback address. It asks an actual language model to prioritize vetted defensive review checks, not to invent exploit findings. The structured output is validated locally and the report is rendered from approved guidance. No free-form generated text, tools, wallet functionality, or remote model is permitted. The model sees only event category and curated guidance, not addresses, transaction hashes, private notes or contract source. A model tag and exact digest from the installed model list must be provided; the digest is checked before and after inference. These checks do not attest a malicious or compromised local daemon.

Official references: https://docs.ollama.com/api/chat, https://docs.ollama.com/api/tags, https://docs.ollama.com/faq. Example supported models: qwen3:4b-instruct, qwen3.5:4b, qwen3.5:9b. See https://ollama.com/library/qwen3.5 for model sizes. Do not infer that a model has been evaluated from its presence in the allowlist.

Operator prerequisites: install the runtime and selected model yourself, disable cloud features (OLLAMA_NO_CLOUD=1, verify startup log), bind only to loopback, restrict runtime egress after provisioning, confirm license and digest. No model weights are bundled, and SecureChain does not install or download them. Check the model digest with the documented local /api/tags endpoint.

Usage:
```
node ml/review.mjs checkpoint.json "CHAIN:TX_HASH:LOG_INDEX" new-review.json qwen3:4b-instruct EXACT_DIGEST --confirm-local-only
```

The checkpoint must pass local schema and checksum checks. Output cannot overwrite an existing report. If the local model is absent, untrusted, or produces unsupported output, the result explicitly says deterministic_non_ai. Even successful inference only ranks review checks. It is not a vulnerability finding, threat confirmation or model accuracy result.

CI uses mocked model HTTP responses to exercise the actual adapter and its rejection/fallback behavior. A real local model and hardware are not available in the implementation environment, so live inference quality and ranking usefulness remain unverified. Public dataset training also remains outstanding.

To view the report in the console, import the same checkpoint, select its event, then import the assistant JSON in the Local model review panel. Browser validation checks exact evidence binding, checksum, approved guidance and schema. The displayed model identity is an unauthenticated claim in a local archive, not a signed attestation.
