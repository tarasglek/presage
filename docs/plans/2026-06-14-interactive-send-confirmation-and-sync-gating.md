# Interactive Send Confirmation and Initial Sync Gating Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Prevent `presage-cli interactive` from accepting outbound `send`/`edit`/`delete` before initial receive synchronization reaches `Received::QueueEmpty`, and make the bridge describe `ok=true` as local acceptance by Presage rather than user-visible delivery.

**Architecture:** Keep the Rust change local to `presage-cli` by replacing the three ad-hoc booleans in `run_interactive_mode()` with a tiny interactive-state helper plus a small preflight gate function. Then update the Deno bridge to carry through `sent_timestamp`, rename/log send completion in “accepted by Presage” terms, and avoid adding speculative delivery-tracking machinery that the protocol cannot yet support.

**Tech Stack:** Rust (`presage-cli`, `presage`), Deno/TypeScript (`signal-agent-bridge/main.ts`, `signal-agent-bridge/main_test.ts`), protocol docs in `docs/interactive-mode.md`.

---

## Problem statement and design constraints

Today the interactive CLI starts in an outbound-ready state:
- `presage-cli/src/main.rs:522-524` sets `outbound_valid = true`, `inbound_valid = true`, and `send_paused = false` immediately.
- `WaitForOneMessage` at `presage-cli/src/main.rs:819-863` ignores `Received::QueueEmpty` entirely and only reacts to `Received::Content(_)`.
- `presage/src/manager/registered.rs:522-536` explicitly warns that clients should wait for `Received::QueueEmpty` before allowing sends, otherwise recipients may reject messages because sessions/profile keys/sender keys are not ready.

Separately, the bridge currently overstates success:
- `signal-agent-bridge/main.ts:726-764` summarizes a send response without `sent_timestamp` and emits a `signal_send_end` event name that reads like completion.
- `signal-agent-bridge/main.ts:812-840` logs that event for every outbound message, even though the Rust side only proves that `manager.send_message(...).await` returned `Ok(())` and the message was locally persisted.

This plan intentionally does *not* add fake “delivery confirmation” logic. The protocol does not expose recipient visibility or remote delivery proof today, so the implementation should only make the current weaker semantics explicit.

---

### Task 1: Correct and extend the interactive protocol documentation

**Files:**
- Modify: `docs/interactive-mode.md:1-97`
- Review: `presage-cli/src/main.rs:302-330`
- Review: `presage-cli/src/main.rs:509-863`
- Review: `presage/src/manager/registered.rs:522-536`
- Test: none

**Step 1: Expand the supported-command list to match the actual CLI**

The docs currently claim only `send` and `wait_for_one_message` exist, but `InteractiveCommand` also supports `edit` and `delete` at `presage-cli/src/main.rs:302-319`.

Update the command list and add short input examples for all four commands:
- `send`
- `edit`
- `delete`
- `wait_for_one_message`

**Step 2: Add an explicit readiness-gating section**

Document the startup state and transition in exact protocol terms:
- initial interactive state is *not outbound-ready*
- outbound commands must be rejected until the first `Received::QueueEmpty`
- `wait_for_one_message` may observe `QueueEmpty` internally without returning a user-visible message
- before readiness, outbound commands return `ok=false` with a stable diagnostic in `details`

Use target wording like:

```md
Before the initial receive queue has drained to `Received::QueueEmpty`, interactive mode must reject `send`, `edit`, and `delete` with `ok=false`. This means the command was not attempted because the receive side has not finished initial synchronization.
```

**Step 3: Clarify send semantics and response fields**

Document that for outbound commands:
- `ok=true` means the command was accepted locally by Presage
- `sent_timestamp` is the local timestamp/correlation handle for that accepted command
- `ok=true` does *not* prove remote delivery
- `ok=true` does *not* prove recipient UI visibility
- `ok=true` does *not* prove any receipt was observed

Also update the response schema example so it includes fields that exist in code today:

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

**Step 4: Update examples to show the new startup behavior**

