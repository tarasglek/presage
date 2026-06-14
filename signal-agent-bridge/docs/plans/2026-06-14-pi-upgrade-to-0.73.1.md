# Pi Upgrade to 0.73.1 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Upgrade the Presage Signal bridge from Pi `0.67.4` to `0.73.1` with reproducible Deno dependency resolution and verified RPC/extension compatibility.

**Architecture:** The bridge launches Pi from `main.ts` via `deno run -A npm:@mariozechner/pi-coding-agent --mode rpc` and loads a local extension from `.pi/extensions/chat-control-ext.ts`. Dependency selection is controlled by `deno.json` imports and `deno.lock`; the runtime launch path should remain unchanged except for dependency resolution. Pi `0.73.1` depends on TypeBox 1.x, so the local extension must move from legacy `@sinclair/typebox` to bare `typebox` and `deno.json` must provide an explicit import-map entry for that bare specifier.

**Tech Stack:** Deno, TypeScript, npm package imports, Pi RPC mode, Pi extensions, systemd user service

---

## Current execution status

This plan was reviewed after execution had already begun.

Already completed in git history:

1. `3ed06044f chore: checkpoint before pi 0.73.1 upgrade`
2. `01ca728ed chore: pin pi coding agent to 0.73.1`

Current known working-tree state before continuing:

- `deno.json` already pins `@mariozechner/pi-coding-agent` to `0.73.1`.
- `.pi/extensions/chat-control-ext.ts` still imports `@sinclair/typebox`.
- `.pi/agent/settings.json` has a pre-existing local modification and must not be staged unless explicitly requested.
- This plan file is untracked until the final documentation commit.

---

## Review notes / plan improvements

- The original plan changed the extension import to `typebox` but did not add a matching `deno.json` import-map entry. Bare `typebox` imports need an explicit mapping for direct Deno checks such as `deno eval 'import("./.pi/extensions/chat-control-ext.ts")'`.
- `npm view @mariozechner/pi-coding-agent@0.73.1 dependencies.typebox` reports `^1.1.24`; use that as the local `typebox` import constraint.
- Remove the old `@sinclair/typebox` import-map entry if no project-local runtime code still imports it.
- Avoid empty verification commits. Verification should be recorded in the agent’s report; only commit changed files.
- Restarting `signal-agent-bridge.service` and sending a real Signal message affects the live service. Stop for explicit operator approval before Task 8.
- Preserve the package name `@mariozechner/pi-coding-agent` for this upgrade. Do not switch to the future `@earendil-works/pi-coding-agent` scope in this branch.

---

### Task 1: Baseline dependency and extension state — DONE

**Files inspected:**
- `deno.json`
- `deno.lock`
- `main.ts`
- `.pi/extensions/chat-control-ext.ts`
- `README.md`

**Completed verification:**

Run:

```bash
cd signal-agent-bridge
rg -n "@mariozechner/pi-coding-agent" deno.json deno.lock main.ts .pi/extensions -S
rg -n "npm:@mariozechner/pi-coding-agent|--mode rpc|--extension" main.ts -S
rg -n "@sinclair/typebox|from \"typebox\"" .pi/extensions -S
git status --short
```

Observed:

- `deno.json` originally declared `@mariozechner/pi-coding-agent@^0.54.1`.
- `deno.lock` resolved active Pi entries to `0.67.4`.
- `main.ts` launches `npm:@mariozechner/pi-coding-agent` in RPC mode and passes `.pi/extensions/chat-control-ext.ts` as an extension.
- `.pi/extensions/chat-control-ext.ts` imports `@sinclair/typebox`.
- Pre-existing local state included modified `.pi/agent/settings.json` and untracked plan file.

**Commit already created:**

```bash
git commit --allow-empty -m "chore: checkpoint before pi 0.73.1 upgrade"
```

---

### Task 2: Pin Pi to 0.73.1 in `deno.json` — DONE

**Files modified:**
- `deno.json`

**Completed change:**

Changed:

```json
"@mariozechner/pi-coding-agent": "npm:@mariozechner/pi-coding-agent@^0.54.1"
```

to:

```json
"@mariozechner/pi-coding-agent": "npm:@mariozechner/pi-coding-agent@0.73.1"
```

