---
name: model-list
description: Use when listing pi models and you want a compact RPC-based summary of openai-codex and openrouter models.
---

# Model List (RPC)

Use this skill to quickly list Pi models for the `openai-codex` and `openrouter` providers in a compact format.

## Quick script

```bash
#!/usr/bin/env bash
set -euo pipefail

printf '%s\n' '{"id":"req-1","type":"get_available_models"}' \
  | deno run -A npm:@mariozechner/pi-coding-agent --mode rpc --no-session \
  | jq -r '
      .data.models
      | map(select(.provider == "openai-codex" or .provider == "openrouter"))
      | sort_by(.provider, .id)
      | group_by(.provider)
      | .[]
      | "\(.[0].provider): \([.[].id] | join(", "))"
    '
```

