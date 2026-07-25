# Rebase on Latest Presage Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Rebase the current `taras/experiment` branch onto latest upstream Presage `origin/main` while preserving the Signal/pi bridge work and producing a clean, reviewable branch.

**Architecture:** Treat `origin` (`git@github.com:whisperfish/presage.git`) as upstream Presage and `fork` (`git@github.com:tarasglek/presage.git`) as the personal fork. Protect the current branch state, rebase onto `origin/main`, resolve the known CLI/lockfile conflicts by composing upstream Presage behavior with local interactive JSON/bridge behavior, then verify both Rust and bridge Deno paths.

**Tech Stack:** Git, Rust/Cargo workspace, `presage-cli`, Deno-based `signal-agent-bridge`, pi coding agent npm package.

---

## Research snapshot: 2026-06-14

Run from git root `/home/taras/Documents/presage` unless a step explicitly says `signal-agent-bridge/`.

Current branch state at research time:

- Branch: `taras/experiment`
- HEAD: `8b2d1ec48 docs: note pi 0.73.1 service verification`
- Upstream: `origin/main` at `94208274e Remove accidental dbg!() (#413)`
- Merge-base: `c3d4dd564 fix: deadlock in libsignal-service on backpressure (#382)`
- Dirty files: modified `.pi/agent/settings.json`; untracked `signal-agent-bridge/docs/plans/2026-06-14-rebase-on-latest-presage.md`

Upstream commits since the branch base:

```text
20d39de13 Remove old TODO (#383)
fe3ed54c4 Bump libsignal-service to fix linking (#386)
7bbaf1ac7 Update libsignal-service-rs (#391)
06ae30778 Add support for updating the account profile (#390)
2dd2b598c Fix the expire timer (#397)
600c4ede5 Disable CDSI as default feature and fix transitive feature of libsqlite3-sys (#398)
55ed13742 Update libsignal-service-rs to latest commit (#401)
258c4e76d Test that all manager states are Send + Sync (#403)
6793c3e8c Fix opening the Sqlite store without a passphrase (#402)
70f1db6ca Store edit messages as-is (#408)
22251cc2d Store receipt messages (#409)
72d863a1e Handle delete-for-self messages (#411)
530a7d4fb Fix storage of expire timers for groups (#412)
94208274e Remove accidental dbg!() (#413)
```

Upstream changed areas:

- `Cargo.lock`: dependency updates from `libsignal-service-rs`, SQLite/CDSI changes.
- `README.md`: adds CDSI default-feature guidance and `libsqlite3-sys` patch example.
- `presage-cli/src/main.rs`: adds `UpdateProfile`; handles `DecryptionErrorMessage` in message printing.
- `presage-store-sqlite/**`: schema/query changes for group disappearing-message timers, receipt/edit/delete-for-self storage, no-passphrase open fix.
- `presage/src/**`: manager/store/model updates for profile updates, sync/send traits, receipt/edit/delete handling.

Local changed areas since the same base:

- `presage-cli/src/main.rs`: large local extension for `--json`, structured message events, interactive JSON mode, attachment paths, edit/delete targeting, initial-sync gating.
- `presage-cli/Cargo.toml` and `Cargo.lock`: local CLI dependencies for JSON/interactive support.
- `signal-agent-bridge/**`: Deno bridge, tests, skills, systemd service, pi 0.73.1 migration.
- Docs/plans and ignore/config files.

Predicted conflict set from `git merge-tree $(git merge-base HEAD origin/main) HEAD origin/main`:

- Definite content conflicts:
  - `Cargo.lock`
  - `presage-cli/src/main.rs`
- Expected upstream-only file moves/removals to accept:
  - `presage-store-sqlite/.sqlx/query-*.json` renames/removals/additions
- No conflict expected in `signal-agent-bridge/**`; it is local-only.

Conflict resolution intent:

- In `presage-cli/src/main.rs`, keep all local bridge/interactive JSON functionality and add upstream behavior:
  - Add `Cmd::UpdateProfile { given_name, family_name, about, emoji }` next to `RetrieveProfile`.
  - Add the upstream `Cmd::UpdateProfile` match arm after `Cmd::RetrieveProfile`, using `manager.update_profile(...)` and preserving the upstream validation that `--given-name` is required if any profile fields are updated.
  - Add `ContentBody::DecryptionErrorMessage(_)` handling to the local structured `print_message` match. Because local output pairs messages with a kind string, adapt upstream's plain output to something like:
    ```rust
    ContentBody::DecryptionErrorMessage(_) => Some((
        Msg::Received(&thread, "failed to decrypt a message".into()),
        "decryption_error",
    )),
    ```
  - Keep the local structured handling for `StoryMessage` and `PniSignatureMessage`; do not duplicate the upstream unstructured arms.