**Commit already created:**

```bash
git commit -m "chore: pin pi coding agent to 0.73.1"
```

---

### Task 3: Migrate the local extension to TypeBox 1.x

**Files:**
- Modify: `deno.json`
- Modify: `.pi/extensions/chat-control-ext.ts`

**Step 1: Update the import map**

In `deno.json`, replace the old TypeBox import entry:

```json
"@sinclair/typebox": "npm:@sinclair/typebox@^0.34.28"
```

with:

```json
"typebox": "npm:typebox@^1.1.24"
```

Expected: `deno.json` keeps the existing Pi `0.73.1` pin and no longer maps `@sinclair/typebox` unless another runtime import still needs it.

**Step 2: Update the extension import**

In `.pi/extensions/chat-control-ext.ts`, change:

```ts
import { Type } from "@sinclair/typebox";
```

to:

```ts
import { Type } from "typebox";
```

**Step 3: Verify no runtime legacy imports remain**

Run:

```bash
cd signal-agent-bridge
rg -n "@sinclair/typebox" deno.json main.ts .pi .agents -S
```

Expected: no matches in runtime code/import maps. Documentation-only matches are acceptable if clearly not runtime inputs.

**Step 4: Verify direct extension resolution**

Run:

```bash
cd signal-agent-bridge
deno eval 'import("./.pi/extensions/chat-control-ext.ts").then(() => console.log("ok"))'
```

Expected: prints `ok`. If Deno reports missing `typebox`, re-check the `deno.json` import map.

**Step 5: Commit**

Run:

```bash
cd signal-agent-bridge
git diff -- deno.json .pi/extensions/chat-control-ext.ts
git add deno.json .pi/extensions/chat-control-ext.ts
git commit -m "refactor: migrate bridge pi extension to typebox"
```

Expected: commit includes only the import-map and extension import changes.

---

### Task 4: Refresh `deno.lock` for Pi 0.73.1 and TypeBox 1.x

**Files:**
- Modify: `deno.lock`

**Step 1: Regenerate dependency resolution**

Run:

```bash
cd signal-agent-bridge
deno cache main.ts
```

Expected: success. `deno.lock` updates Pi package entries to `0.73.1` and adds/resolves `typebox` 1.x.

**Step 2: If lockfile does not update cleanly, force regeneration**

Only if Step 1 fails due to stale lock state, run:

```bash
cd signal-agent-bridge
cp deno.lock /tmp/signal-agent-bridge-deno.lock.before-pi-0.73.1
rm deno.lock
deno cache main.ts
```

Expected: new `deno.lock` resolves successfully. Keep the `/tmp` copy only for local comparison; do not commit it.

**Step 3: Verify selected versions**

Run:

```bash
cd signal-agent-bridge
rg -n "@mariozechner/pi-coding-agent@0.73.1|@mariozechner/pi-coding-agent@0.67.4|@mariozechner/pi-coding-agent@0.54.1|typebox" deno.lock deno.json -S
```

Expected:

- `deno.json` declares Pi `0.73.1`.
- `deno.lock` includes `@mariozechner/pi-coding-agent@0.73.1`.
- `deno.lock` includes `typebox` 1.x.
- Stale Pi entries may remain only if they are unreachable historical lock entries; investigate any active import-map entry still selecting `0.67.4` or `0.54.1`.

**Step 4: Commit**

Run:

```bash
cd signal-agent-bridge
git diff -- deno.lock
git add deno.lock
git commit -m "chore: refresh deno lockfile for pi 0.73.1"
```

---

### Task 5: Static startup verification

**Files:**
- Verify: `deno.json`
- Verify: `deno.lock`
- Verify: `main.ts`
- Verify: `.pi/extensions/chat-control-ext.ts`

**Step 1: Confirm Deno can cache the bridge entry point**

Run:

```bash
cd signal-agent-bridge
deno cache main.ts
```

Expected: exits 0 with no import or type-resolution errors.

**Step 2: Confirm direct extension import works**

Run:

```bash
cd signal-agent-bridge
deno eval 'import("./.pi/extensions/chat-control-ext.ts").then(() => console.log("ok"))'
```

Expected: prints `ok`.

**Step 3: Confirm the runtime launch path is unchanged**

