# Pi RPC Fatal Exit Design

## Problem

The Signal bridge can remain active after its Pi RPC subprocess exits. Presage later accepts Signal messages, but commands fail with `RPC stdin not available`. Because the main Deno process remains alive, systemd considers the service healthy and does not apply its existing restart policy.

## Design

Treat an unexpected Pi RPC subprocess exit as fatal to the bridge process. The bridge will log the Pi exit and terminate non-zero. The existing user unit has `Restart=always` and `RestartSec=10`, so systemd will recreate the complete bridge, including Presage and Pi, from clean state.

Intentional Pi shutdowns used by RPC restart flows must not terminate the bridge. `RpcClient` will distinguish the currently active child generation from children stopped or replaced intentionally. Only an exit from the active, non-stopped child invokes the fatal-exit behavior.

## Error handling

- Reject all pending RPC requests whenever their child exits.
- Clear child and stdin state only if the exiting child is still current.
- Log unexpected exit status as `pi_rpc_process_exit`.
- Exit the bridge non-zero after cleanup so systemd restarts it.
- Ignore stale exit callbacks from intentionally stopped or replaced children.

## Testing

Use injected child spawning and fatal-exit callbacks to test process lifecycle without terminating the test runner. Add regression coverage proving:

1. An unexpected Pi child exit invokes fatal handling.
2. An intentional stop followed by child exit does not invoke fatal handling.
3. Existing RPC lifecycle tests continue to pass.

## Operations

After tests pass, restart `signal-agent-bridge.service` and verify that both Deno and Pi/Presage child processes are present and no fresh startup errors appear in the user journal.
