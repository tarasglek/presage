# Interactive Mode Plan

1. Start JSON interactive loop that loads stored Signal session and prekey state before handling commands.
2. Support only two commands: 'send' and 'wait_for_one_message', each described by structured JSON for the target recipient.
3. 'send' validates the outbound session, persists updated state atomically, and dispatches via single-writer ordering per recipient; pause and report if outbound invalid but inbound still decrypts.
4. 'wait_for_one_message' blocks until incoming data arrives, decrypts it, reconciles session diffs, and reports diagnostics, refraining from allowing further sends until inbound state is honored.
5. After each command, return concise JSON feedback flagging outbound/inbound validity so callers can trigger healing or resume operations as appropriate.
