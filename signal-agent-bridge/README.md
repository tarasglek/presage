# signal-agent-bridge

Signal ↔ pi coding agent bridge using pi RPC mode.

Uses transcription skill at `/home/taras/.pi/agent/skills/skills/transcription` for quick TL;DR voice-note transcription via `ffmpeg` + `whisper`.

## Runtime

The bridge launches pi as a subprocess in RPC mode:

`deno run -A npm:@mariozechner/pi-coding-agent --mode rpc --session-dir ./pi-sessions/ --continue`

## Controls in Signal

- `/new` — start fresh session
- `/abort` — abort current run
- `/cd <path>` — change cwd and reset session
- `/pwd` — show current cwd
- `/ls [path]` — run `ls -la` and reset session

Default behavior:

- If agent is idle: incoming message is sent as normal prompt
- If agent is busy/streaming: incoming message is sent as steering message

## Logging

At debug level, bridge logs:

- raw presage interactive JSON lines (`presage interactive`)
- raw pi RPC JSON lines from pi stdout

Raw JSON is logged to console only (not sent to Signal).

## Inbound message handling

Bridge now prefers structured `message` payloads from `presage-cli interactive`.
Legacy `details` string parsing remains as a compatibility fallback.

For attachment-only incoming messages:

- audio attachments are downloaded by `presage-cli interactive` and mapped to `[voice note received: <file_path>]` when available
- other attachments are mapped to `[attachment message received: N attachment(s)]`

## Error handling

Bridge loop/runtime errors are logged to the bridge console. They are not
forwarded back to Signal.
