# Model List Skill Design

## Goal
Update `signal-agent-bridge/skills/model-list/SKILL.md` so the primary usage example is a small shell + `jq` block that lists only `openai-codex` and `openrouter` models grouped as `provider: model1, model2`.

## Approach
Use the canonical Pi RPC invocation via:

```bash
deno run -A npm:@mariozechner/pi-coding-agent --mode rpc --no-session
```

Pipe a `get_available_models` RPC request into Pi, then use `jq` to:
- select only providers `openai-codex` and `openrouter`
- group models by provider
- render one compact line per provider

## Output Format
Examples:

```text
openai-codex: gpt-5.1, gpt-5.2-codex, gpt-5.3-codex
openrouter: openai/gpt-5, anthropic/claude-sonnet-4, qwen/qwen3-coder
```

## Notes
- Keep the script inline in the skill file.
- Keep a shorter raw RPC response example as reference.
- No supporting script file is needed.
