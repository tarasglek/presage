# Pi RPC Fatal Exit Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make an unexpected Pi RPC child exit terminate the bridge so systemd restarts the complete service.
**Architecture:** Add injectable RPC process lifecycle dependencies and generation-aware exit handling. Intentional stops invalidate the child generation; unexpected current-child exits invoke fatal termination.
**Tech Stack:** Deno, TypeScript, Deno test, systemd user services

---

- [x] Task 1: Add failing RPC lifecycle tests
  - Files: `main_test.ts`
  - Test first: prove unexpected child exit invokes fatal handling and intentional stop does not.
  - Verify RED: `deno test -A main_test.ts` should fail because `RpcClient` has no injectable fatal-exit behavior.

- [x] Task 2: Implement generation-aware fatal exit
  - Files: `main.ts`
  - Implement: export/inject the minimal RPC lifecycle dependencies, invalidate intentionally stopped children, reject pending requests, and invoke fatal handling only for an unexpected current-child exit.
  - Production fatal handler: terminate Deno with a non-zero exit code.
  - Verify GREEN: `deno test -A main_test.ts`.

- [x] Task 3: Verify the bridge suite
  - Files: no changes expected
  - Verify: `deno test -A` and `deno check main.ts` both pass.

- [x] Task 4: Deploy and verify recovery
  - Files: live user service only
  - Restart: `systemctl --user restart signal-agent-bridge.service`.
  - Verify: inspect `systemctl --user status`, process tree, and fresh `journalctl --user -u signal-agent-bridge.service` output for healthy Pi and Presage children with no startup errors.
