# Operator-First Logging Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make `journalctl` useful for bridge incident response by removing raw/content-heavy logging from normal operation and replacing it with compact structured operator events.

**Architecture:** Split bridge logging into operator events and opt-in trace logging. Operator logs stay in journald and contain only lifecycle/state/correlation metadata, never message content or raw RPC payloads. Trace logging becomes explicitly enabled and writes raw/verbose payloads to a separate file sink so deep debugging remains possible without polluting journald.

**Tech Stack:** Deno, TypeScript, existing `logger` in `main.ts`, Deno tests in `main_test.ts`, systemd/journald runtime environment.

## Source-of-truth boundaries

- `pi-sessions/*.jsonl` is the transcript/content record.
- `journalctl` is the operational state-transition and failure record.
- opt-in trace logs are temporary deep-debug artifacts and may overlap with transcript content only when explicitly enabled.
- operator logs must never duplicate transcript text already persisted in session files.
- if a datum already exists in session JSONL as content, journald should log only IDs, counts, timings, booleans, and state transitions.
- raw payload duplication is allowed only in trace mode.

## Missing-reply diagnostic checkpoints

The operator log must make it obvious which stage a missed reply reached. The minimum checkpoints are:
- `incoming_message_accepted`
- `prompt_start`
- `tool_result_forwarded` (zero or more)
- `prompt_agent_end`
- `prompt_work_queue_drained`
- `prompt_end`
- `signal_send_start`
- `signal_send_end`

Interpretation rules:
- `prompt_start` with no `prompt_agent_end` suggests Pi/agent completion did not finish.
- `prompt_agent_end` with no `prompt_work_queue_drained` suggests queue poisoning or a workline-send failure path.
- `prompt_work_queue_drained` with no `prompt_end` suggests failure retrieving final assistant text.
- `prompt_end` with no `signal_send_start` suggests a bridge handoff bug after reply generation.
- `signal_send_start` with `signal_send_end ok=false` suggests the outbound Presage/send path failed.

## Task 1 implementation notes

### Current noisy log inventory

- `main.ts:514` logs raw Presage interactive stdout lines via `logger.debug("presage interactive raw", { line })`; this leaks full payload content into journald.
- `main.ts:903` logs raw Pi RPC stdout lines via `logger.debug(\`pi rpc raw ${line}\`)`; this leaks full RPC payload content into journald.
- `main.ts:908` logs parse failures with the raw `line`, which can leak content even on malformed payloads.
- `main.ts:1242` and `main.ts:1247` log prompt handling with `preview: text.slice(0, 80)`, leaking user text.
- `main.ts:1324` logs accepted incoming messages with `textPreview` and attachment paths, leaking transcript content and filesystem details.
- `main.ts:689` logs the full send `response`, which is broader than operators need.
- Operator-useful logs already present include lifecycle/state transitions like bridge startup, client start/stop, RPC exit status, and high-level command handling; these should be preserved but converted to compact structured events.
- Session transcript content belongs in `pi-sessions/*.jsonl`; journald is not the source of truth for transcript text.

### Initial operator event taxonomy

- `bridge_start`
- `presage_client_start`
- `presage_client_restart`
- `incoming_message_accepted`
- `incoming_message_ignored`
- `prompt_start`
- `prompt_agent_end`
- `prompt_work_queue_drained`
- `prompt_end`
- `tool_result_forwarded`
- `signal_send_start`
- `signal_send_end`
- `bridge_error`
- `pi_agent_end_error`

### Never log in operator mode

- no raw user text
- no raw assistant text
- no raw tool stdout/stderr
- no raw RPC lines
- no raw Presage JSON lines
- no attachment file contents
- no transcript previews when the same text is already recoverable from session JSONL
- no journald-only copies of assistant final replies

---

### Task 1: Inventory current noisy logging and define the target event taxonomy

**Files:**
- Modify: `docs/plans/2026-06-14-operator-first-logging.md`
- Review: `main.ts:454-525`
- Review: `main.ts:681-689`
- Review: `main.ts:851-908`
- Review: `main.ts:951-1060`
- Review: `main.ts:1170-1334`
- Test: none

**Step 1: Confirm the current noisy log sites**

Review these existing log sites and note what each currently emits:
- `main.ts:514` — `logger.debug("presage interactive raw", { line })`
- `main.ts:903` — `logger.debug(\`pi rpc raw ${line}\`)`
- `main.ts:908` — parse-failure warning includes raw `line`
- `main.ts:1242`, `1247`, `1324` — prompt/accepted-message logs include text previews
- `main.ts:689` — send failure logs entire `response`

