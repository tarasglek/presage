# Design: Remove automatic history reset after local commands

The current bridge implementation automatically resets the agent session history after several local commands (like `/ls`, `/cd`, and `/pwd` which currently isn't resetting but probably should or shouldn't depending on intent). The user specifically wants to stop this behavior so that they can use these commands to explore the environment without losing the conversation context.

## Proposed Changes

### 1. Identify commands that reset history
In `main.ts`, the `handleCommand` function contains the logic for these commands:
- `/cd <path>`: Currently resets history and changes directory.
- `/ls`: Currently resets history after showing results.

### 2. Remove `runtime.resetSession()` calls
- In the `/cd` handler, remove `await runtime.resetSession();`.
- In the `/ls` handler, remove `await runtime.resetSession();` and the subsequent "History reset after /ls." message.

### 3. Considerations
- **Context Awareness**: By NOT resetting history, the agent will now "know" that the user just ran `/ls` or `/cd` if the bridge were to pass that information back to the session. However, currently, these commands are handled *locally* by the bridge and their output is sent directly to Signal, bypassing the agent's RPC `prompt` or `steer` mechanisms. 
- **Session Consistency**: If the user `/cd`s, the agent's next RPC call will use the new CWD because `runtime.restartRpc()` is called (via `runtime.setCwd()`), but the session history (managed by `pi-coding-agent` via the `--session-dir` and `--continue` flags) will persist. This is generally what users expect: "change directory but keep talking to me about what we were doing."

## Approach
I will modify `handleCommand` in `main.ts` to remove the explicit session resets.

## Verification Plan
1. Send `/ls` to the bridge.
2. Verify history is NOT reset (no "History reset" message, and subsequent prompts still have context).
3. Send `/cd <dir>` to the bridge.
4. Verify directory changes but history persists.
