# Signal-Controlled Agent Wrapper (Deno + npm package) Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a standalone Deno app that requires `--uuid` and `--presage <path>`, consumes Signal messages from Presage JSON output, filters by sender UUID, and controls the agent via `npm:@mariozechner/pi-coding-agent` SDK (no RPC mode).

**Architecture:** Initialize a Deno project, add `npm:@mariozechner/pi-coding-agent`, create a long-running bridge loop (`presage --json sync -q` polling), parse structured message events, map accepted messages/commands into SDK session calls, and send responses/notifications back over Signal with Presage `send`.

**Tech Stack:** Deno, TypeScript, `Deno.Command`, `npm:@mariozechner/pi-coding-agent`, Presage JSON mode.

---

### Task 1: Bootstrap Deno project

**Files:**
- Create: `<new-project>/deno.json`
- Create: `<new-project>/main.ts`
- Create: `<new-project>/README.md`

**Step 1: Initialize project**
```bash
mkdir -p signal-agent-bridge
cd signal-agent-bridge
deno init
```

**Step 2: Add dependency**
```bash
deno add npm:@mariozechner/pi-coding-agent
```

**Step 3: Verify import compiles**
- Add minimal import/use in `main.ts`.

**Step 4: Run type check**
```bash
deno check main.ts
```

---

### Task 2: Implement strict arg parsing (required flags)

**Files:**
- Modify: `main.ts`
- Create: `args.ts`
- Create: `args_test.ts`

**Step 1: Write failing tests**
- missing `--uuid` -> fail
- missing `--presage` -> fail
- both present -> pass

**Step 2: Implement parser**
- required: `--uuid`, `--presage`
- optional: `--poll-ms`, `--cwd`, `--model`

**Step 3: Run tests**
```bash
deno test args_test.ts
```

---

### Task 3: Parse/filter Presage JSON events by UUID

**Files:**
- Create: `presage_events.ts`
- Create: `presage_events_test.ts`

**Step 1: Write failing tests**
- accept only `type=message`, `direction=received`, `thread.kind=contact`, matching `thread.uuid`
- ignore non-message lines, malformed JSON, non-matching UUID

**Step 2: Implement parser**
- return `{ timestamp, text, uuid } | null`

**Step 3: Run tests**
```bash
deno test presage_events_test.ts
```

---

### Task 4: Build agent runtime via SDK (no RPC)

**Files:**
- Create: `agent_runtime.ts`
- Create: `agent_runtime_test.ts`

**Step 1: Write failing tests for command routing surface**
- `prompt(text)`
- `abort()`
- `newSession()`
- `setCwd(path)`

**Step 2: Implement runtime wrapper around `createAgentSession`**
- instantiate session once
- expose methods needed by bridge
- allow session recreation for `/new`, `/cd`, `/ls` reset semantics

**Step 3: Run tests**
```bash
deno test agent_runtime_test.ts
```

---

### Task 5: Implement Signal command semantics

**Files:**
- Create: `commands.ts`
- Create: `commands_test.ts`

**Step 1: Write failing tests**
- `/abort` -> abort current work
- `/new` -> reset agent history/session
- `/cd <path>` -> change cwd + reset session
- `/ls [path]` -> list dir + reset session
- other text -> prompt

**Step 2: Implement parser + dispatcher interface**

**Step 3: Run tests**
```bash
deno test commands_test.ts
```

---

### Task 6: Implement Presage bridge loop

**Files:**
- Modify: `main.ts`
- Create: `bridge.ts`
- Create: `bridge_test.ts`

**Step 1: Write failing tests**
- spawns `<presage> --json sync -q`
- emits only matching UUID events
- deduplicates by timestamp

**Step 2: Implement loop**
- poll sync
- parse events
- dispatch accepted commands/messages to agent runtime

**Step 3: Add retry/backoff and error handling**

**Step 4: Run tests**
```bash
deno test bridge_test.ts
```

---

### Task 7: Outbound Signal notifications/responses

**Files:**
- Create: `signal_send.ts`
- Create: `signal_send_test.ts`

**Step 1: Implement send helper**
- `<presage> send --uuid <uuid> --message <text>`

**Step 2: Notify for lifecycle events**
- startup ready
- processing prompt
- command completed
- errors

**Step 3: Ensure long output truncation strategy**
- keep under Signal practical limits

**Step 4: Run tests**
```bash
deno test signal_send_test.ts
```

---

### Task 8: End-to-end wiring in `main.ts`

**Files:**
- Modify: `main.ts`
- Modify: `README.md`

**Step 1: Wire components**
- args -> bridge -> command parser -> agent runtime -> signal sender

**Step 2: Document usage**
```bash
deno run -A main.ts --uuid <contact-uuid> --presage /path/to/presage-cli
```

**Step 3: Document command behavior**
- `/abort`, `/new`, `/cd`, `/ls`
- `/new`, `/cd`, `/ls` reset session/history

---

### Task 9: Verification checklist

**Step 1: Run all tests**
```bash
deno test
```

**Step 2: Run type check**
```bash
deno check main.ts
```

**Step 3: Manual smoke test**
- non-target UUID ignored
- target UUID prompt processed
- `/abort` interrupts
- `/new` resets
- `/cd` changes dir + resets
- `/ls` returns listing + resets
- response/notification delivered over Signal
