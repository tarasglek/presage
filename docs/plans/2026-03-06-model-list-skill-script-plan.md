# Model List Skill Script Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Update the model-list skill so its main example is a shell + `jq` block that lists only `openai-codex` and `openrouter` models grouped by provider.

**Architecture:** Make a documentation-only change in `signal-agent-bridge/skills/model-list/SKILL.md`. Keep the canonical Deno RPC invocation, add a compact shell script as the primary example, and retain a shortened raw response reference below it.

**Tech Stack:** Markdown, shell, `jq`, Pi RPC mode.

---

### Task 1: Update the main example in the skill

**Files:**
- Modify: `signal-agent-bridge/skills/model-list/SKILL.md`

**Step 1: Read current skill content**

Confirm the current structure and exact text to replace.

**Step 2: Replace the numbered usage section with a shell + jq block**

Add a script that:
- sends `{"id":"req-1","type":"get_available_models"}` to Pi RPC
- uses `jq` to select providers `openai-codex` and `openrouter`
- groups models by provider
- prints `provider: model1, model2`

Expected script shape:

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

**Step 3: Keep a short raw response reference**

Retain a shortened JSON response example below the script for context.

### Task 2: Verify formatting and content

**Files:**
- Check: `signal-agent-bridge/skills/model-list/SKILL.md`

**Step 1: Re-read the edited file**

Confirm the script is readable and the provider filter is exactly:
- `openai-codex`
- `openrouter`

**Step 2: Verify output format textually**

Expected form:

```text
openai-codex: model1, model2
openrouter: modelA, modelB
```

**Step 3: Confirm no extra files were introduced**

This should remain a single-file skill edit.
