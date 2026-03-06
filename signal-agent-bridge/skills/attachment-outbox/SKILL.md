---
name: attachment-outbox
description: Create files for Signal delivery by writing outputs to ATTACHMENT_DIR. Use proactively when file output is more useful, or when user asks for generated files/attachments.
---

# Attachment Outbox

When generating files for the user, use this workflow:

1. Create files in a temporary directory under `/tmp`.
2. Copy final files into `$ATTACHMENT_DIR`.
3. Report the copied file paths in `$ATTACHMENT_DIR`.

## Rules

- Do **not** write final files directly to `$ATTACHMENT_DIR`.
- Do **not** read or inspect existing files in `$ATTACHMENT_DIR` unless explicitly asked.
- Always `cp` from `/tmp/...` to `$ATTACHMENT_DIR` for final handoff.
- Assume the user is on iOS and choose attachment formats that are likely to open/use well there, unless the user says otherwise.

## Example

```bash
TMP_DIR="$(mktemp -d /tmp/attachment-outbox-XXXXXX)"
printf 'hello\n' > "$TMP_DIR/hello.txt"
cp "$TMP_DIR/hello.txt" "$ATTACHMENT_DIR/hello.txt"
```

Then tell the user:

- `Created attachment: $ATTACHMENT_DIR/hello.txt`
