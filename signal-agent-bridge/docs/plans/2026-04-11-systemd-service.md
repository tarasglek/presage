# Plan: Systemd Service Integration (Minimal)

Integrate systemd user-level service management into the bridge for robust background operation using a static template and a single installation task.

## Proposed Changes

### 1. Create `systemd/signal-agent-bridge.service`
A static unit file template using `{{WORKING_DIR}}` as a placeholder for the absolute project path. Logging is handled natively by systemd (journald).

```ini
[Unit]
Description=Signal Agent Bridge
After=network.target

[Service]
Type=simple
WorkingDirectory={{WORKING_DIR}}
ExecStart=/usr/bin/env deno run -A main.ts --uuid 0646f766-ba7e-4241-a566-7a97fe67571e --presage {{WORKING_DIR}}/../target/release/presage-cli
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
```

### 2. Update `deno.json`
Add a single `install-service` task that handles directory creation, placeholder replacement via `sed`, and service activation with restart for updates.

```json
{
  "tasks": {
    "install-service": "mkdir -p ~/.config/systemd/user && sed \"s|{{WORKING_DIR}}|$PWD|g\" systemd/signal-agent-bridge.service > ~/.config/systemd/user/signal-agent-bridge.service && systemctl --user daemon-reload && systemctl --user enable signal-agent-bridge.service && systemctl --user restart signal-agent-bridge.service"
  }
}
```

### 3. Update `README.md`
Mention the `install-service` task as the recommended way to run the bridge in the background and use `journalctl` for logs.

```markdown
## Running the Bridge

The bridge is designed to run as a systemd user service.

1.  **Build the CLI**: `deno task build-cli`
2.  **Install/Update and Start**: `deno task install-service`
3.  **View Logs**: `journalctl --user -u signal-agent-bridge.service -f`
```

## Status
- [ ] Create `systemd/signal-agent-bridge.service`
- [ ] Update `deno.json` with `install-service` task
- [ ] Update `README.md`
- [ ] Verify installation with `deno task install-service`
