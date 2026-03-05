# Interactive JSON Protocol + Audio Handling Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make signal-agent-bridge consume structured interactive JSON (not `details` string parsing), fix unstable inbound polling, and support audio/attachment-only inbound messages.

**Architecture:** `presage-cli interactive` emits a typed `message` payload for inbound events. The bridge consumes this typed payload and only keeps `details` as compatibility fallback. Interactive receive stream is initialized once and reused for `wait_for_one_message` commands.

**Tech Stack:** Rust (`presage-cli`), TypeScript/Deno (`signal-agent-bridge`), Deno tests, Cargo build/tests.

---

### Task 1: Add structured inbound message payload in `presage-cli`
- Modify `presage-cli/src/main.rs`:
  - Add `InteractiveIncomingKind` and `InteractiveIncomingMessage`.
  - Extend `InteractiveResponse` with `message` field.
  - Add parser to map `ContentBody` into structured inbound payload.

### Task 2: Stabilize interactive receive path
- Modify `presage-cli/src/main.rs`:
  - Initialize `receive_messages()` stream once in `run_interactive_mode`.
  - Reuse pinned stream for each `wait_for_one_message` command.
  - Emit structured payload on success; explicit stream-ended error on EOF.

### Task 3: Switch bridge to typed message parsing
- Modify `signal-agent-bridge/main.ts`:
  - Add typed interactive response/message interfaces.
  - Add target filtering by structured `from` field.
  - Add mapping for `attachment_only` + audio to user-visible placeholder text.
  - Keep legacy `details` fallback only for compatibility.

### Task 4: Add/adjust tests
- Modify `signal-agent-bridge/main_test.ts`:
  - Add tests for typed message-to-agent text conversion:
    - normal text
    - attachment-only audio
    - attachment-only non-audio.

### Task 5: Verify
- Run:
  - `cd signal-agent-bridge && deno test main_test.ts`
  - `cargo test -p presage-cli --no-run`
  - `cargo build --release -p presage-cli`

### Task 6: Docs
- Update `signal-agent-bridge/README.md` to document structured interactive payload handling and audio placeholders.
