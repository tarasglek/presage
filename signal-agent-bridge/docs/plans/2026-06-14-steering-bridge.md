# Signal Steering Bridge Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let Signal messages steer an active Pi run immediately instead of waiting for all tool calls to finish.

**Architecture:** Keep one active prompt at a time with an `activePrompt` guard. The Signal receive loop never awaits a long prompt; it starts prompt work in the background, routes messages to `runtime.steer()` while busy, and serializes outgoing Signal sends with a small send queue.

**Tech Stack:** Deno TypeScript, Pi RPC mode, Presage interactive client, Deno tests.

---

## Behavior

Commands kept:
- `/new`: reset session; if a prompt is active, abort it first and wait for cleanup.
- `/cancel`: abort active prompt only; no session reset.
- `/h` and `/help`: show concise help.

Commands removed:
- `/abort`
- `/cd`
- `/pwd`
- `/ls`

Routing:
- Idle normal message: starts a background prompt.
- Active normal message: calls `runtime.steer(text)`.
- Active prompt remains the only prompt; never run two prompts concurrently.
- Outgoing Signal messages are serialized to preserve order.

---

### Task 1: Add pure command/action routing tests

**Files:**
- Modify: `main.ts`
- Create or modify: `tests/steering-routing_test.ts`

**Step 1: Export a pure route helper**

Add or refactor toward a pure function like:

```ts
export type BridgeRoute =
  | { type: "help" }
  | { type: "new" }
  | { type: "cancel" }
  | { type: "prompt" }
  | { type: "steer" };

export function chooseBridgeRoute(text: string, hasActivePrompt: boolean): BridgeRoute {
  const trimmed = text.trim();
  if (trimmed === "/h" || trimmed === "/help") return { type: "help" };
  if (trimmed === "/new") return { type: "new" };
  if (trimmed === "/cancel") return { type: "cancel" };
  return hasActivePrompt ? { type: "steer" } : { type: "prompt" };
}
```

**Step 2: Write failing tests**

```ts
import { assertEquals } from "https://deno.land/std/assert/mod.ts";
import { chooseBridgeRoute } from "../main.ts";

Deno.test("idle messages start prompts", () => {
  assertEquals(chooseBridgeRoute("hello", false), { type: "prompt" });
});

Deno.test("active messages steer", () => {
  assertEquals(chooseBridgeRoute("stop and inspect logs", true), { type: "steer" });
});

Deno.test("only /new and /cancel are runtime commands", () => {
  assertEquals(chooseBridgeRoute("/new", true), { type: "new" });
  assertEquals(chooseBridgeRoute("/cancel", true), { type: "cancel" });
  assertEquals(chooseBridgeRoute("/abort", true), { type: "steer" });
  assertEquals(chooseBridgeRoute("/cd /tmp", false), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/pwd", false), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/ls", false), { type: "prompt" });
});
```

**Step 3: Run test to verify failure**

Run:

```bash
deno test -A tests/steering-routing_test.ts
```

Expected: FAIL until helper/export exists.

---

### Task 2: Add serialized Signal sender

**Files:**
- Modify: `main.ts`

**Step 1: Add small queue wrapper**

Near `sendSignal`, add:

```ts
class SignalSendQueue {
  private queue = Promise.resolve();

  constructor(
    private client: PresageInteractiveClient,
    private args: Args,
  ) {}

  send(message: string, attachmentFilepaths: string[] = []): Promise<void> {
    const next = this.queue.then(() =>
      sendSignal(this.client, this.args, message, attachmentFilepaths)
    );
    this.queue = next.catch(() => {});
    return next;
  }
}
```

**Step 2: Replace prompt/local sends**

Use `sendQueue.send(...)` in prompt work handlers and command replies. Keep `sendSignal` as low-level function.

**Step 3: Run existing tests**

```bash
deno test -A
```

Expected: existing tests pass.

---

### Task 3: Split command handling from prompt execution

**Files:**
- Modify: `main.ts`

**Step 1: Introduce active prompt state in `main()`**

After client start:

```ts
let activePrompt: Promise<void> | null = null;
const sendQueue = new SignalSendQueue(signal, args);
```

If `signal` client can restart, recreate `sendQueue` with the new client or make its client mutable.

**Step 2: Add `startPrompt` helper inside `main()`**