Expected result:
- Written note in this plan or implementation notes listing which logs leak content and which logs are operator-useful.
- Explicit note that session JSONL, not journald, is the source of truth for transcript content.

**Step 2: Define the operator event names before editing code**

Write down the initial operator event set to implement:
- `bridge_start`
- `presage_client_start`
- `presage_client_restart`
- `incoming_message_accepted`
- `incoming_message_ignored`
- `prompt_start`
- `prompt_agent_end`
- `prompt_work_queue_drained`
- `prompt_end`
- `tool_result_forwarded`
- `signal_send_start`
- `signal_send_end`
- `bridge_error`
- `pi_agent_end_error`

Expected result:
- A short event-name list that implementation will use consistently.

**Step 3: Define what must never appear in operator logs**

Write and follow this redaction list:
- no raw user text
- no raw assistant text
- no raw tool stdout/stderr
- no raw RPC lines
- no raw Presage JSON lines
- no attachment file contents
- no transcript previews if the same text is already recoverable from session JSONL
- no journald-only copies of assistant final replies

Expected result:
- A short “never log in operator mode” checklist available before code changes.

**Step 4: Commit planning notes if they changed**

```bash
git add docs/plans/2026-06-14-operator-first-logging.md
git commit -m "docs: define operator-first logging event taxonomy"
```

---

### Task 2: Add failing tests for safe logging helpers and redaction behavior

**Files:**
- Modify: `main_test.ts`
- Modify: `main.ts`
- Test: `main_test.ts`

**Step 1: Add a failing test for preview redaction/helper output**

Add a test for a helper that returns metadata without raw text, for example:

```ts
Deno.test("summarizeLoggedText returns length metadata without content", () => {
  assertEquals(summarizeLoggedText("secret hello"), {
    present: true,
    chars: 12,
    lines: 1,
  });
});
```

**Step 2: Run the test to verify it fails**

Run:

```bash
deno test main_test.ts --filter "summarizeLoggedText returns length metadata without content"
```

Expected:
- FAIL because helper does not exist yet.

**Step 3: Add a failing test for incoming message logging metadata**

Add a test for a helper that summarizes inbound messages without content:

```ts
Deno.test("summarizeIncomingForLog omits message text and keeps attachment counts", () => {
  assertEquals(
    summarizeIncomingForLog({
      from: "ACI:abc",
      kind: "text",
      text: "hello world",
      attachment_count: 2,
      has_audio_attachment: false,
      attachments: [
        { file_path: "/tmp/a", is_audio: false },
        { file_path: "/tmp/b", is_audio: false },
      ],
    }),
    {
      from: "ACI:abc",
      kind: "text",
      text: { present: true, chars: 11, lines: 1 },
      attachmentCount: 2,
      hasAudioAttachment: false,
    },
  );
});
```

**Step 4: Run the test to verify it fails**

Run:

```bash
deno test main_test.ts --filter "summarizeIncomingForLog omits message text and keeps attachment counts"
```

Expected:
- FAIL because helper does not exist yet.

**Step 5: Add a failing test for event-safe error serialization**

Add a test for converting arbitrary errors into compact log-safe fields:

```ts
Deno.test("summarizeErrorForLog returns message without stack dump by default", () => {
  const error = new Error("boom");
  assertEquals(summarizeErrorForLog(error).message, "boom");
  assertEquals("stack" in summarizeErrorForLog(error), false);
});
```

**Step 6: Run the tests to verify they fail**

Run:

```bash
deno test main_test.ts --filter "summarize(Error|Incoming|LoggedText)"
```

Expected:
- FAIL because helpers are not implemented yet.

**Step 7: Commit the failing tests**

```bash
git add main_test.ts
git commit -m "test: add failing tests for log redaction helpers"
```

---

### Task 3: Implement log-safe helper functions and make the new tests pass

**Files:**
- Modify: `main.ts`
- Modify: `main_test.ts`
- Test: `main_test.ts`

**Step 1: Write minimal helper implementations**

Add minimal exported helpers in `main.ts`, such as:

```ts
export function summarizeLoggedText(text: string | null | undefined) {
  if (!text) return { present: false, chars: 0, lines: 0 };
  return {
    present: true,
    chars: text.length,
    lines: text.split("\n").length,
  };
}

export function summarizeIncomingForLog(message: InteractiveIncomingMessage) {
  return {
    from: message.from ?? null,
    kind: message.kind ?? null,
    text: summarizeLoggedText(message.text ?? null),
    attachmentCount: message.attachment_count ?? message.attachments?.length ?? 0,
    hasAudioAttachment: Boolean(message.has_audio_attachment),
  };
}

export function summarizeErrorForLog(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  return { message: String(error) };
}
```

