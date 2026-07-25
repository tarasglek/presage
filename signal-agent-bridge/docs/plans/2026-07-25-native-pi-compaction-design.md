# Native Pi Compaction Integration

## Goal

Remove the bridge's duplicate compaction state machine and delegate compaction, retry, and queued steering to Pi.

## Architecture

All normal Signal input is submitted through Pi's `prompt` RPC command with `streamingBehavior: "steer"`. Pi decides whether the input starts an idle turn or joins an active turn. During automatic compaction and overflow recovery, Pi owns message queuing and delivers steering input to the retried turn.

The bridge does not infer whether compaction remains active from `willRetry`, buffer messages during compaction, or wait for a second `compaction_end` event. Compaction events are retained only for operator logging. `agent_settled` remains the authoritative completion event for a prompt lifecycle.

Bridge-owned state is limited to operations the bridge itself initiates and must expose to Signal, such as manual `/compact`, cancellation, session reset, and final-response delivery ownership.

## Data Flow

1. Signal receives a normal message.
2. The bridge sends `prompt(message, streamingBehavior: "steer")` regardless of whether Pi is idle, streaming, compacting, or retrying.
3. Pi either starts a turn or queues the message as steering input.
4. Pi performs automatic compaction and overflow retry when needed.
5. Pi emits lifecycle events for logging.
6. On `agent_settled`, the bridge obtains and delivers the final assistant response.

There is no bridge compaction queue to flush, combine, lose, or deadlock.

## Error Handling

Prompt preflight failures are reported to Signal. Pi compaction failures flow through the normal prompt error and settlement path. `/cancel` and `/new` continue to operate out of band. Restart recovery does not attempt to preserve an in-memory bridge queue because no such queue exists.

## Testing

Tests will verify:

- Normal input always uses `streamingBehavior: "steer"`.
- A `compaction_end` event with either value of `willRetry` cannot block later input.
- Overflow, automatic compaction, retry, steering input, and `agent_settled` form one completed lifecycle.
- Manual `/compact` remains mutually exclusive where required by bridge command semantics.
- Obsolete compaction-buffer tests and state helpers are removed.
