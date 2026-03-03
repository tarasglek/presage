# RPC Mode Bridge Refactor Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace in-process `AgentSession` usage with pi RPC mode subprocess, support steering by default when busy, and log raw presage JSON events to console with minimal code changes.

**Architecture:** Keep current Signal polling loop and command surface mostly intact. Swap `AgentRuntime` internals to a thin RPC transport that writes JSON commands to stdin and reads JSON line events/responses from stdout. Add runtime busy-state tracking so any normal incoming message during streaming is sent as `steer`. Log raw presage JSON lines to console/debug output for traceability.

**Tech Stack:** Deno TypeScript, `Deno.Command` subprocess pipes, JSON-lines RPC protocol, existing presage CLI bridge.

---

## Progress

- [x] Task 1: Define minimal RPC model + subprocess transport (with raw RPC logging)
- [x] Task 2: Replace AgentRuntime internals with RPC behavior
- [x] Task 3: Busy-state steering as default behavior
- [x] Task 4: Log raw presage JSON lines to console
- [x] Task 5: Preserve existing bridge commands with minimal churn
- [x] Task 6: Focused tests for routing + passthrough
- [x] Task 7: Verify + document
- [ ] Task 8: End-to-end smoke checklist (manual)

---

### Task 1: Define minimal RPC model + subprocess transport (with raw RPC logging)

**Files:**
- Modify: `main.ts`
- Test: `main_test.ts`

1. Add narrow TS types for needed RPC pieces only:
   - Commands: `prompt`, `steer`, `abort`, `new_session`, `get_last_assistant_text`, `set_steering_mode`
   - Response envelope: `{ type:"response", command, success, error?, data?, id? }`
   - Event envelope: `agent_start`, `agent_end`, `message_update`, `tool_execution_start/update/end`, fallback unknown
2. Create `RpcClient` class:
   - starts `deno run -A npm:@mariozechner/pi-coding-agent --mode rpc --session-dir ./pi-sessions/ --continue` in selected cwd
   - sends JSON command lines
   - reads stdout lines, routes responses by `id`, pushes events to callback
   - restarts process on cwd switch
3. Log raw PI RPC stdout JSON lines at debug level before parsing (for traceability).
4. Keep implementation tight: no full protocol client, no extension UI response handling.

### Task 2: Replace AgentRuntime internals with RPC behavior

**Files:**
- Modify: `main.ts`
- Test: `main_test.ts`

1. Rework runtime methods:
   - `resetSession()` -> `new_session`
   - `abort()` -> `abort`
   - `prompt(text, onWorkEvent)` -> send `prompt`, stream status events, wait `agent_end`, then `get_last_assistant_text`
2. Preserve current workline mapping for Signal:
   - `thinking:start`, `thinking:toolcall <name>`, `tool:<name> start/update/end status=<ok|error>`
3. Keep fallback `(no assistant text)`.

### Task 3: Busy-state steering as default behavior

**Files:**
- Modify: `main.ts`
- Test: `main_test.ts`

1. Track stream state from RPC events:
   - `agent_start` => `isStreaming = true`
   - `agent_end` => `isStreaming = false`
2. Route normal non-slash Signal messages as:
   - idle => `prompt`
   - busy => `steer`
3. Busy-path is always steering.
4. Set startup steering mode: `set_steering_mode` = `one-at-a-time`.

### Task 4: Log raw presage JSON lines to console

**Files:**
- Modify: `main.ts`
- Test: `main_test.ts`

1. For each line returned by `presage --json sync -q`, parse as before for filtering/routing.
2. Also retain the original raw JSON string for observability:
   - always write raw line at debug level to console
   - do not forward raw JSON to Signal
3. Ensure raw logging does not alter dedupe/filter semantics.

### Task 5: Preserve existing bridge commands with minimal churn

**Files:**
- Modify: `main.ts`

1. Keep `/abort`, `/new`, `/cd`, `/pwd`, `/ls` semantics unchanged.
2. On `/cd`, restart RPC process in new cwd and run `new_session`.
3. Keep polling + dedupe logic unchanged.

### Task 6: Focused tests for routing + passthrough

**Files:**
- Modify: `main_test.ts`

1. Add tests for busy-state routing:
   - normal message when idle => prompt
   - normal message when busy => steer
2. Add tests confirming busy normal messages steer and unknown slash text is not treated as a local command.
3. Add tests that raw presage line console logging does not break message extraction.
4. Keep existing incoming Signal message filtering tests.

### Task 7: Verify + document

**Files:**
- Modify: `README.md` (create if missing)

1. Document runtime launch (`deno run -A npm:@mariozechner/pi-coding-agent --mode rpc`).
2. Document behavior:
   - normal message while busy => steer
   - busy incoming messages are always treated as steering
   - raw presage JSON is console-logged only (debug level), never sent to Signal
3. Add troubleshooting note (`Bridge error: ...`).

### Task 8: End-to-end smoke checklist

Run:
- `deno test`
- manual with Signal:
  1. send normal prompt
  2. while streaming, send normal message and confirm it steers
  3. while streaming, send another normal message and confirm it is steered
  4. verify raw presage debug console logging
  5. verify raw PI RPC JSON line debug console logging
  6. `/cd` then prompt

Expected:
- no regression in existing commands
- busy normal messages reliably steer
- raw presage JSON lines are logged to console as specified
- raw PI RPC JSON lines are logged to console as specified
- assistant final text still delivered after each run
