# Interactive mode (`presage-cli interactive`)

Interactive mode runs a JSON command loop over stdin/stdout.

- Input: one JSON object per line on stdin.
- Output: one JSON response per command on stdout.
- Supported commands only:
  - `send`
  - `wait_for_one_message`

## Commands

### `send`

Input:

```json
{"command":"send","recipient_service_id":"<service-id>","message":"<text>"}
```

Behavior:

- Attempts to send one message.
- If send fails, interactive mode marks `outbound_valid=false` and sets `send_paused=true`.
- While paused, additional `send` commands are rejected until `wait_for_one_message` succeeds.

### `wait_for_one_message`

Input:

```json
{"command":"wait_for_one_message"}
```

Behavior:

- Blocks until one incoming message is received/decrypted.
- On success sets `inbound_valid=true` and clears pause (`send_paused=false`).

## Response format

Every command returns:

```json
{
  "ok": true,
  "command": "send|wait_for_one_message|invalid",
  "outbound_valid": true,
  "inbound_valid": true,
  "send_paused": false,
  "details": null
}
```

`details` contains diagnostics on errors and brief message summary for `wait_for_one_message`.

## Examples

```md
### Example 1: successful send, then wait for one message

> {"command":"send","recipient_service_id":"6f8e7b2d-1234-4f61-9b2a-6e95f0d8a111","message":"hello"}
< {"ok":true,"command":"send","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":null}

> {"command":"wait_for_one_message"}
< {"ok":true,"command":"wait_for_one_message","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":"from=ACI:2a1f... text=hi back"}
```

```md
### Example 2: send fails, client pauses outbound, then resume after inbound

> {"command":"send","recipient_service_id":"ACI:bad-or-stale-session-id","message":"are you there?"}
< {"ok":false,"command":"send","outbound_valid":false,"inbound_valid":true,"send_paused":true,"details":"send failed; wait_for_one_message required: libsignal-service sending error: ..."}

> {"command":"send","recipient_service_id":"1c9d7c3e-aaaa-4ed6-b123-cdef98765432","message":"retry too early"}
< {"ok":false,"command":"send","outbound_valid":false,"inbound_valid":true,"send_paused":true,"details":"send is paused; run wait_for_one_message first"}

> {"command":"wait_for_one_message"}
< {"ok":true,"command":"wait_for_one_message","outbound_valid":false,"inbound_valid":true,"send_paused":false,"details":"from=ACI:2a1f... data_message"}

> {"command":"send","recipient_service_id":"1c9d7c3e-aaaa-4ed6-b123-cdef98765432","message":"retry after inbound"}
< {"ok":true,"command":"send","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":null}
```

```md
### Example 3: malformed input

> {"command":"send","recipient_service_id":123,"message":"oops"}
< {"ok":false,"command":"invalid","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":"invalid JSON command: invalid type: integer `123`, expected a string at line 1 column ..."}
```

```md
### Example 4: unknown command

> {"command":"list_contacts"}
< {"ok":false,"command":"invalid","outbound_valid":true,"inbound_valid":true,"send_paused":false,"details":"invalid JSON command: unknown variant `list_contacts`, expected `send` or `wait_for_one_message` at line 1 column ..."}
```