Keep these helpers DRY and content-free.

**Step 2: Run the focused tests**

Run:

```bash
deno test main_test.ts --filter "summarize(Error|Incoming|LoggedText)"
```

Expected:
- PASS.

**Step 3: Commit the helper implementation**

```bash
git add main.ts main_test.ts
git commit -m "feat: add safe logging metadata helpers"
```

---

### Task 4: Replace content-heavy inbound and command logs with operator-safe events

**Files:**
- Modify: `main.ts:1170-1334`
- Test: `main_test.ts`

**Step 1: Add a failing test for log event payload builders if needed**

If the logging callsites are hard to test directly, add pure helper builders first, for example:

```ts
Deno.test("buildPromptStartLogEvent omits prompt text", () => {
  assertEquals(buildPromptStartLogEvent("hello world"), {
    event: "prompt_start",
    text: { present: true, chars: 11, lines: 1 },
  });
});
```

**Step 2: Run the test to verify it fails**

Run:

```bash
deno test main_test.ts --filter "buildPromptStartLogEvent omits prompt text"
```

Expected:
- FAIL if helper is newly introduced.

**Step 3: Replace preview-based logs in `handleCommand`**

Change these logs:
- `logger.info("Handling steer (busy)", { preview: text.slice(0, 80) })`
- `logger.info("Handling prompt", { preview: text.slice(0, 80) })`

To compact event logs like:

```ts
logger.info("prompt_start", {
  busy: action === "steer",
  text: summarizeLoggedText(text),
});
```

Do not include `preview` or raw text.

**Step 4: Replace accepted incoming message preview logging**

Change:

```ts
logger.info("Accepted incoming message", {
  textPreview: finalText.slice(0, 80),
  attachmentPaths,
});
```

To something like:

```ts
logger.info("incoming_message_accepted", {
  message: incoming ? summarizeIncomingForLog(incoming) : null,
  fallbackText: summarizeLoggedText(fallbackText),
  attachmentCount: attachmentPaths.length,
});
```

Do not log file paths if not needed for operators; prefer counts.

**Step 5: Add an ignore-path operator log only for state transitions**

For ignored messages, avoid full payloads. Replace:

```ts
logger.debug("Ignoring non-target message", { details: response.details, incoming });
```

With a compact log or remove it entirely from default journald. If retained, log only:
- event name
- whether structured message was present
- sender ID if available

Example:

```ts
logger.debug("incoming_message_ignored", {
  hasStructuredMessage: Boolean(incoming),
  from: incoming?.from ?? null,
  reason: "non_target",
});
```

**Step 6: Run the full test suite**

Run:

```bash
deno test main_test.ts
```

Expected:
- PASS.

**Step 7: Commit the inbound/operator log cleanup**

```bash
git add main.ts main_test.ts
git commit -m "refactor: remove content previews from operator logs"
```

---

### Task 5: Remove raw Presage and raw Pi RPC lines from journald by default

**Files:**
- Modify: `main.ts:500-525`
- Modify: `main.ts:895-908`
- Modify: `main_test.ts`
- Test: `main_test.ts`

**Step 1: Add a failing test for trace-mode gating helper**

Introduce a pure helper for configuration, for example:

```ts
Deno.test("traceLoggingEnabled defaults to false", () => {
  assertEquals(traceLoggingEnabled({}), false);
});
```

and optionally:

```ts
Deno.test("traceLoggingEnabled accepts explicit env flag", () => {
  assertEquals(traceLoggingEnabled({ SIGNAL_AGENT_TRACE_LOG: "1" }), true);
});
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
deno test main_test.ts --filter "traceLoggingEnabled"
```

Expected:
- FAIL because helper does not exist yet.

**Step 3: Implement trace-mode gating with a default-off path**

Add a minimal helper:

```ts
export function traceLoggingEnabled(env: Record<string, string | undefined>) {
  return env.SIGNAL_AGENT_TRACE_LOG === "1";
}
```

**Step 4: Replace raw journald logging in Presage client**

Change `PresageInteractiveClient.handleStdoutLine()` from:

```ts
logger.debug("presage interactive raw", { line });
```

To:
- no default operator log for every line
- optional trace log only when trace mode is enabled
- parse-failure warning must omit raw line content by default

Example operator warning:

```ts
logger.warn("presage_interactive_parse_error", {
  line: { chars: line.length, lines: 1 },
});
```

