# Global Pi Runtime for Signal Bridge

## Goal

Make the Signal bridge use the installed global Pi runtime and global Pi state while retaining only Signal-specific transport behavior locally.

## Design

The bridge launches `pi` from `PATH` rather than starting a separately resolved npm package through Deno. Pi uses the normal global agent directory (`~/.pi/agent`) directly, so global authentication, settings, packages, extensions, skills, model providers, and sessions behave exactly like interactive global Pi.

The bridge continues to explicitly load its local `chat-control-ext.ts`, which contains bridge-specific runtime controls. It also supplies its local skills directory so the attachment-outbox instructions remain available alongside global skills.

Signal-specific behavior remains at the transport boundary:

- `--append-system-prompt` tells Pi that messages come from Signal, describes supported formatting, and requests iOS-friendly files.
- `ATTACHMENT_DIR` identifies where Pi stages outgoing files.
- The attachment-outbox skill describes safe staging behavior.
- The bridge converts incoming Signal messages and attachments into Pi prompts, monitors the outbox, and delivers replies/files through Presage.

Pi session storage is global. The bridge always resumes through global Pi's `--continue` behavior and asks RPC `get_state` for the exact session path when `/cli` needs it. It maintains no local session index or pointer.

## Simplification

Remove bridge-local Pi agent-directory mirroring, stale-entry cleanup, copied settings, the explicit legacy shared-provider extension, local session discovery, and unsupported-model session rewriting. Remove the hardcoded `npm:@mariozechner/pi-coding-agent` launch path. Global Pi is the single source of truth.

## Error Handling

If `pi` is absent from `PATH`, process startup fails clearly and the bridge logs a Pi RPC process error. Provider authentication and extension-loading errors are handled by global Pi exactly as they are in an interactive shell.

## Verification

Tests will assert that the bridge launches `pi`, does not set `PI_CODING_AGENT_DIR`, loads the local chat-control extension, preserves Signal prompt and attachment environment configuration, and no longer explicitly loads the shared-provider extension. Operational verification will compare available shared-provider models with global `pi`, restart the user service, and confirm that a real Signal prompt no longer returns 401.
