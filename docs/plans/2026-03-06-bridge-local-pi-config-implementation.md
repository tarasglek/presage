# Bridge Local Pi Config Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make `signal-agent-bridge` run Pi with its own config root at `signal-agent-bridge/.pi`, bootstrapping `signal-agent-bridge/.pi/agent/*.json` from `~/.pi/agent/*.json` while still allowing global skills to be passed separately.

**Architecture:** Add a small bootstrap layer in `signal-agent-bridge/main.ts` that creates bridge-local config directories and copies missing global JSON config files into them. Then launch Pi with environment configured to use the bridge-local `.pi` root, while leaving skill loading explicit through `--skill` paths so global `~/.pi/agent/skills` can still be included.

**Tech Stack:** Deno TypeScript, filesystem helpers, environment variables, existing Pi RPC subprocess launcher.

---

### Task 1: Write failing tests for bridge-local Pi config bootstrap helpers

**Files:**
- Modify: `signal-agent-bridge/main_test.ts`
- Modify: `signal-agent-bridge/main.ts`

**Step 1: Add a test for selecting JSON config files only**

Add a pure helper test for a new exported function that filters a list of filenames/paths down to `.json` files only, excluding other extensions.

Example expectation:

```ts
assertEquals(
  filterPiAgentConfigFiles([
    "/home/taras/.pi/agent/auth.json",
    "/home/taras/.pi/agent/settings.json",
    "/home/taras/.pi/agent/notes.txt",
  ]),
  [
    "/home/taras/.pi/agent/auth.json",
    "/home/taras/.pi/agent/settings.json",
  ],
);
```

**Step 2: Run test to verify it fails**

Run:

```bash
cd signal-agent-bridge && deno test main_test.ts
```

Expected: FAIL because helper does not exist yet.

**Step 3: Add minimal helper implementation**

Implement exported pure helper(s) in `main.ts` for path filtering / bootstrap planning so tests can exercise behavior without heavy filesystem mocking.

**Step 4: Run test to verify it passes**

Run:

```bash
cd signal-agent-bridge && deno test main_test.ts
```

Expected: PASS for the new helper test.

### Task 2: Add bootstrap planning logic for copying missing config JSON files

**Files:**
- Modify: `signal-agent-bridge/main.ts`
- Modify: `signal-agent-bridge/main_test.ts`

**Step 1: Write failing tests for copy planning**

Add a pure helper test for a function that decides which files need copying from global to bridge-local config.

Expected behavior:
- copy missing `auth.json`
- do not overwrite existing `settings.json`
- ignore non-JSON files

Example:

```ts
assertEquals(
  planMissingPiAgentConfigCopies(
    ["auth.json", "settings.json", "notes.txt"],
    new Set(["settings.json"]),
  ),
  ["auth.json"],
);
```

**Step 2: Run test to verify it fails**

Run:

```bash
cd signal-agent-bridge && deno test main_test.ts
```

Expected: FAIL because planning helper does not exist yet.

**Step 3: Implement minimal planning helper**

Add exported pure helper in `main.ts`.

**Step 4: Run test to verify it passes**

Run:

```bash
cd signal-agent-bridge && deno test main_test.ts
```

Expected: PASS.

### Task 3: Implement filesystem bootstrap for bridge-local `.pi/agent`

**Files:**
- Modify: `signal-agent-bridge/main.ts`

**Step 1: Add runtime bootstrap function**

Implement a function that:
- ensures `signal-agent-bridge/.pi/agent/` exists
- reads `~/.pi/agent/`
- copies only missing `*.json` files into bridge-local `.pi/agent/`
- leaves existing bridge-local JSON untouched

Use exact directories:
- source: `/home/taras/.pi/agent/` via `HOME` resolution, not hardcoded user string in code
- target: `resolve(bridge cwd, ".pi/agent")`

**Step 2: Call bootstrap before starting Pi RPC**

Ensure this happens before `new Deno.Command("deno", ...)` launches Pi.

**Step 3: Add clear debug/info logging**

Log when:
- bridge-local config dir is prepared
- JSON files are copied
- existing files are preserved

### Task 4: Launch Pi with bridge-local config root

**Files:**
- Modify: `signal-agent-bridge/main.ts`

**Step 1: Identify the Pi config root env wiring**

Set Pi subprocess environment so it uses `signal-agent-bridge/.pi` as its config/home root.

**Step 2: Preserve existing env behavior**

Keep:
- inherited environment
- `ATTACHMENT_DIR`

Add bridge-local Pi root env alongside them.

**Step 3: Keep skills explicit**

Do not rely on the new config root for skill discovery. Continue passing desired skills via `--skill` paths so global `~/.pi/agent/skills` can still be included independently.

### Task 5: Update docs

**Files:**
- Modify: `signal-agent-bridge/README.md`

**Step 1: Document bridge-local config behavior**

Add short docs explaining:
- Pi config root is `signal-agent-bridge/.pi`
- bridge bootstraps missing `agent/*.json` from `~/.pi/agent/*.json`
- bridge-local JSON config is separate after initialization
- global skills can still be passed explicitly

### Task 6: Verify the implementation

**Files:**
- Check: `signal-agent-bridge/main.ts`
- Check: `signal-agent-bridge/main_test.ts`
- Check: `signal-agent-bridge/README.md`

**Step 1: Run tests**

Run:

```bash
cd signal-agent-bridge && deno test main_test.ts
```

Expected: all tests pass.

**Step 2: Search for bridge-local config references**

Run:

```bash
rg -n "\.pi/agent|ATTACHMENT_DIR|skill|config root|HOME|PI_" signal-agent-bridge/main.ts signal-agent-bridge/README.md
```

Expected: bridge-local config handling is visible and docs mention it.

**Step 3: Manual smoke expectation**

After launch, expected filesystem state:
- `signal-agent-bridge/.pi/agent/auth.json` exists
- `signal-agent-bridge/.pi/agent/settings.json` exists
- existing local JSON files are not overwritten