Replace the current “successful send immediately after startup” example with one that shows:
1. an early `send` rejected because initial sync is incomplete,
2. a `wait_for_one_message` call that internally advances state,
3. a later `send` accepted after readiness.

**Step 5: Commit the docs update**

```bash
git add docs/interactive-mode.md
git commit -m "docs: clarify interactive readiness and send semantics"
```

---

### Task 2: Add failing Rust tests for the interactive readiness state machine

**Files:**
- Modify: `presage-cli/src/main.rs:322-330`
- Modify: `presage-cli/src/main.rs:509-863`
- Test: `presage-cli/src/main.rs`

**Step 1: Introduce a tiny testable state helper shape in the plan before coding**

Keep the helper deliberately small and local to interactive mode. Target something like:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct InteractiveState {
    initial_sync_complete: bool,
    outbound_valid: bool,
    inbound_valid: bool,
    send_paused: bool,
}
```

And pure helpers like:

```rust
impl InteractiveState {
    fn new() -> Self {
        Self {
            initial_sync_complete: false,
            outbound_valid: false,
            inbound_valid: true,
            send_paused: false,
        }
    }
}

fn outbound_block_reason(state: &InteractiveState) -> Option<&'static str> {
    if !state.initial_sync_complete {
        return Some("initial sync incomplete; run wait_for_one_message until queue is ready");
    }
    if state.send_paused {
        return Some("send is paused; run wait_for_one_message first");
    }
    None
}
```

Note the important startup choice: `inbound_valid` should remain true at startup because the receive stream is alive; only outbound readiness is gated.

**Step 2: Write a failing startup-state test**

Add:

```rust
#[test]
fn interactive_state_starts_with_outbound_blocked_until_initial_sync() {
    let state = InteractiveState::new();
    assert_eq!(state.initial_sync_complete, false);
    assert_eq!(state.outbound_valid, false);
    assert_eq!(state.inbound_valid, true);
    assert_eq!(state.send_paused, false);
    assert_eq!(
        outbound_block_reason(&state),
        Some("initial sync incomplete; run wait_for_one_message until queue is ready")
    );
}
```

**Step 3: Run the focused test to verify it fails**

Run:

```bash
cargo test -p presage-cli interactive_state_starts_with_outbound_blocked_until_initial_sync -- --exact
```

Expected: FAIL because the helper/state does not exist yet.

**Step 4: Write a failing queue-drain transition test**

Add a pure transition helper target:

```rust
fn apply_queue_empty(state: &mut InteractiveState)
```

and test it:

```rust
#[test]
fn apply_queue_empty_marks_initial_sync_complete_and_unblocks_outbound() {
    let mut state = InteractiveState::new();
    apply_queue_empty(&mut state);
    assert_eq!(state.initial_sync_complete, true);
    assert_eq!(state.outbound_valid, true);
    assert_eq!(state.inbound_valid, true);
    assert_eq!(state.send_paused, false);
    assert_eq!(outbound_block_reason(&state), None);
}
```

**Step 5: Write a failing paused-after-sync test**

Add:

```rust
#[test]
fn outbound_block_reason_prefers_pause_after_initial_sync_is_complete() {
    let mut state = InteractiveState::new();
    apply_queue_empty(&mut state);
    state.send_paused = true;
    assert_eq!(
        outbound_block_reason(&state),
        Some("send is paused; run wait_for_one_message first")
    );
}
```

**Step 6: Run the focused tests to verify they fail**

Run:

```bash
cargo test -p presage-cli interactive_state_starts_with_outbound_blocked_until_initial_sync -- --exact
cargo test -p presage-cli apply_queue_empty_marks_initial_sync_complete_and_unblocks_outbound -- --exact
cargo test -p presage-cli outbound_block_reason_prefers_pause_after_initial_sync_is_complete -- --exact
```

Expected: FAIL.

**Step 7: Commit the failing tests**

```bash
git add presage-cli/src/main.rs
git commit -m "test: add failing tests for interactive sync gating"
```

---

### Task 3: Implement Rust readiness gating and `QueueEmpty` handling

**Files:**
- Modify: `presage-cli/src/main.rs:322-330`
- Modify: `presage-cli/src/main.rs:509-863`
- Review: `presage-cli/src/main.rs:1314-1321`
- Review: `presage-cli/src/main.rs:1640-1643`
- Test: `presage-cli/src/main.rs`

**Step 1: Add the minimal interactive state helper**

Place the helper near `InteractiveResponse` so it stays local to interactive-mode code. Use the shape from Task 2 and do not generalize it beyond this command loop.

Also add:

```rust
fn apply_queue_empty(state: &mut InteractiveState) {
    state.initial_sync_complete = true;
    state.outbound_valid = true;
    state.inbound_valid = true;
    state.send_paused = false;
}
```

**Step 2: Replace the three startup booleans with `InteractiveState::new()`**

Change:

```rust
let mut outbound_valid = true;
let mut inbound_valid = true;
let mut send_paused = false;
```

to a single mutable `state` instance.

When emitting `InteractiveResponse`, fill its fields from `state`:

```rust
outbound_valid: state.outbound_valid,
inbound_valid: state.inbound_valid,
send_paused: state.send_paused,
```

**Step 3: Gate all outbound commands through `outbound_block_reason()`**

In each of these match arms:
- `InteractiveCommand::Send` at `presage-cli/src/main.rs:549-647`
- `InteractiveCommand::Edit` at `presage-cli/src/main.rs:649-734`
- `InteractiveCommand::Delete` at `presage-cli/src/main.rs:736-817`

replace the direct `if send_paused` check with:

```rust
if let Some(reason) = outbound_block_reason(&state) {
    emit_json(json!(InteractiveResponse {
        ok: false,
        command: "send", // or edit/delete
        outbound_valid: state.outbound_valid,
        inbound_valid: state.inbound_valid,
        send_paused: state.send_paused,
        details: Some(reason.to_string()),
        message: None,
        sent_timestamp: None,
    }));
    continue;
}
```

**Step 4: Preserve current pause-on-send-failure behavior**

When `manager.send_message(...).await` fails, keep the current backpressure behavior:
- `state.outbound_valid = false`
- `state.send_paused = true`

Do not mark initial sync incomplete again. A runtime send failure after sync is a separate condition from startup gating.

**Step 5: Teach `WaitForOneMessage` to consume `Received::QueueEmpty`**

Refactor the current loop at `presage-cli/src/main.rs:819-826` to distinguish stream items:

```rust
let mut content: Option<Content> = None;
while let Some(item) = messages.next().await {
    match item {
        Received::QueueEmpty => {
            apply_queue_empty(&mut state);
            continue;
        }
        Received::Content(next) => {
            content = Some(*next);
            break;
        }
        Received::Contacts => {
            continue;
        }
    }
}
```

That behavior matches the manager recommendation and the existing non-interactive sync loops elsewhere in this file.

**Step 6: Keep `wait_for_one_message` semantics stable for real inbound content**

When a `Content` message is returned:
- leave `state.inbound_valid = true`
- clear `state.send_paused = false`
- keep any `apply_queue_empty()` transition already learned

When the stream ends unexpectedly:
- set `state.inbound_valid = false`
- return `ok=false`
- leave `details = "message stream ended unexpectedly"`

**Step 7: Run focused Rust tests**

Run:

```bash
cargo test -p presage-cli interactive_state_starts_with_outbound_blocked_until_initial_sync -- --exact
cargo test -p presage-cli apply_queue_empty_marks_initial_sync_complete_and_unblocks_outbound -- --exact
cargo test -p presage-cli outbound_block_reason_prefers_pause_after_initial_sync_is_complete -- --exact
```

Expected: PASS.

**Step 8: Run package tests**

Run:

```bash
cargo test -p presage-cli
```

Expected: PASS.

**Step 9: Commit the Rust implementation**

```bash
git add presage-cli/src/main.rs
git commit -m "fix: gate interactive outbound on initial sync"
```

---

### Task 4: Add failing bridge tests for accepted-by-Presage semantics

**Files:**
- Modify: `signal-agent-bridge/main_test.ts:1-140`
- Review: `signal-agent-bridge/main.ts:47-55`
- Review: `signal-agent-bridge/main.ts:726-764`
- Test: `signal-agent-bridge/main_test.ts`

**Step 1: Add a failing test that `summarizeSendResponse()` includes `sent_timestamp`**

The Rust response already includes `sent_timestamp` at `presage-cli/src/main.rs:330`, but the bridge type omits it.

Add:

```ts
Deno.test("summarizeSendResponse includes sent timestamp when present", () => {
  assertEquals(
    summarizeSendResponse({
      ok: true,
      command: "send",
      outbound_valid: true,
      inbound_valid: true,
      send_paused: false,
      sent_timestamp: 123,
    } as never),
    {
      ok: true,
      command: "send",
      details: null,
      outboundValid: true,
      inboundValid: true,
      sendPaused: false,
      sentTimestamp: 123,
    },
  );
});
```

**Step 2: Add a failing test for the renamed log event**

Prefer a log event name that reflects actual semantics:

```ts
Deno.test("buildSignalSendEndEvent reports accepted_by_presage semantics", () => {
  assertEquals(
    buildSignalSendEndEvent({ ok: true, sent_timestamp: 123 } as never),
    {
      event: "signal_send_accepted",
      ok: true,
      response: {
        ok: true,
        command: undefined,
        details: null,
        outboundValid: undefined,
        inboundValid: undefined,
        sendPaused: undefined,
        sentTimestamp: 123,
      },
    },
  );
});
```

**Step 3: Add a failing test for rejected-send logging shape**

Add a compact failure-shape test to preserve diagnostics while avoiding delivery language:

```ts
Deno.test("summarizeSendResponse keeps rejection diagnostics compact", () => {
  assertEquals(
    summarizeSendResponse({
      ok: false,
      details: "initial sync incomplete; run wait_for_one_message until queue is ready",
      outbound_valid: false,
      inbound_valid: true,
      send_paused: false,
    } as never),
    {
      ok: false,
      command: undefined,
      details: "initial sync incomplete; run wait_for_one_message until queue is ready",
      outboundValid: false,
      inboundValid: true,
      sendPaused: false,
      sentTimestamp: undefined,
    },
  );
});
```

**Step 4: Run focused Deno tests to verify they fail**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test main_test.ts --filter "sent timestamp|accepted_by_presage|rejection diagnostics"
```

