# Bash Timeout Policy Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Enforce explicit bounded `bash` timeouts in the Signal chat bridge and add a short `tmux` recommendation only when a command actually times out.

**Architecture:** Keep the solution minimal by enforcing policy in a pi extension event hook rather than overriding the built-in `bash` tool. Use `tool_call` to reject missing/invalid/too-large timeouts, and `tool_result` plus elapsed-time tracking by `toolCallId` to detect real timeouts and append a short operational note.

**Tech Stack:** Deno, TypeScript, pi extension API, existing `.pi/extensions/model-llm-tools.ts`, Deno tests.

---

## Policy

- Every `bash` tool call must specify `timeout`.
- `timeout` must be a finite positive number.
- `timeout` must not exceed a hard chat-app cap.
- Recommended cap: `30` seconds.
- Do not silently inject, rewrite, or clamp timeout values.
- Mention the `tmux` skill only when a command actually times out.

## User-visible behavior

### Preflight policy errors

Use only these short deterministic messages:

- `bash requires an explicit timeout parameter`
- `bash timeout must be > 0`
- `bash timeout exceeds maximum allowed of 30 seconds`

### Timed-out result note

Append only on actual timeout detection:

- `Note: this command hit its timeout. If it is intended to keep running or wait for input/connections, use the tmux skill instead of bash.`

---

## Checklist

### Task 0: Rename extension file

**Files:**
- Move: `.pi/extensions/model-llm-tools.ts` → `.pi/extensions/chat-control-ext.ts`
- Modify: `main.ts`

- [ ] Rename the file from `model-llm-tools.ts` to `chat-control-ext.ts`
- [ ] Update the extension path in `main.ts` line 730: `resolve(this.cwd, ".pi/extensions/chat-control-ext.ts")`
- [ ] Verify no other files reference the old name

**Done when:**
- [ ] File is renamed
- [ ] `main.ts` references the new path
- [ ] Extension still loads correctly

---

### Task 1: Define the policy constants

**Files:**
- Modify: `.pi/extensions/chat-control-ext.ts`

- [ ] Add `MAX_BASH_TIMEOUT_SECONDS = 30`
- [ ] Add one constant for the timeout note text
- [ ] Keep the policy in the existing extension file
- [ ] Do not override the built-in `bash` tool

**Done when:**
- [ ] One constant defines the max timeout
- [ ] One constant defines the timed-out note

---

### Task 2: Add preflight validation for `bash`

**Files:**
- Modify: `.pi/extensions/chat-control-ext.ts`

- [ ] Add a `pi.on("tool_call")` handler
- [ ] Narrow to `bash` tool calls
- [ ] Reject calls with missing `timeout`
- [ ] Reject calls with non-finite `timeout`
- [ ] Reject calls with `timeout <= 0`
- [ ] Reject calls with `timeout > MAX_BASH_TIMEOUT_SECONDS`
- [ ] Return only the short deterministic policy messages
- [ ] Do not mention `tmux` in policy-validation failures

**Done when:**
- [ ] No `bash` command can run without an explicit valid timeout
- [ ] Over-max timeouts fail closed before execution

---

### Task 3: Track start times by `toolCallId`

**Files:**
- Modify: `.pi/extensions/chat-control-ext.ts`

- [ ] Add `Map<string, number>` for accepted `bash` calls
- [ ] Record `Date.now()` in `tool_call` after validation passes
- [ ] Use `toolCallId` as the key
- [ ] Delete entries after result processing
- [ ] Optionally clear the map on session start/shutdown for hygiene

**Done when:**
- [ ] Each active `bash` call has at most one tracking entry
- [ ] Entries are cleaned up after completion

---

### Task 4: Detect actual timeout structurally

**Files:**
- Modify: `.pi/extensions/chat-control-ext.ts`

- [ ] Add a `pi.on("tool_result")` handler
- [ ] Narrow to `bash` tool results
- [ ] Read the original requested timeout from `event.input.timeout`
- [ ] Look up the tracked start time by `event.toolCallId`
- [ ] Compute `elapsedMs = Date.now() - startedAt`
- [ ] Treat the result as timed out only if `event.isError === true`
- [ ] Treat the result as timed out only if `elapsedMs >= timeout * 1000`
- [ ] Optionally allow tiny slack (`250ms`) if needed for timing jitter
- [ ] Do not inspect output text for words like `timeout`

**Done when:**
- [ ] Timeout detection does not rely on regex matching
- [ ] Normal command failures are not mistaken for timeouts

---

### Task 5: Append the `tmux` note only on real timeout

