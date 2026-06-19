# signal-agent-bridge

Signal ↔ pi coding agent bridge using pi RPC mode.

Uses bridge-local skills and explicitly passed global skills when launching Pi. By default the bridge passes:
- `./skills`
- `~/.pi/agent/skills`

## Running the Bridge

The bridge is designed to run as a systemd user service.

1.  **Build the CLI**: `deno task build-cli`
2.  **Install/Update and Start**: `deno task install-service`
3.  **View Logs**: `journalctl --user -u signal-agent-bridge.service -f`

## Runtime

The bridge launches pi as a subprocess in RPC mode using the canonical Deno npm entrypoint.

Pi config is isolated under `signal-agent-bridge/.pi/agent/` via `PI_CODING_AGENT_DIR`. On startup, the bridge mirrors the global `~/.pi/agent` config directory into the bridge-local `.pi/agent`, creating symlinks for all entries except `settings.json`, which stays local.

It also exports `ATTACHMENT_DIR` to the pi process (default: `./attachment-outbox`) so skills can stage outgoing files for Signal delivery.

`deno run -A npm:@mariozechner/pi-coding-agent --mode rpc --session-dir ./pi-sessions/ --continue`

## Controls in Signal

- `/cli` — show a local `pi` command to continue the current session outside Signal, then start fresh in Signal
- `/new` — start fresh session
- `/abort` — abort current run
- `/cd <path>` — change cwd and reset session
- `/pwd` — show current cwd
- `/ls [path]` — run `ls -la` and reset session

Default behavior:

- If agent is idle: incoming message is sent as normal prompt
- If agent is busy/streaming: incoming message is sent as steering message

## Logging

Default operator logging is journald-first and content-safe.

In normal mode:
- journald shows compact operator events such as `incoming_message_accepted`, `prompt_start`, `prompt_agent_end`, `prompt_work_queue_drained`, `prompt_end`, `tool_result_forwarded`, `signal_send_start`, `signal_send_end`, and `bridge_error`
- journald does not include raw user text, raw assistant text, raw tool output, raw Pi RPC lines, or raw Presage JSON lines
- transcript content remains in `pi-sessions/*.jsonl`

Optional trace mode:
- enable with `SIGNAL_AGENT_TRACE_LOG=1`
- raw Presage and Pi RPC payload lines are written to `./logs/trace.log` relative to the bridge attachment-dir parent
- journald remains compact even when trace mode is enabled
- trace logs may contain sensitive content and should be used only for short-lived debugging

## Inbound message handling

Bridge now prefers structured `message` payloads from `presage-cli interactive`.
Legacy `details` string parsing remains as a compatibility fallback.

For attachment-only incoming messages:

- audio attachments are downloaded by `presage-cli interactive` and mapped to `[voice note received: <file_path>]` when available
- other attachments are mapped to `[attachment message received: N attachment(s)]`

## Error handling

Bridge loop/runtime errors are logged to the bridge console. They are not
forwarded back to Signal.