**Step 5: Replace raw journald logging in RPC client**

Change `RpcClient.handleStdoutLine()` from:

```ts
logger.debug(`pi rpc raw ${line}`);
```

To:
- no raw line in normal mode
- optional trace file output in trace mode
- parse-failure warning must log only metadata

**Step 6: Run the focused tests**

Run:

```bash
deno test main_test.ts --filter "traceLoggingEnabled|parse_error|summarize"
```

Expected:
- PASS.

**Step 7: Run the full test suite**

Run:

```bash
deno test main_test.ts
```

Expected:
- PASS.

**Step 8: Commit the raw-log suppression**

```bash
git add main.ts main_test.ts
git commit -m "refactor: disable raw rpc logging in journald by default"
```

---

### Task 6: Add an opt-in trace sink for deep debugging

**Files:**
- Modify: `main.ts`
- Create: `logs/.gitkeep` (only if needed and not present)
- Modify: `README.md`
- Test: `main_test.ts`

**Step 1: Add a failing test for trace path selection helper**

Example:

```ts
Deno.test("traceLogPath returns null when trace logging disabled", () => {
  assertEquals(traceLogPath("/tmp/attachments", false), null);
});
```

and:

```ts
Deno.test("traceLogPath uses logs directory when trace logging enabled", () => {
  assertEquals(
    traceLogPath("/repo/attachments", true),
    "/repo/logs/trace.log",
  );
});
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
deno test main_test.ts --filter "traceLogPath"
```

Expected:
- FAIL because helper does not exist yet.

**Step 3: Implement a minimal file trace writer**

Implement small helpers only:
- compute trace file path
- append JSONL or line-based trace records
- no-op when disabled

Keep it simple. Do not build a large logging framework.

**Step 4: Route raw Presage/RPC payloads to the trace sink only**

When trace mode is enabled, write raw payload lines to the trace sink with source tags such as:
- `source: "presage_interactive_raw"`
- `source: "pi_rpc_raw"`

Do not mirror them to journald.

**Step 5: Document how to enable trace mode**

Add to `README.md` a short operator section describing:
- default behavior: no raw content in journald
- env var to enable trace mode
- trace file location
- warning that trace mode may contain sensitive content

**Step 6: Run the focused tests**

Run:

```bash
deno test main_test.ts --filter "traceLogPath"
```

Expected:
- PASS.

**Step 7: Run the full test suite**

Run:

```bash
deno test main_test.ts
```

Expected:
- PASS.

**Step 8: Commit the trace sink**

```bash
git add main.ts main_test.ts README.md logs/.gitkeep
git commit -m "feat: add opt-in trace log sink"
```

---

### Task 7: Add explicit operator milestone logs for prompt lifecycle and final send path

**Files:**
- Modify: `main.ts:951-1060`
- Modify: `main.ts:1170-1251`
- Modify: `main_test.ts`
- Test: `main_test.ts`

**Step 1: Add failing tests for lifecycle event helper builders if needed**

Example:

```ts
Deno.test("buildSignalSendEndEvent records success without payload content", () => {
  assertEquals(
    buildSignalSendEndEvent(true),
    { event: "signal_send_end", ok: true },
  );
});
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
deno test main_test.ts --filter "buildSignalSendEndEvent"
```

Expected:
- FAIL if helper is introduced.

**Step 3: Add operator milestone logs around `runtime.prompt()`**

Instrument these milestones without content:
- before sending prompt RPC: `prompt_start`
- on `agent_end`: `prompt_agent_end`
- after `await this.queue`: `prompt_work_queue_drained`
- after `get_last_assistant_text`: `prompt_end`

Include only metadata such as:
- duration if easy to measure
- whether work events were present
- whether fallback model retry happened
- turn/session correlation IDs if available without adding major refactoring

**Step 4: Add operator milestone logs around `sendSignal()`**

Instrument:
- `signal_send_start`
- `signal_send_end`

Include only:
- message metadata via `summarizeLoggedText`
- attachment count
- `response.ok`
- failure message if present

Do not log full `response` if it contains payloads.

**Step 5: Add operator logs around workline forwarding**

When a tool summary line is forwarded to Signal, log:
- `tool_result_forwarded`
- tool name if available
- summary text length only

This makes “tools ran then silence” diagnosable without raw content.

**Step 6: Run the full test suite**

Run:

```bash
deno test main_test.ts
```

Expected:
- PASS.

**Step 7: Commit the lifecycle instrumentation**

```bash
git add main.ts main_test.ts
git commit -m "feat: add operator milestone logs for prompt lifecycle"
```

---