Run:

```bash
cd signal-agent-bridge
rg -n "npm:@mariozechner/pi-coding-agent|--mode|rpc|chat-control-ext.ts|--continue|--session-dir" main.ts -S
```

Expected: `main.ts` still launches `npm:@mariozechner/pi-coding-agent` in RPC mode with the local extension and existing session flags.

**Step 4: Report verification output**

Do not create an empty commit. Include command output in the batch report.

---

### Task 6: Local bridge smoke test

**Files:**
- Verify: `main.ts`
- Verify: `.pi/extensions/chat-control-ext.ts`
- Verify runtime behavior only

**Step 1: Start the bridge with a timeout-controlled local run**

Run:

```bash
cd signal-agent-bridge
rm -f logs/bridge.log
timeout 45s deno task start || test $? -eq 124
```

Expected: the bridge starts and is terminated by `timeout` after 45 seconds. A non-timeout crash is a failure.

**Step 2: Inspect startup logs**

Run:

```bash
cd signal-agent-bridge
tail -n 160 logs/bridge.log
```

Expected: no TypeBox import failure, no extension-loader crash, no Pi RPC startup failure.

**Step 3: Exercise a simple agent turn if a local/manual bridge interaction path is available**

Use the existing local/manual bridge interaction path to send a prompt such as:

```text
reply with ok
```

Expected: bridge receives `agent_end` cleanly and returns a normal response.

If no safe local interaction path exists without Signal/service access, record that this step is deferred to Task 8.

**Step 4: Exercise tool execution if a local/manual bridge interaction path is available**

Send a prompt that should trigger a short bash command, for example:

```text
run `echo ok` with bash and a timeout
```

Expected: `tool_execution_start`, optional `tool_execution_update`, and `tool_execution_end` are handled without log errors or broken operator output.

If no safe local interaction path exists without Signal/service access, record that this step is deferred to Task 8.

**Step 5: Exercise extension-owned tools if a local/manual bridge interaction path is available**

Send prompts that cause the agent to call:

- `agent_llm_get`
- `agent_llm_set`

Expected: both tools are registered and execute successfully through the extension.

If no safe local interaction path exists without Signal/service access, record that this step is deferred to Task 8.

**Step 6: Report verification output**

Do not create an empty commit. Include log excerpts and any deferred checks in the batch report.

---

### Task 7: Check custom model/provider compatibility

**Files:**
- Inspect: `.pi/agent/settings.json` if present
- Inspect: `.pi/agent/models.json` if present
- Inspect: `README.md`
- Optional modify: this plan file or a follow-up note

**Step 1: Search for provider/model metadata that may need Pi migration**

Run:

```bash
cd signal-agent-bridge
rg -n "reasoningEffortMap|thinkingLevelMap|registerProvider\(|models.json|defaultThinkingLevel|enabledModels" .pi README.md main.ts docs -g '!node_modules' -S
```

Expected: identify whether local Pi config or bridge docs use deprecated provider/model metadata.

**Step 2: Inspect local settings without staging them**

Run:

```bash
cd signal-agent-bridge
git diff -- .pi/agent/settings.json
```

Expected: understand the pre-existing local modification. Do not stage `.pi/agent/settings.json` unless the user explicitly approves.

**Step 3: Record findings**

If deprecated keys are found, add a short follow-up note to this plan under “Compatibility findings”. If only current settings keys such as `defaultThinkingLevel` / `enabledModels` are found, record “no deprecated provider-map keys found”.

**Step 4: Commit only if documentation was changed**

If this plan or README was updated, run:

```bash
cd signal-agent-bridge
git add docs/plans/2026-06-14-pi-upgrade-to-0.73.1.md README.md
git commit -m "docs: record pi model compatibility check"
```

If no files changed, do not create an empty commit.

---

## Compatibility findings

Task 7 search found no deprecated `reasoningEffortMap`, `thinkingLevelMap`, or local `registerProvider(...)` definitions in bridge-owned runtime files. The only local Pi settings matches were current settings keys in `.pi/agent/settings.json`: `defaultThinkingLevel` and `enabledModels`. The `.pi/agent/settings.json` changes were pre-existing local state and were intentionally not staged by this upgrade.

