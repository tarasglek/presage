# Signal Steering During Compaction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make busy Signal input steer Pi, while buffering and combining input until compaction finishes.
**Architecture:** Pi events own lifecycle. Bridge submits prompts with steering behavior and sends final output only after settlement.
**Tech Stack:** Deno, TypeScript, Pi RPC, systemd

---

- [ ] Task 1: Add lifecycle and buffering tests
  - Files: `main_test.ts`
  - Test first: prompt RPC includes steering behavior; compaction buffer combines ordered messages; settlement, not agent end, completes work
  - Verify RED: `deno test -A main_test.ts`

- [ ] Task 2: Implement event-driven prompt lifecycle
  - Files: `main.ts`
  - Implement: track compaction events, buffer/combine input, use `streamingBehavior: "steer"`, complete on `agent_settled`, reduce per-prompt state
  - Verify GREEN: `deno test -A main_test.ts tests/*.ts`

- [ ] Task 3: Verify and deploy
  - Files: none
  - Verify: `deno check main.ts && deno test -A main_test.ts tests/*.ts`
  - Restart: `systemctl --user restart signal-agent-bridge.service`
  - Inspect: `systemctl --user status signal-agent-bridge.service --no-pager -l`
