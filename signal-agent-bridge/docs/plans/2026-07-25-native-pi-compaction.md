# Native Pi Compaction Integration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Remove bridge-owned automatic-compaction state and route normal Signal input through Pi's native steering queue.
**Architecture:** Pi exclusively owns streaming, automatic compaction, overflow retry, and queued input. The bridge owns Signal transport, manual control commands, and one final-reply lifecycle.
**Tech Stack:** Deno, TypeScript, Pi RPC, systemd

---

- [ ] Task 1: Replace compaction-state tests with native-routing tests
  - Files: `main_test.ts`
  - Test first: remove expectations for `isCompactionFinishedEvent` and `combineBufferedMessages`; require busy input to use the same `prompt` RPC command with `streamingBehavior: "steer"`
  - Add regression coverage: `compaction_end` with `willRetry: true` must not gate subsequent normal input
  - Verify RED: `deno test -A main_test.ts` should fail until obsolete helpers/state and routing are changed

- [ ] Task 2: Delete the duplicate compaction state machine
  - Files: `main.ts`
  - Remove: `isCompacting`, `onCompactionEnd`, compaction-finished inference, bridge message buffer, buffer flushing, and related branches
  - Change: submit active normal input through `prompt` with `streamingBehavior: "steer"`; retain compaction events only as structured logs
  - Preserve: `agent_settled` final-reply completion, manual `/compact`, `/cancel`, `/new`, read receipts, and serialized Signal output
  - Verify GREEN: `deno test -A main_test.ts tests/*.ts`

- [ ] Task 3: Validate lifecycle and deploy
  - Files: `main.ts`, `main_test.ts`
  - Verify static checks: `deno check main.ts main_test.ts`
  - Verify full suite: `deno test -A main_test.ts tests/*.ts`
  - Restart: `systemctl --user restart signal-agent-bridge.service`
  - Inspect: `systemctl --user status signal-agent-bridge.service --no-pager -l`
  - Confirm logs show normal input accepted after compaction without `message_buffered_during_compaction`
