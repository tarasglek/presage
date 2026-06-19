# Signal Bridge CLI Command Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a `/cli` Signal bridge command that hands off the current bridge session to a minimal local `pi` invocation and starts a fresh Signal-side session.

**Architecture:** Treat `/cli` as a bridge-local control command, like `/help` and `/new`, not as a prompt or steering message. Generate the command from the live `AgentRuntime` state: current working directory plus newest exact session file under `pi-sessions/`, send it to Signal, then reset the bridge runtime to a new session so Signal and local Pi do not keep appending to the same session file. Keep the user-facing command short by using `cd <cwd>` and relative paths.

**Tech Stack:** Deno TypeScript bridge (`signal-agent-bridge/main.ts`), Pi CLI (`pi`), Deno tests (`main_test.ts`).

---

## Design

### User-facing behavior

When the user sends `/cli` to the bridge, the bridge replies with a handoff message containing a shell command similar to:

```sh
cd /home/taras/Documents/presage/signal-agent-bridge && PI_CODING_AGENT_DIR=.pi/agent pi --session pi-sessions/2026-06-14T10-06-32-821Z_019ec598-e775-73a2-a3cc-9d3121f2328b.jsonl
```

Rules:

- Use the installed `pi` binary directly.
- Do not mention or use `deno run`, `npm:...`, or RPC mode.
- Use `--session <relative-session-file>` when an exact latest session file exists.
- Prefer relative session/config paths after `cd <cwd>` to avoid redundant long absolute paths.
- Shell-quote paths safely so spaces and punctuation work.
- Do not include `ATTACHMENT_DIR` unless a future need appears; outside Signal, continuing the session is the core use case.
- Do not allow concurrent continuation of the same session from Signal and local Pi. `/cli` is a handoff: after sending the command, the bridge starts a new Signal-side session.
- If a prompt or compaction is active, `/cli` should not race with it. Either reject with a short status (`Cannot hand off while running. Use /cancel first.`) or cancel first only if explicitly implemented and tested. Prefer rejecting while active for minimal surprise.

Fallback when no session file exists yet:

```sh
cd /active/cwd && PI_CODING_AGENT_DIR=.pi/agent pi --session-dir ./pi-sessions/ --continue
```

### Command list behavior

`/help` must list `/cli`.

After `/new`, the reply must include the available command list, for example:

```text
Started new session (history cleared).

Commands: /cli /compact /new /cancel /help
```

This gives users an immediate reminder of bridge controls after resetting context.

### Session selection and handoff

Use the newest regular `*.jsonl` file in `<cwd>/pi-sessions`, by file modification time. This matches the bridge's current local session storage layout and avoids requiring Pi RPC to expose the active session ID.

After sending the command for that exact session, call `runtime.resetSession()` so future Signal messages start fresh and do not append to the handed-off session. The local `pi --session ...` process becomes the owner of the old session.

If reading the session directory fails because it does not exist, treat it as no session and use the fallback command. If reading fails for another reason, log it and use the fallback command rather than failing the user command.

### Error handling

- `/cli` should always produce a usable command if possible.
- Session discovery failures should not crash the bridge loop.
- If `/cli` uses the fallback `--continue` command because no exact session file exists, still reset the Signal-side session after sending the fallback.
- If `runtime.resetSession()` fails after sending the command, send a follow-up warning status so the user knows Signal may still be on the old session.
- The command generator should be unit-testable without launching Pi or Presage.

---

## Implementation Plan

### Task 1: Add route parsing for `/cli`

**Files:**
- Modify: `signal-agent-bridge/main.ts`
- Test: `signal-agent-bridge/main_test.ts`

**Step 1: Write the failing route test**

Add to the existing route tests in `main_test.ts`:

```ts
Deno.test("chooseBridgeRoute recognizes cli command", () => {
  assertEquals(chooseBridgeRoute("/cli", false), { type: "cli" });
  assertEquals(chooseBridgeRoute(" /cli ", true), { type: "cli" });
});
```

**Step 2: Run the test to verify it fails**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "chooseBridgeRoute recognizes cli command"
```

Expected: FAIL because `BridgeRoute` does not include `cli` and `/cli` currently routes as prompt/steer.

**Step 3: Implement minimal route support**

In `main.ts`:

- Extend `BridgeRoute` with `{ type: "cli" }`.
- Add exact command parsing in `chooseBridgeRoute`:

```ts
if (trimmed === "/cli") return { type: "cli" };
```

Place it with the other exact slash commands.

**Step 4: Run the test to verify it passes**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "chooseBridgeRoute recognizes cli command"
```

Expected: PASS.

**Step 5: Commit**

```bash
cd /home/taras/Documents/presage
git add signal-agent-bridge/main.ts signal-agent-bridge/main_test.ts
git commit -m "feat(bridge): route cli control command"
```

### Task 2: Add shell-safe CLI command generation

**Files:**
- Modify: `signal-agent-bridge/main.ts`
- Test: `signal-agent-bridge/main_test.ts`

**Step 1: Write failing tests for command formatting**

Add tests for exported pure helpers:

```ts
Deno.test("buildCliCommand uses exact relative session path", () => {
  const command = buildCliCommand({
    cwd: "/repo/signal-agent-bridge",
    sessionFileName: "2026-06-14T10-06-32-821Z_019ec598-e775-73a2-a3cc-9d3121f2328b.jsonl",
  });
  assertEquals(
    command,
    "cd /repo/signal-agent-bridge && PI_CODING_AGENT_DIR=.pi/agent pi --session pi-sessions/2026-06-14T10-06-32-821Z_019ec598-e775-73a2-a3cc-9d3121f2328b.jsonl",
  );
});

Deno.test("buildCliCommand falls back to continue without session file", () => {
  const command = buildCliCommand({
    cwd: "/repo/signal-agent-bridge",
    sessionFileName: null,
  });
  assertEquals(
    command,
    "cd /repo/signal-agent-bridge && PI_CODING_AGENT_DIR=.pi/agent pi --session-dir ./pi-sessions/ --continue",
  );
});

Deno.test("buildCliCommand shell-quotes unsafe paths", () => {
  const command = buildCliCommand({
    cwd: "/repo/with space/signal-agent-bridge",
    sessionFileName: "file with ' quote.jsonl",
  });
  assertEquals(
    command,
    "cd '/repo/with space/signal-agent-bridge' && PI_CODING_AGENT_DIR=.pi/agent pi --session 'pi-sessions/file with '\'' quote.jsonl'",
  );
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "buildCliCommand"
```

Expected: FAIL because `buildCliCommand` is not implemented/exported.

**Step 3: Implement the pure helpers**

Add to `main.ts` near other small exported helpers:

```ts
function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function buildCliCommand(
  options: { cwd: string; sessionFileName: string | null },
): string {
  const cd = `cd ${shellQuote(options.cwd)}`;
  const env = "PI_CODING_AGENT_DIR=.pi/agent";
  if (options.sessionFileName) {
    const sessionPath = `pi-sessions/${options.sessionFileName}`;
    return `${cd} && ${env} pi --session ${shellQuote(sessionPath)}`;
  }
  return `${cd} && ${env} pi --session-dir ./pi-sessions/ --continue`;
}
```

**Step 4: Run tests to verify they pass**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "buildCliCommand"
```

Expected: PASS.

**Step 5: Commit**

```bash
cd /home/taras/Documents/presage
git add signal-agent-bridge/main.ts signal-agent-bridge/main_test.ts
git commit -m "feat(bridge): format cli resume command"
```

### Task 3: Discover the latest session file from runtime cwd

**Files:**
- Modify: `signal-agent-bridge/main.ts`
- Test: `signal-agent-bridge/main_test.ts`

**Step 1: Write failing tests for newest session discovery**

Add tests using a temp directory:

```ts
Deno.test("latestSessionFileName returns newest jsonl file", async () => {
  const dir = await Deno.makeTempDir();
  const sessionDir = `${dir}/pi-sessions`;
  await Deno.mkdir(sessionDir);
  await Deno.writeTextFile(`${sessionDir}/old.jsonl`, "old");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await Deno.writeTextFile(`${sessionDir}/new.jsonl`, "new");
  await Deno.writeTextFile(`${sessionDir}/ignore.txt`, "ignore");

  assertEquals(await latestSessionFileName(dir), "new.jsonl");
});