---

### Task 8: Deploy and verify the user service — OPERATOR APPROVAL REQUIRED

**Stop before this task and ask the user for approval.** This restarts the live user service and may send/receive real Signal messages.

**Files:**
- Verify deployment behavior only
- Optional modify: `README.md` or this plan file if verification notes are worth preserving

**Step 1: Restart the service**

Run only after approval:

```bash
systemctl --user restart signal-agent-bridge.service
```

Expected: command exits 0.

**Step 2: Watch service startup logs**

Run:

```bash
journalctl --user -u signal-agent-bridge.service -n 160 --no-pager
```

Expected: clean startup, no Pi import errors, no extension load failures, no RPC crashes.

**Step 3: Verify one real end-to-end chat exchange**

Send a real Signal message through the bridge:

```text
reply with ok
```

Expected: bridge receives, processes, and replies normally.

**Step 4: Verify tool and extension behavior in the live path**

Send prompts that exercise:

- a short bash tool call with timeout
- `agent_llm_get`
- `agent_llm_set`

Expected: tool streaming and extension tools work; logs show no repeated warnings tied to `tool_execution_update`, extension loading, or provider transport.

**Step 5: Capture final live logs**

Run:

```bash
journalctl --user -u signal-agent-bridge.service -n 80 --no-pager
```

Expected: recent logs show a healthy bridge.

**Step 6: Commit documentation only if changed**

Run only if README or plan notes were updated:

```bash
cd signal-agent-bridge
git add README.md docs/plans/2026-06-14-pi-upgrade-to-0.73.1.md
git commit -m "docs: note pi 0.73.1 service verification"
```

---

## Live verification notes

After applying the Pi 0.73.1 extension API compatibility fix, the user service was restarted successfully. Fresh `systemctl --user status signal-agent-bridge.service` showed the Deno bridge, Pi subprocess, and Presage interactive subprocess running. Fresh journal logs after restart showed `bridge_start`, bridge-local Pi config preparation, and `presage_client_start` with no TypeBox import failures, extension load failures, Pi RPC process exits, parse errors, crashes, or panics.

`deno test -A` passed with 39 tests and 0 failures. `deno cache main.ts` succeeded. Direct extension import printed `ok`.

The real inbound Signal chat exchange and extension-tool exercise require an actual message from the configured target Signal chat. No documented safe non-interactive path exists in this repository to synthesize that inbound target message, so that manual chat exchange remains the only unverified rollout item.

---

### Task 9: Final cleanup and plan commit

**Files:**
- Modify: `docs/plans/2026-06-14-pi-upgrade-to-0.73.1.md`

**Step 1: Summarize final dependency state**

Run:

```bash
cd signal-agent-bridge
rg -n "@mariozechner/pi-coding-agent|\"typebox\"|@sinclair/typebox" deno.json deno.lock .pi/extensions/chat-control-ext.ts -S
```

Expected:

- `deno.json` pins `@mariozechner/pi-coding-agent` to `0.73.1`.
- `deno.json` maps `typebox` to `npm:typebox@^1.1.24`.
- `.pi/extensions/chat-control-ext.ts` imports `Type` from `typebox`.
- No runtime import-map or extension code references `@sinclair/typebox`.

**Step 2: Record package-scope follow-up**

Add this note to the plan if not already present:

```markdown
Pi 0.73.1 includes upstream work toward the future npm scope `@earendil-works/pi-coding-agent`, but this bridge intentionally remains on `@mariozechner/pi-coding-agent` for this upgrade. Switch package scopes only in a separate, intentional migration.
```

**Step 3: Final verification snapshot**

Run:

```bash
cd signal-agent-bridge
git status --short
```

If Task 8 was approved and run, also run:

```bash
journalctl --user -u signal-agent-bridge.service -n 50 --no-pager
```

Expected: working tree contains only intended uncommitted docs (if any) and any explicitly preserved local-only files such as `.pi/agent/settings.json`.

**Step 4: Commit this plan**

Run:

```bash
cd signal-agent-bridge
git add docs/plans/2026-06-14-pi-upgrade-to-0.73.1.md
git commit -m "docs: add pi 0.73.1 upgrade plan"
```

Expected: commit includes this plan file only.