**Files:**
- Modify: `.pi/extensions/chat-control-ext.ts`

- [ ] Append one extra text block only when Task 4 determines the command timed out
- [ ] Preserve the original content
- [ ] Preserve the original `isError` state
- [ ] Use the exact timeout note text constant
- [ ] Do not append the note for success
- [ ] Do not append the note for non-timeout errors

**Done when:**
- [ ] Only truly timed-out commands get the `tmux` suggestion
- [ ] The original error remains intact

---

### Task 6: Extract pure helpers for testing if needed

**Files:**
- Modify: `.pi/extensions/chat-control-ext.ts`
- Test: `main_test.ts` or create a dedicated new test file

- [ ] Extract tiny pure helper functions if event-hook logic is awkward to test directly
- [ ] Keep helper scope narrow: validation, timeout classification, note-appending decision
- [ ] Export helpers only if necessary for tests
- [ ] Avoid over-abstracting the extension code

**Done when:**
- [ ] Core policy logic is unit-testable without spinning up pi

---

### Task 7: Add unit tests for timeout policy

**Files:**
- Modify: `main_test.ts` or create: `bash-timeout-policy_test.ts`

- [ ] Test missing timeout is rejected
- [ ] Test zero timeout is rejected
- [ ] Test negative timeout is rejected
- [ ] Test non-finite timeout is rejected if representable in the helper boundary
- [ ] Test timeout above max is rejected
- [ ] Test timeout exactly at max is accepted
- [ ] Test elapsed time below timeout is not classified as timed out
- [ ] Test elapsed time at or above timeout is classified as timed out when `isError === true`
- [ ] Test successful command never gets the `tmux` note
- [ ] Test non-timeout error never gets the `tmux` note
- [ ] Test actual timeout does get the `tmux` note

**Suggested cases:**
- [ ] `timeout = undefined` → reject
- [ ] `timeout = 0` → reject
- [ ] `timeout = -1` → reject
- [ ] `timeout = 31` → reject
- [ ] `timeout = 30` → accept
- [ ] `elapsedMs = 30050`, `timeout = 30`, `isError = true` → timed out
- [ ] `elapsedMs = 1500`, `timeout = 30`, `isError = true` → not timed out
- [ ] `elapsedMs = 31000`, `timeout = 30`, `isError = false` → not timed out

**Done when:**
- [ ] `deno test` passes with coverage for validation and timeout classification

---

### Task 8: Manual end-to-end verification

**Files:**
- No additional files required

- [ ] Reload or restart the bridge so pi picks up the extension change
- [ ] Trigger a `bash` call without `timeout`
- [ ] Confirm the model sees `bash requires an explicit timeout parameter`
- [ ] Trigger a `bash` call with `timeout: 31`
- [ ] Confirm the model sees `bash timeout exceeds maximum allowed of 30 seconds`
- [ ] Trigger a fast successful command with valid timeout
- [ ] Confirm no extra note is appended
- [ ] Trigger a deliberate timeout, for example `sleep 5` with `timeout: 1`
- [ ] Confirm the result stays an error and includes the `tmux` note
- [ ] Confirm the session returns control and does not hang

**Suggested manual checks:**
- [ ] `bash { command: "echo hi", timeout: 5 }`
- [ ] `bash { command: "sleep 5", timeout: 1 }`
- [ ] `bash { command: "sleep 5" }`
- [ ] `bash { command: "sleep 5", timeout: 31 }`

**Done when:**
- [ ] The bridge never allows unbounded `bash` execution
- [ ] Timed-out commands get the operational `tmux` recommendation

---

### Task 9: Keep rollout intentionally minimal

**Files:**
- Modify: `.pi/extensions/chat-control-ext.ts`
- Optional docs update later if needed

- [ ] Do not add idle heuristics
- [ ] Do not regex-match timeout text
- [ ] Do not add signal escalation logic
- [ ] Do not build a new wrapper around process execution
- [ ] Do not change built-in `bash` semantics beyond policy gating and timeout-note augmentation

**Done when:**
- [ ] The solution is small, explicit, and easy to reason about

---

## Final acceptance checklist

- [ ] Every `bash` call requires an explicit timeout
- [ ] Every `bash` timeout must be finite, positive, and `<= 30s`
- [ ] Over-max timeouts are rejected before execution
- [ ] Actual timeout is determined by elapsed duration vs requested timeout
- [ ] `tmux` is mentioned only when a command actually times out
- [ ] Successful commands behave normally aside from timeout requirement
- [ ] Non-timeout failures do not get the `tmux` note
- [ ] The Signal chat bridge no longer risks hanging on unbounded `bash` commands
