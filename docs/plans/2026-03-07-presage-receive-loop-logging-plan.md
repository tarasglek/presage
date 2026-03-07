# Presage Receive Loop Logging Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add targeted logging around Presage's receive loop so websocket stream failures and termination are diagnosable without changing reconnect behavior yet.

**Architecture:** Keep the change local to `presage/src/manager/registered.rs`, where `Manager::receive_messages()` owns the active websocket-backed message stream. Add lifecycle logs at stream initialization, on stream errors, and when the encrypted message stream returns `None`, including websocket closed/used state where available. Avoid reconnect logic in this step.

**Tech Stack:** Rust, tracing, cargo test/check

---

### Task 1: Add a focused regression-free logging seam

**Files:**
- Modify: `presage/src/manager/registered.rs`
- Verify: `presage/src/manager/mod.rs`, existing workspace tests/build

**Step 1: Write the failing test**

If a practical unit-test seam exists for new helper formatting/state extraction logic, add a narrow test for it first. If no stable seam exists without invasive refactoring, keep this task logging-only and verify with build/tests instead of forcing artificial unit tests.

**Step 2: Run test to verify it fails**

Run only the new targeted test if one is added.
Expected: fail for the missing helper or missing expected output.

**Step 3: Write minimal implementation**

Add logs in `Manager::receive_messages()` for:
- initial message stream startup
- `Some(Err(error))` from `state.encrypted_messages.next().await`
- `None` from the encrypted message stream
- websocket state details from `state.identified_websocket` (`is_closed`, `is_used`) when useful

Do not add reconnect logic in this change.

**Step 4: Run test/build to verify it passes**

Run:
- `cargo test -p presage`
- or, if that is too broad/slow, at minimum `cargo check -p presage`

Expected: success with no behavior regressions.

**Step 5: Commit**

```bash
git add presage/src/manager/registered.rs docs/plans/2026-03-07-presage-receive-loop-logging-plan.md
git commit -m "chore(presage): add receive loop diagnostics"
```

### Task 2: Verify diagnostics against real logs

**Files:**
- Inspect: runtime logs produced by bridge / presage-cli after rebuilding

**Step 1: Reproduce or re-run the failing path**

Run the bridge or a minimal `presage-cli interactive` workflow until the websocket failure occurs again.

**Step 2: Inspect new logs**

Confirm the new logs answer:
- Did the encrypted message stream error before ending?
- Did it terminate with `None` directly?
- Was the identified websocket already `closed`?
- Was the websocket marked `used`?

**Step 3: Decide next change**

If logs confirm stream termination without recovery, proceed to a separate reconnect design/plan for either `presage` manager or `presage-cli` interactive.
