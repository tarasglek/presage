# Remove History Reset After Local Commands Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Stop the Signal bridge from resetting agent session history when `/ls` or `/cd` commands are used.

**Architecture:** Modify the `handleCommand` function in `main.ts` to remove `runtime.resetSession()` calls and associated "history reset" notifications.

**Tech Stack:** Deno, TypeScript

---

### Task 1: Remove history reset from `/cd` command

**Files:**
- Modify: `main.ts`

**Step 1: Write the failing test**
There are no existing tests for `handleCommand` that I can easily run (it takes many complex arguments). I will rely on manual verification and code review for this simple change.

**Step 2: Modify `handleCommand` for `/cd`**
Remove the line that resets the session.

```typescript
// main.ts around line 845
  if (text.startsWith("/cd ")) {
    const requested = text.slice(4).trim();
    log.info("Handling /cd", { requested });
    await runtime.setCwd(requested);
    // REMOVE: await runtime.resetSession();
    await sendSignal(
      signal,
      args,
      `Changed directory to ${runtime.getCwd()}.`, // Updated message
      log,
    );
    return;
  }
```

**Step 3: Commit**
```bash
git add main.ts
git commit -m "refactor: do not reset history after /cd command"
```

### Task 2: Remove history reset from `/ls` command

**Files:**
- Modify: `main.ts`

**Step 1: Modify `handleCommand` for `/ls`**
Remove the reset session call and the secondary notification message.

```typescript
// main.ts around line 869
  if (text.startsWith("/ls")) {
    const suffix = text.slice(3).trim();
    const listPath = suffix
      ? resolve(runtime.getCwd(), suffix)
      : runtime.getCwd();
    log.info("Handling /ls", { listPath });

    const res = await run("ls", ["-la", listPath], runtime.getCwd());
    await sendSignal(
      signal,
      args,
      (res.stdout || res.stderr || "(no output)").trim(),
      log,
    );
    // REMOVE: await runtime.resetSession();
    // REMOVE: await sendSignal(signal, args, "History reset after /ls.", log);
    return;
  }
```

**Step 2: Commit**
```bash
git add main.ts
git commit -m "refactor: do not reset history after /ls command"
```

### Task 3: Final Verification

**Step 1: Manual review**
Ensure no other `resetSession` calls remain that are triggered by standard user commands unless explicitly requested (like `/new`).

**Step 2: Verification**
The user will verify this by using the bridge.
