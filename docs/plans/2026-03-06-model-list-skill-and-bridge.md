# Model List Skill and Bridge Invocation Alignment Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Align the model-list skill and bridge documentation/runtime references to use `deno run -A npm:@mariozechner/pi-coding-agent` as the canonical Pi invocation.

**Architecture:** Make a minimal documentation/code alignment change. Update the skill to instruct RPC usage via the canonical Deno npm entrypoint, and update bridge docs/runtime strings so they describe and use the same invocation instead of wrapper- or package-path-specific entrypoints.

**Tech Stack:** Markdown docs, Deno TypeScript, Pi RPC mode.

---

### Task 1: Update model-list skill

**Files:**
- Modify: `signal-agent-bridge/skills/model-list/SKILL.md`

1. Replace `pi --mode rpc --no-session` with `deno run -A npm:@mariozechner/pi-coding-agent --mode rpc --no-session`.
2. Adjust wording so the skill clearly says this is the canonical way to run Pi for model listing.

### Task 2: Update bridge references

**Files:**
- Modify: `signal-agent-bridge/README.md`
- Modify: `signal-agent-bridge/main.ts` if needed

1. Confirm bridge runtime uses `deno run -A npm:@mariozechner/pi-coding-agent`.
2. Update any docs that still imply a different entrypoint.

### Task 3: Verify alignment

**Files:**
- Check: `signal-agent-bridge/skills/model-list/SKILL.md`
- Check: `signal-agent-bridge/README.md`
- Check: `signal-agent-bridge/main.ts`

1. Search for stale Pi invocation forms.
2. Verify remaining references are either intentionally different or updated.