### Task 8: Make error logs compact and operator-usable

**Files:**
- Modify: `main.ts:681-689`
- Modify: `main.ts:905-908`
- Modify: `main.ts:1329-1334`
- Modify: `main_test.ts`
- Test: `main_test.ts`

**Step 1: Add a failing test for signal-send failure summarization**

Example:

```ts
Deno.test("summarizeSendResponse returns compact failure fields", () => {
  assertEquals(
    summarizeSendResponse({ ok: false, details: "send failed" } as never),
    { ok: false, details: "send failed" },
  );
});
```

**Step 2: Run the test to verify it fails**

Run:

```bash
deno test main_test.ts --filter "summarizeSendResponse"
```

Expected:
- FAIL because helper does not exist yet.

**Step 3: Replace broad error object logging**

Refactor these logs to use compact metadata helpers:
- `logger.warn("Failed sending signal message", { response })`
- `logger.warn("Failed to parse pi rpc line", { line })`
- `logger.error("Bridge loop error", { message })`

New logs should include only:
- event name
- compact error message/name
- counts/lengths if relevant
- turn correlation data if available

**Step 4: Run the focused tests**

Run:

```bash
deno test main_test.ts --filter "summarizeSendResponse|summarizeErrorForLog"
```

Expected:
- PASS.

**Step 5: Run the full test suite**

Run:

```bash
deno test main_test.ts
```

Expected:
- PASS.

**Step 6: Commit compact error logging**

```bash
git add main.ts main_test.ts
git commit -m "refactor: compact bridge error logging"
```

---

### Task 9: Verify operator logs are now usable in practice

**Files:**
- Modify: `README.md`
- Test: runtime/manual verification

**Step 1: Start the bridge in normal mode**

Run whatever command or service invocation is already used for development, then exercise one normal prompt turn.

Example verification commands:

```bash
systemctl --user restart signal-agent-bridge.service
journalctl --user -u signal-agent-bridge.service -n 80 --no-pager
```

Expected:
- No `pi rpc raw` lines
- No `presage interactive raw` lines
- No raw prompt/assistant previews
- Clear operator milestones visible

**Step 2: Exercise one tool-using turn**

Send a message that triggers tool use.

Expected in journald:
- compact prompt lifecycle events
- tool forwarding milestone events
- final send milestone events
- no raw tool output
- enough checkpoints to distinguish: agent never ended vs queue never drained vs final text never fetched vs send never started vs send failed

**Step 3: Enable trace mode and repeat one turn**

Run with trace mode enabled.

Expected:
- journald remains compact
- trace file contains raw payloads
- trace file location matches README documentation

**Step 4: Verify grep usability**

Run:

```bash
journalctl --user -u signal-agent-bridge.service --no-pager | rg "prompt_start|signal_send_end|bridge_error|incoming_message_accepted"
```

Expected:
- concise, non-recursive output
- no giant JSON blobs

**Step 5: Commit docs updates if changed**

```bash
git add README.md
git commit -m "docs: describe operator and trace logging modes"
```

---

### Task 10: Optional follow-up for a second pass after logging cleanup lands

**Files:**
- Modify: future plan, not this change
- Test: future work

**Step 1: Decide whether to add per-turn correlation IDs**

If operator logs are still hard to follow, add a future task for:
- bridge turn ID
- outbound send ID
- prompt duration metrics

This is optional and should not block the initial cleanup.

**Step 2: Decide whether to add a dedicated audit tier**

If operator logs need more metadata without full trace content, add a future middle tier containing:
- counts
- durations
- hashes
- IDs

Do not implement this unless normal operator logs are still insufficient.

**Step 3: Open a separate plan if needed**

```bash
git add docs/plans/2026-06-14-operator-first-logging.md
git commit -m "docs: note follow-up logging improvements"
```

---

## Final verification checklist

Run:

```bash
deno test main_test.ts
```

Expected:
- PASS

Run:

```bash
journalctl --user -u signal-agent-bridge.service -n 80 --no-pager
```

Expected:
- operator-focused logs only
- no raw user/assistant/tool content
- no `pi rpc raw` spam
- prompt/send/error milestones visible

Run:

```bash
journalctl --user -u signal-agent-bridge.service --no-pager | rg "raw|textPreview|preview:|presage interactive raw|pi rpc raw"
```

Expected:
- no matches in normal mode

Run trace-mode check:

```bash
SIGNAL_AGENT_TRACE_LOG=1 <your normal bridge start command>
```

Expected:
- raw payloads written to trace file only
- journald remains compact

---

If you want, I can execute this plan next.