- In `Cargo.lock`, do not hand-edit beyond conflict marker removal unless trivial. Prefer resolving `Cargo.toml`/source first, then regenerate/check the lockfile with Cargo.
- For upstream SQLite `.sqlx` query files and migration files, accept upstream file set exactly unless a later compile/test proves local interactive logic needs an adjustment.

---

### Task 1: Confirm workspace state and protect local changes

**Files:**
- Inspect: working tree
- Potentially stash: `.pi/agent/settings.json`
- Keep untracked plan file: `signal-agent-bridge/docs/plans/2026-06-14-rebase-on-latest-presage.md`

**Step 1: Go to the git root**

Run:
```bash
cd /home/taras/Documents/presage
git rev-parse --show-toplevel
```
Expected: `/home/taras/Documents/presage`

**Step 2: Check current branch and dirty files**

Run:
```bash
git status --short --branch
```
Expected:
- Current branch is `taras/experiment`.
- `.pi/agent/settings.json` may be modified.
- This plan may be untracked until committed/stashed by the operator.

**Step 3: Stash local-only agent settings**

If `.pi/agent/settings.json` is not part of the rebase work, stash it:
```bash
git stash push -m "local pi settings before presage rebase" -- .pi/agent/settings.json
```
Expected: working tree is clean except for intentional untracked docs.

If the file should be committed instead, stop and ask before committing agent settings.

**Step 4: Create a safety branch**

Run:
```bash
git branch backup/taras-experiment-before-presage-rebase-20260614
```
Expected: backup branch points to the pre-rebase `taras/experiment` HEAD.

---

### Task 2: Fetch and re-check divergence

**Files:**
- None

**Step 1: Fetch all remotes and prune stale refs**

Run:
```bash
git fetch --all --prune
```
Expected: `origin/main` is current.

**Step 2: Recompute base and divergence**

Run:
```bash
base=$(git merge-base HEAD origin/main)
git log -1 --oneline "$base"
git log --oneline --decorate --reverse "$base..origin/main"
git log --oneline --decorate --reverse "$base..HEAD"
```
Expected:
- Base is still `c3d4dd564` unless upstream/branch changed after this plan.
- Upstream list resembles the research snapshot.

**Step 3: Reconfirm conflicting file overlap**

Run:
```bash
base=$(git merge-base HEAD origin/main)
comm -12 \
  <(git diff --name-only "$base..origin/main" | sort) \
  <(git diff --name-only "$base..HEAD" | sort)
```
Expected known overlaps:
```text
Cargo.lock
presage-cli/src/main.rs
```

---

### Task 3: Rebase `taras/experiment` onto `origin/main`

**Files:**
- Modify only files involved in rebase conflicts.

**Step 1: Start the rebase**

Run:
```bash
git rebase origin/main
```
Expected: rebase likely stops on `Cargo.lock` and/or `presage-cli/src/main.rs`.

**Step 2: Inspect conflicts**

Run:
```bash
git status --short
git diff --name-only --diff-filter=U
```
Expected: conflicted files include some subset of:
```text
Cargo.lock
presage-cli/src/main.rs
```

**Step 3: Resolve `presage-cli/src/main.rs` conflicts**

Use this resolution policy:

1. Preserve local imports/macros/helpers for JSON output and interactive mode.
2. Add any missing upstream imports required for profile updates.
3. In `enum Cmd`, keep local `Interactive` and all existing local commands, and add upstream `UpdateProfile` after `RetrieveProfile`.
4. In message rendering, keep local structured `(Msg, kind)` tuples and add a `DecryptionErrorMessage` case with kind `decryption_error`.
5. In the main command match, add upstream `Cmd::UpdateProfile` handling after `Cmd::RetrieveProfile`.
6. Remove conflict markers.

Run after editing:
```bash
grep -n '<<<<<<<\|=======\|>>>>>>>' presage-cli/src/main.rs || true
cargo fmt --check -p presage-cli
```
Expected:
- No conflict markers.
- Formatting either passes or identifies formatting needed. If needed, run `cargo fmt -p presage-cli` and stage the formatting changes.

**Step 4: Resolve `Cargo.lock` conflicts**

Preferred sequence:

```bash
grep -n '<<<<<<<\|=======\|>>>>>>>' Cargo.lock || true
cargo check -p presage-cli
```

If `Cargo.lock` still has conflict markers, resolve by composing upstream dependency updates with local CLI dependency additions. If composition is unclear, use Cargo to regenerate after source/Cargo.toml conflicts are gone:

