# Interactive mode (`presage-cli interactive`)

Interactive mode runs a JSON command loop over stdin/stdout.

- Input: one JSON object per line on stdin.
- Output: one JSON response per command on stdout.
- Supported commands:
  - `send`
  - `edit`
  - `delete`
  - `wait_for_one_message`

## Readiness and delivery semantics

Interactive mode starts with inbound alive but outbound *not ready*.

Before the initial receive queue has drained to `Received::QueueEmpty`, interactive mode must reject `send`, `edit`, and `delete` with `ok=false`. This means the command was not attempted because the receive side has not finished initial synchronization.

Outbound becomes ready only after the receive stream reaches `Received::QueueEmpty`. The `wait_for_one_message` command may observe that transition internally before it returns a user-visible message.

For outbound commands:
- `ok=true` means the command was accepted locally by Presage.
- `sent_timestamp` is the local timestamp/correlation handle for that accepted command.
- `ok=true` does *not* prove remote delivery.
- `ok=true` does *not* prove recipient UI visibility.
- `ok=true` does *not* prove that any receipt was observed.

## Commands

### `send`

Input:

```json
{"command":"send","recipient_service_id":"<service-id>","message":"<text>","attachment_filepaths":[]}
```

Behavior:

- Attempts to send one message plus optional attachments.
- Before initial sync is complete, rejects the command with:
  - `ok=false`
  - `details="initial sync incomplete; run wait_for_one_message until queue is ready"`
- If send fails after being attempted, interactive mode marks `outbound_valid=false` and sets `send_paused=true`.
- While paused, additional outbound commands are rejected until `wait_for_one_message` succeeds.

### `edit`

Input:

```json
{"command":"edit","recipient_service_id":"<service-id>","target_sent_timestamp":1718380000000,"message":"<updated text>"}
```

Behavior:

- Attempts to send one edit for a previously-sent message.
- Uses the same readiness gating and pause behavior as `send`.

### `delete`

Input:

```json
{"command":"delete","recipient_service_id":"<service-id>","target_sent_timestamp":1718380000000}
```

Behavior:

- Attempts to send one delete for a previously-sent message.
- Uses the same readiness gating and pause behavior as `send`.

### `wait_for_one_message`

Input:

```json
{"command":"wait_for_one_message"}
```

Behavior:

- Blocks until one incoming message is received/decrypted, while also consuming internal sync markers such as `Received::QueueEmpty`.
- On success sets `inbound_valid=true` and clears pause (`send_paused=false`).
- `Received::QueueEmpty` alone can make outbound ready even if no human-visible inbound message has arrived yet.

## Response format

Every command returns:

```json
{
  "ok": true,
  "command": "send|edit|delete|wait_for_one_message|invalid",
  "outbound_valid": true,
  "inbound_valid": true,
  "send_paused": false,
  "details": null,
  "message": null,
  "sent_timestamp": 1718380000000
}
```

Field meanings:
- `details` contains diagnostics on errors.
- `message` is populated only for successful `wait_for_one_message` responses that return a user-visible incoming message.
- `sent_timestamp` is populated only for successful outbound commands.

## Examples

```md
### Example 1: startup send rejected until initial sync is ready

> {"command":"send","recipient_service_id":"6f8e7b2d-1234-4f61-9b2a-6e95f0d8a111","message":"hello too early"}
< {"ok":false,"command":"send","outbound_valid":false,"inbound_valid":true,"send_paused":false,"details":"initial sync incomplete; run wait_for_one_message until queue is ready","message":null,"sent_timestamp":null}

> {"command":"wait_for_one_message"}
< {"ok":true,"command":"wait_for_one_message","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":null,"message":{"from":"ACI:2a1f...","thread_kind":"contact","thread_id":"ACI:2a1f...","sent_timestamp":1718380000100,"kind":"text","text":"hi back","attachment_count":0,"has_audio_attachment":false,"attachments":[]},"sent_timestamp":null}

> {"command":"send","recipient_service_id":"6f8e7b2d-1234-4f61-9b2a-6e95f0d8a111","message":"hello after sync"}
< {"ok":true,"command":"send","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":null,"message":null,"sent_timestamp":1718380000200}
```

```md
### Example 2: send fails after readiness, client pauses outbound, then resume after inbound

> {"command":"send","recipient_service_id":"ACI:bad-or-stale-session-id","message":"are you there?"}
< {"ok":false,"command":"send","outbound_valid":false,"inbound_valid":true,"send_paused":true,"details":"send failed; wait_for_one_message required: libsignal-service sending error: ...","message":null,"sent_timestamp":null}

> {"command":"delete","recipient_service_id":"1c9d7c3e-aaaa-4ed6-b123-cdef98765432","target_sent_timestamp":1718380000200}
< {"ok":false,"command":"delete","outbound_valid":false,"inbound_valid":true,"send_paused":true,"details":"send is paused; run wait_for_one_message first","message":null,"sent_timestamp":null}

> {"command":"wait_for_one_message"}
< {"ok":true,"command":"wait_for_one_message","outbound_valid":false,"inbound_valid":true,"send_paused":false,"details":null,"message":{"from":"ACI:2a1f...","thread_kind":"contact","thread_id":"ACI:2a1f...","sent_timestamp":1718380000300,"kind":"other","text":null,"attachment_count":0,"has_audio_attachment":false,"attachments":[]},"sent_timestamp":null}

> {"command":"edit","recipient_service_id":"1c9d7c3e-aaaa-4ed6-b123-cdef98765432","target_sent_timestamp":1718380000200,"message":"retry after inbound"}
< {"ok":true,"command":"edit","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":null,"message":null,"sent_timestamp":1718380000400}
```

```md
### Example 3: malformed input

> {"command":"send","recipient_service_id":123,"message":"oops"}
< {"ok":false,"command":"invalid","outbound_valid":false,"inbound_valid":true,"send_paused":false,"details":"invalid JSON command: invalid type: integer `123`, expected a string at line 1 column ...","message":null,"sent_timestamp":null}
```

```md
### Example 4: unknown command

> {"command":"list_contacts"}
< {"ok":false,"command":"invalid","outbound_valid":false,"inbound_valid":true,"send_paused":false,"details":"invalid JSON command: unknown variant `list_contacts`, expected `send`, `edit`, `delete`, or `wait_for_one_message` at line 1 column ...","message":null,"sent_timestamp":null}
```