```ts
function startPrompt(text: string): void {
  const promptTask = (async () => {
    try {
      const reply = await runtime.prompt(text, async (workLine) => {
        await sendQueue.send(workLine);
      });
      await sendQueue.send(reply);
    } catch (error) {
      logger.error("prompt_task_error", { error: summarizeErrorForLog(error) });
      await sendQueue.send(`Prompt failed: ${summarizeErrorForLog(error)}`);
    } finally {
      if (activePrompt === promptTask) activePrompt = null;
    }
  })();
  activePrompt = promptTask;
}
```

**Step 3: Route messages without awaiting prompt**

Replace `await handleCommand(...)` with route logic:

```ts
const route = chooseBridgeRoute(finalText, activePrompt !== null);

if (route.type === "prompt") {
  startPrompt(finalText);
  continue;
}

if (route.type === "steer") {
  try {
    await runtime.steer(finalText);
    logger.info("steer_forwarded", { text: summarizeLoggedText(finalText), busy: true });
  } catch (error) {
    logger.error("steer_error", { error: summarizeErrorForLog(error) });
    await sendQueue.send(`Steer failed: ${summarizeErrorForLog(error)}`);
  }
  continue;
}
```

**Step 4: Remove or shrink old `handleCommand`**

Delete old `/abort`, `/cd`, `/pwd`, `/ls` code. Keep only helpers needed by route handling.

---

### Task 4: Implement `/cancel` and `/new` busy semantics

**Files:**
- Modify: `main.ts`

**Step 1: Add cancel logic**

```ts
if (route.type === "cancel") {
  if (!activePrompt) {
    await sendQueue.send("Nothing running.");
    continue;
  }
  await runtime.abort();
  await sendQueue.send("Cancelled.");
  continue;
}
```

Do not clear `activePrompt` directly. Let prompt task clear in `finally` after Pi emits `agent_end`.

**Step 2: Add new-session logic**

```ts
if (route.type === "new") {
  if (activePrompt) {
    await runtime.abort();
    await activePrompt.catch(() => {});
  }
  await runtime.resetSession();
  await sendQueue.send("Started new session (history cleared).");
  continue;
}
```

**Step 3: Add help text**

```ts
if (route.type === "help") {
  await sendQueue.send([
    "Available commands:",
    "/h, /help - Show this help message",
    "/cancel - Cancel current response",
    "/new - Cancel current response and start new session",
  ].join("\n"));
  continue;
}
```

---

### Task 5: Add integration-ish unit tests with fake runtime

**Files:**
- Modify: `main.ts`
- Create or modify: `tests/steering-routing_test.ts`

**Step 1: Extract testable handler**

If main-loop code becomes hard to test, extract a helper:

```ts
export type ActivePromptRef = { current: Promise<void> | null };
```

and a function that accepts fake runtime/send dependencies. Keep it small and pure where possible.

**Step 2: Test no concurrent prompts**

Create fake runtime with counters:
- `promptCalls`
- `steerCalls`
- `abortCalls`
- `resetCalls`

Assert:
- first idle message increments `promptCalls`
- second active message increments `steerCalls`
- `promptCalls` remains `1`

**Step 3: Test `/new` active behavior**

Assert order:
1. `abort`
2. active prompt settles
3. `reset`
4. send “Started new session...”

**Step 4: Test `/cancel` active behavior**

Assert:
- active `/cancel` calls `abort`
- does not call `reset`

---

### Task 6: Verify manually with live service

**Files:**
- None

**Step 1: Run tests**

```bash
deno test -A
```

Expected: PASS.

**Step 2: Restart service**

```bash
systemctl --user restart signal-agent-bridge.service
```

**Step 3: Watch logs**

```bash
journalctl --user -u signal-agent-bridge.service -f
```

**Step 4: Manual Signal test**

1. Send prompt that triggers a long tool call.
2. While tool call runs, send “cancel that, inspect X instead”.
3. Expected log: `incoming_message_accepted` before `prompt_work_queue_drained`.
4. Expected log: `steer_forwarded` during active prompt.
5. Send `/cancel`; expected current run aborts, session remains.
6. Send `/new`; expected current run aborts if needed, then session resets.

---

### Task 7: Commit implementation

**Files:**
- Stage only files touched for steering fix.

Run:

```bash
git status --short
git add main.ts tests/steering-routing_test.ts docs/plans/2026-06-14-steering-bridge.md
git commit -m "fix(bridge): process steering while prompts run"
```

Do not include unrelated existing changes unless explicitly requested.