```bash
cargo generate-lockfile
cargo check -p presage-cli
```

Expected:
- `Cargo.lock` has no conflict markers.
- `cargo check -p presage-cli` progresses far enough to validate dependency resolution, or reports source errors to fix before continuing.

**Step 5: Accept upstream SQLite query/migration file set if Git asks**

If conflicts appear under `presage-store-sqlite/.sqlx/` and local side is unchanged from the base, accept upstream:

```bash
git checkout --theirs -- presage-store-sqlite/.sqlx presage-store-sqlite/migrations
git add presage-store-sqlite/.sqlx presage-store-sqlite/migrations
```

Expected: upstream query files match the new schema with `disappearing_messages_timer` and receipt/edit/delete support.

**Step 6: Stage resolved files and continue**

Run:
```bash
git add presage-cli/src/main.rs Cargo.lock
git status --short
git rebase --continue
```
Expected: rebase advances or completes. Repeat conflict steps if later commits conflict.

**Step 7: Abort only if the rebase becomes unsafe**

Run only if necessary:
```bash
git rebase --abort
git switch backup/taras-experiment-before-presage-rebase-20260614
```
Expected: returns to pre-rebase state.

---

### Task 4: Verify the rebased Rust workspace

**Files:**
- Rust workspace files at repo root.

**Step 1: Check final graph and ancestry**

Run:
```bash
git status --short --branch
git merge-base --is-ancestor origin/main HEAD && echo "origin/main is ancestor of HEAD"
git log --oneline --decorate --graph --max-count=30
```
Expected:
- Branch is on top of latest `origin/main`.
- Working tree is clean except intentionally restored local settings.

**Step 2: Run focused Rust checks first**

Run:
```bash
cargo fmt --check
cargo check -p presage-cli
```
Expected: both pass.

**Step 3: Run broader Rust verification**

Run:
```bash
cargo check --workspace
cargo test --workspace
```
Expected:
- Workspace check passes.
- Tests pass, or failures are documented with exact failing tests and whether they are pre-existing/unrelated.

---

### Task 5: Verify the Signal/pi bridge

**Files:**
- `signal-agent-bridge/deno.json`
- `signal-agent-bridge/main.ts`
- `signal-agent-bridge/main_test.ts`
- `signal-agent-bridge/tests/bash-timeout-policy_test.ts`

**Step 1: Enter bridge directory**

Run:
```bash
cd /home/taras/Documents/presage/signal-agent-bridge
```
Expected: current directory contains `deno.json`.

**Step 2: Check available tasks**

Run:
```bash
deno task
```
Expected tasks include:
- `build-cli`
- `install-service`
- `start`

**Step 3: Run bridge tests/checks**

Run:
```bash
deno test -A
```
Expected: Deno bridge tests pass.

If type-checking is not covered by tests, also run:
```bash
deno check main.ts
```
Expected: type check passes.

**Step 4: Verify CLI build task from bridge path**

Run:
```bash
deno task build-cli
```
Expected: release build of `presage-cli` succeeds against the rebased upstream.

---

### Task 6: Restore local-only settings if stashed

**Files:**
- Potentially restore: `.pi/agent/settings.json`

**Step 1: Return to git root**

Run:
```bash
cd /home/taras/Documents/presage
```

**Step 2: Reapply stash only if needed**

Run:
```bash
git stash list --grep="local pi settings before presage rebase"
```
If present and still needed:
```bash
git stash pop
```
Expected:
- Local settings are restored.
- If conflicts occur in settings, resolve them locally and do not include them in branch commits unless explicitly requested.

**Step 3: Confirm final dirty state**

Run:
```bash
git status --short --branch
```
Expected: clean, or only documented local-only files are modified.

---

### Task 7: Push rebased branch to fork when ready

**Files:**
- None

**Step 1: Confirm rewritten history destination**

Run:
```bash
git remote -v
git branch --show-current
```
Expected:
- Current branch is `taras/experiment`.
- Push destination should be `fork`, not upstream `origin`.

**Step 2: Push with lease**

Run:
```bash
git push --force-with-lease fork taras/experiment
```
Expected:
- Fork branch updates safely.
- `--force-with-lease` prevents overwriting unexpected remote changes.

---

### Task 8: Report outcome

**Files:**
- None

**Step 1: Collect final evidence**

Run:
```bash
git rev-parse --short HEAD
git rev-parse --short origin/main
git status --short --branch
```

Report:
- New branch HEAD.
- Upstream `origin/main` base commit.
- Whether conflicts occurred and how `Cargo.lock` / `presage-cli/src/main.rs` were resolved.
- Verification commands run and exact results.
- Whether the branch was pushed to `fork/taras/experiment`.
