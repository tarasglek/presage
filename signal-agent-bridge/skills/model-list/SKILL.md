---
name: model-list
description: List configured pi models by running pi in RPC mode and calling get_available_models.
---

# Model List (RPC)

Use this skill to quickly list available models from pi.

## Steps

1. Start pi in RPC mode (no session needed):

```bash
pi --mode rpc --no-session
```

2. Send RPC command on stdin:

```json
{"id":"req-1","type":"get_available_models"}
```

3. Read response from stdout and extract `data.models`.

Expected response shape:

```json
{
  "id": "req-1",
  "type": "response",
  "command": "get_available_models",
  "success": true,
  "data": {
    "models": [
      {
        "provider": "openai",
        "id": "gpt-5",
        "name": "GPT-5"
      }
    ]
  }
}
```

## Optional follow-ups

- Current active model:

```json
{"id":"req-2","type":"get_state"}
```

- Switch model:

```json
{"id":"req-3","type":"set_model","provider":"openai","modelId":"gpt-5"}
```
