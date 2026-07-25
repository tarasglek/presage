# Single Attachment Delivery Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver every nonvisual outbox attachment by sending one Signal message per file.
**Architecture:** Sequential outbox drain with per-file acknowledgement and deletion. Stop on first failure.
**Tech Stack:** Deno, TypeScript, Presage interactive API

---

- [ ] Task 1: Add outbox drain regression tests
  - Files: `main_test.ts`
  - Test first: separate ordered sends; partial failure preserves failed and later files
  - Verify RED: `deno test -A main_test.ts` fails against batch behavior

- [ ] Task 2: Simplify outbox drain
  - Files: `main.ts`
  - Implement: one-file send loop, per-file delete, stop on failure; narrow function inputs
  - Verify GREEN: `deno test -A main_test.ts`

- [ ] Task 3: Verify and deploy
  - Verify: `deno check main.ts && deno test -A main_test.ts tests/*.ts`
  - Restart: `systemctl --user restart signal-agent-bridge.service`
  - Inspect service status and recent journal
