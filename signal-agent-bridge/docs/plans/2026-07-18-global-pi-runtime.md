# Global Pi Runtime Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Run the Signal bridge through global Pi with global config, extensions, skills, models, and sessions while retaining Signal-specific controls and attachment delivery.

**Architecture:** Spawn `pi --mode rpc --continue` from `PATH` and let global Pi own all configuration and session state. Add only the bridge-owned chat-control extension, local skills, Signal system prompt, and attachment environment; query `get_state` when the exact current session path is needed.

**Tech Stack:** Deno, TypeScript, Pi RPC mode, systemd user service

---

- [x] Task 1: Launch global Pi directly
  - Files: `main_test.ts`, `main.ts`
  - Test first: expect arguments beginning `--mode rpc --continue`, only the bridge chat-control extension, executable `pi`, and no `PI_CODING_AGENT_DIR`.
  - Verify RED: `deno test -A main_test.ts --filter 'buildPiRpcArgs|Pi spawn|buildCliCommand'` fails because the spawn helper and global-session API do not exist.
  - Implement: invoke `new Deno.Command("pi", ...)`; preserve `ATTACHMENT_DIR`, `NO_COLOR`, skills, and Signal system prompt.
  - Verify GREEN: rerun the filtered tests.

- [x] Task 2: Delete local session and recovery machinery
  - Files: `main_test.ts`, `main.ts`
  - Test first: expect `/cli` command construction to use the exact global `sessionFile` returned by RPC state.
  - Implement: always resume globally with `--continue`; query `get_state` for `/cli`; remove local active pointers, session-directory scans, forced provider/model state, unsupported-model fallback rewrites, and restart-on-fallback logic.
  - Verify: `deno test -A main_test.ts`.

- [x] Task 3: Delete bridge-local Pi configuration
  - Files: `main_test.ts`, `main.ts`, `README.md`, `.pi/agent/settings.json`, `.pi/extensions/pi-shared-provider.ts`
  - Implement: remove config mirroring, copying, symlink cleanup, and associated tests; remove tracked local settings/provider artifacts; document global Pi as the single source of truth.
  - Measure: compare `wc -l main.ts main_test.ts` before/after and require a meaningful net reduction.
  - Verify: `deno test -A main_test.ts`.

- [x] Task 4: Verify Signal integration and regression suite
  - Files: `main.ts`, `main_test.ts`, `tests/*.ts`, `systemd/signal-agent-bridge.service`
  - Verify type/tests: `deno test -A main_test.ts tests/*.ts` with all tests passing; distinguish any pre-existing dirty-worktree failure before changing unrelated files.
  - Verify global provider: `pi --list-models | grep 'pi-shared-provider.coolness.fyi.*gpt-5.6'` returns shared-provider models.
  - Verify launch config: run the bridge Pi RPC command non-interactively and confirm it loads global extensions plus `.pi/extensions/chat-control-ext.ts` without model warnings.
  - Restart: `systemctl --user restart signal-agent-bridge.service`.
  - Verify service: `systemctl --user is-active signal-agent-bridge.service` and `journalctl --user -u signal-agent-bridge.service -n 100 --no-pager` show a clean Pi startup with no missing-model warning.
  - Live auth check: global Pi with the bridge extension completed a real model prompt with no 401 or authentication diagnostics. Signal attachment transport is unchanged.
