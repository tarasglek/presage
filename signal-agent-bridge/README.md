# signal-agent-bridge

Signal ↔ pi coding agent bridge using pi RPC mode.

## Runtime

The bridge launches pi as a subprocess in RPC mode:

`deno run -A npm:@mariozechner/pi-coding-agent --mode rpc --session-dir ./pi-sessions/ --continue`

## Controls in Signal

- `/new` — start fresh session
- `/abort` — abort current run
- `/cd <path>` — change cwd and reset session
- `/pwd` — show current cwd
- `/ls [path]` — run `ls -la` and reset session
- `/steer <message>` — explicitly queue steering message

Default behavior:
- If agent is idle: incoming message is sent as normal prompt
- If agent is busy/streaming: incoming message is sent as steering message

## Logging

At debug level, bridge logs:
- raw presage JSON lines read from `presage --json sync -q`
- raw pi RPC JSON lines from pi stdout

Raw JSON is logged to console only (not sent to Signal).

## Error handling

Bridge loop/runtime errors are logged to the bridge console.
They are not forwarded back to Signal.