Expected: FAIL.

**Step 5: Commit the failing bridge tests**

```bash
git add signal-agent-bridge/main_test.ts signal-agent-bridge/main.ts
git commit -m "test: add failing tests for interactive send semantics"
```

---

### Task 5: Implement bridge response/logging changes without adding fake confirmation tracking

**Files:**
- Modify: `signal-agent-bridge/main.ts:47-55`
- Modify: `signal-agent-bridge/main.ts:726-764`
- Modify: `signal-agent-bridge/main.ts:812-840`
- Modify: `signal-agent-bridge/main.ts:1256-1262` (review only if prompt-end wording needs to reference acceptance semantics elsewhere)
- Modify: `signal-agent-bridge/main_test.ts`
- Test: `signal-agent-bridge/main_test.ts`

**Step 1: Extend the bridge-side `InteractiveResponse` type**

Add the missing field:

```ts
sent_timestamp?: number;
```

**Step 2: Extend `summarizeSendResponse()`**

Return a compact camelCase field:

```ts
sentTimestamp: response.sent_timestamp,
```

Target signature:

```ts
export function summarizeSendResponse(response: InteractiveResponse): {
  ok: boolean;
  command?: string;
  details?: string | null;
  outboundValid?: boolean;
  inboundValid?: boolean;
  sendPaused?: boolean;
  sentTimestamp?: number;
}
```

