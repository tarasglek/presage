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

Pi session storage is global. The bridge keeps a small local active-session pointer so it can resume the Signal conversation without maintaining a separate Pi agent directory or mirrored configuration tree.

## Simplification

Remove bridge-local Pi agent-directory mirroring, stale-entry cleanup, copied settings, and the explicit legacy shared-provider extension. Remove the hardcoded `npm:@mariozechner/pi-coding-agent` launch path. Existing `pi-sessions` migration or pointer compatibility should preserve the current Signal conversation where practical, but new sessions are created in global Pi session storage.

## Error Handling

If `pi` is absent from `PATH`, process startup fails clearly and the bridge logs a Pi RPC process error. Provider authentication and extension-loading errors are handled by global Pi exactly as they are in an interactive shell.

## Verification

Tests will assert that the bridge launches `pi`, does not set `PI_CODING_AGENT_DIR`, loads the local chat-control extension, preserves Signal prompt and attachment environment configuration, and no longer explicitly loads the shared-provider extension. Operational verification will compare available shared-provider models with global `pi`, restart the user service, and confirm that a real Signal prompt no longer returns 401.