Deno.test("latestSessionFileName returns null when missing", async () => {
  const dir = await Deno.makeTempDir();
  assertEquals(await latestSessionFileName(dir), null);
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "latestSessionFileName"
```

Expected: FAIL because `latestSessionFileName` is not implemented/exported.

**Step 3: Implement session discovery**

Add to `main.ts`:

```ts
export async function latestSessionFileName(cwd: string): Promise<string | null> {
  const sessionDir = resolve(cwd, "pi-sessions");
  let latest: { name: string; mtime: number } | null = null;
  try {
    for await (const entry of Deno.readDir(sessionDir)) {
      if (!entry.isFile || !entry.name.endsWith(".jsonl")) continue;
      const path = join(sessionDir, entry.name);
      const stat = await Deno.stat(path);
      const mtime = stat.mtime?.getTime() ?? 0;
      if (!latest || mtime > latest.mtime) {
        latest = { name: entry.name, mtime };
      }
    }
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    logger.warn("cli_session_discovery_error", {
      error: summarizeErrorForLog(error),
    });
    return null;
  }
  return latest?.name ?? null;
}
```

**Step 4: Run tests to verify they pass**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "latestSessionFileName"
```

Expected: PASS.

**Step 5: Commit**

```bash
cd /home/taras/Documents/presage
git add signal-agent-bridge/main.ts signal-agent-bridge/main_test.ts
git commit -m "feat(bridge): find latest pi session file"
```

### Task 4: Wire `/cli` into the bridge loop as a handoff

**Files:**
- Modify: `signal-agent-bridge/main.ts`
- Test: `signal-agent-bridge/main_test.ts`

**Step 1: Add runtime method**

Add to `AgentRuntime`:

```ts
async cliCommand(): Promise<string> {
  return buildCliCommand({
    cwd: this.cwd,
    sessionFileName: await latestSessionFileName(this.cwd),
  });
}
```

**Step 2: Add handoff status text helper**

Add an exported pure helper for user-facing text:

```ts
export function cliHandoffStatusText(command: string): string {
  return `Continue locally:\n\n${command}\n\nSignal bridge has started a new session.`;
}
```

Add a focused test:

```ts
Deno.test("cliHandoffStatusText explains handoff", () => {
  const text = cliHandoffStatusText("cd /repo && PI_CODING_AGENT_DIR=.pi/agent pi --session pi-sessions/a.jsonl");
  assertStringIncludes(text, "Continue locally:");
  assertStringIncludes(text, "pi --session pi-sessions/a.jsonl");
  assertStringIncludes(text, "Signal bridge has started a new session.");
});
```

**Step 3: Handle route in the main loop**

Add a route branch before prompt/steer handling or alongside other control commands. Reject while an operation is active to avoid handing off a session that is still being written:

```ts
if (route.type === "cli") {
  if (activeOp.current) {
    await sendQueue.sendStatus("Cannot hand off while running. Use /cancel first.");
    continue;
  }
  logger.info("Handling /cli");
  const command = await runtime.cliCommand();
  await runtime.resetSession();
  await sendQueue.sendStatus(cliHandoffStatusText(command));
  continue;
}
```

If implementation wants to be extra defensive, wrap the reset in `try/catch` and send the command before reset only if preserving the handoff command is more important than atomicity. Prefer the sequence above: compute command, reset, then send one clear status after successful reset.

**Step 4: Run focused route/helper tests**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "cli|buildCliCommand|latestSessionFileName"
```

Expected: PASS.

**Step 5: Commit**

```bash
cd /home/taras/Documents/presage
git add signal-agent-bridge/main.ts signal-agent-bridge/main_test.ts
git commit -m "feat(bridge): hand off session with cli command"
```

### Task 5: Update command help and `/new` response

**Files:**
- Modify: `signal-agent-bridge/main.ts`
- Test: `signal-agent-bridge/main_test.ts`

**Step 1: Write failing tests for user-facing command list**

Export a helper if needed:

```ts
Deno.test("bridgeHelpText lists cli command", () => {
  assertStringIncludes(bridgeHelpText(), "/cli");
});

Deno.test("newSessionStatusText includes commands", () => {
  assertStringIncludes(newSessionStatusText(), "Started new session");
  assertStringIncludes(newSessionStatusText(), "Commands: /cli /compact /new /cancel /help");
});
```

If `assertStringIncludes` is not currently imported, add it from `@std/assert`.

**Step 2: Run tests to verify they fail**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "bridgeHelpText|newSessionStatusText"
```

Expected: FAIL until helpers/text are updated/exported.

**Step 3: Implement command list helpers**

Add a single source of truth:

```ts
const BRIDGE_COMMANDS = ["/cli", "/compact", "/new", "/cancel", "/help"] as const;

function bridgeCommandListText(): string {
  return `Commands: ${BRIDGE_COMMANDS.join(" ")}`;
}

export function newSessionStatusText(): string {
  return `Started new session (history cleared).\n\n${bridgeCommandListText()}`;
}
```

Update `bridgeHelpText()` to include `/cli`, and optionally use `BRIDGE_COMMANDS` for consistency.

Update `/new` handling from:

```ts
await sendQueue.sendStatus("Started new session (history cleared).");
```

to:

```ts
await sendQueue.sendStatus(newSessionStatusText());
```

Export `bridgeHelpText` only if the test needs it.

**Step 4: Run tests to verify they pass**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all main_test.ts --filter "bridgeHelpText|newSessionStatusText"
```

Expected: PASS.

**Step 5: Commit**

```bash
cd /home/taras/Documents/presage
git add signal-agent-bridge/main.ts signal-agent-bridge/main_test.ts
git commit -m "feat(bridge): show cli command in controls"
```

### Task 6: Full bridge verification

**Files:**
- Verify: `signal-agent-bridge/main.ts`
- Verify: `signal-agent-bridge/main_test.ts`
- Optionally modify: `signal-agent-bridge/README.md`

**Step 1: Run all bridge tests**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno test --allow-all
```

Expected: PASS.

**Step 2: Type-check the bridge**

Run:

```bash
cd /home/taras/Documents/presage/signal-agent-bridge
deno check main.ts main_test.ts
```

Expected: PASS.

**Step 3: Optionally update docs**

If the README command list is kept in sync with runtime help, add `/cli` under `Controls in Signal`:

```markdown
- `/cli` — show a local `pi` command to continue the current session outside Signal
```

**Step 4: Commit docs if changed**

```bash
cd /home/taras/Documents/presage
git add signal-agent-bridge/README.md
git commit -m "docs(bridge): document cli control command"
```

Skip this commit if README is not changed.

**Step 5: Final status check**

Run:

```bash
cd /home/taras/Documents/presage
git status --short
```

Expected: only pre-existing local changes remain, or a clean tree if those were intentionally included elsewhere.