**Step 3: Rename the send-completion log event to remove delivery ambiguity**

Change `buildSignalSendEndEvent()` from:

```ts
event: "signal_send_end"
```

to:

```ts
event: "signal_send_accepted"
```

Keep the function name if that is less churn, but make the emitted event name describe local acceptance, not delivery.

**Step 4: Update `sendSignal()` logging to match the weaker guarantee**

At `signal-agent-bridge/main.ts:812-840`:
- keep `signal_send_start`
- log the renamed accepted/rejected event with `sentTimestamp`
- keep rejection diagnostics via `summarizeSendResponse(response)`
- do not add words like “delivered”, “received”, or “visible” to these operator logs

The target logged payload is roughly:

```ts
logger.info(sendEndEvent.event, {
  ok: sendEndEvent.ok,
  response: sendEndEvent.response,
  message: summarizeLoggedText(message),
  attachmentCount: attachmentFilepaths.length,
});
```

with the response now including `sentTimestamp`.

**Step 5: Do *not* add pending-outbound bookkeeping in this patch**

Do not add an in-memory queue, correlation store, or final-reply tracker yet. That would increase scope without any new protocol evidence source. This patch is complete once the bridge accurately reports “accepted by Presage” and carries `sentTimestamp` for future correlation.

**Step 6: Run focused bridge tests**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test main_test.ts --filter "sent timestamp|accepted_by_presage|rejection diagnostics"
```

Expected: PASS.

**Step 7: Run the full bridge test file**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test main_test.ts
```

Expected: PASS.

**Step 8: Commit the bridge implementation**

```bash
git add signal-agent-bridge/main.ts signal-agent-bridge/main_test.ts
git commit -m "fix: log interactive send as local acceptance"
```

---

### Task 6: Manually verify the Rust/bridge integration on a fresh interactive session

**Files:**
- Test: runtime behavior only
- Modify: `docs/interactive-mode.md` only if manual verification uncovers a protocol mismatch

**Step 1: Build the CLI and restart the bridge service**

Run:

```bash
cd /home/taras/Documents/presage
cargo build -p presage-cli
systemctl --user restart signal-agent-bridge.service
```

Expected:
- build succeeds
- service restarts cleanly
- no immediate `failed to initialize messages stream` loop

**Step 2: Verify that outbound is blocked before initial sync completes**

Exercise a fresh interactive startup and attempt an outbound action immediately.

Expected operator evidence:
- Rust responds `ok=false`
- `details` contains `initial sync incomplete; run wait_for_one_message until queue is ready`
- bridge logs a rejected send, not a delivery failure

**Step 3: Verify that `wait_for_one_message` can learn readiness from `QueueEmpty` alone**

Trigger or wait for the initial receive loop to drain.

Expected:
- no human-visible inbound message is required to unlock outbound
- after `QueueEmpty`, the next outbound `send`/`edit`/`delete` is eligible to proceed

**Step 4: Verify accepted-send semantics after readiness**

Send a simple message once outbound is ready.

Expected operator evidence:
- log event name is `signal_send_accepted`
- response payload includes `sentTimestamp`
- no log line claims recipient-visible delivery

**Step 5: Capture journal evidence**

Run:

```bash
journalctl --user -u signal-agent-bridge.service --since '10 minutes ago' --no-pager | rg 'signal_send|initial sync incomplete|sentTimestamp|prompt_end'
```

Expected:
- clear distinction between rejected-before-ready sends and accepted-by-Presage sends
- no wording that implies delivery certainty

**Step 6: Commit any final docs touch-up if needed**

```bash
git add docs/interactive-mode.md
git commit -m "docs: align interactive protocol docs with verified behavior"
```

---

## Final verification checklist

Run Rust tests:

```bash
cd /home/taras/Documents/presage
cargo test -p presage-cli
```

Expected:
- PASS

Run bridge tests:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test main_test.ts
```

Expected:
- PASS

Run runtime verification:

```bash
systemctl --user restart signal-agent-bridge.service
journalctl --user -u signal-agent-bridge.service -n 120 --no-pager
```

Expected:
- outbound commands are blocked until initial sync is complete
- `wait_for_one_message` learns readiness from `Received::QueueEmpty`
- `ok=true` is logged as acceptance by Presage, not delivery proof
- accepted sends include `sentTimestamp` in logs

---

If you want, I can execute this plan next.