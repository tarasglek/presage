# Signal Steering During Compaction Design

Normal Signal messages use Pi's prompt command with `streamingBehavior: "steer"`, letting Pi start an idle run or steer an active run. Bridge completion follows `agent_settled`, not intermediate `agent_end`.

While Pi emits `compaction_start` through matching `compaction_end`, bridge buffers normal messages. On completion it combines buffered text in arrival order with `\n\n---\n\n` and submits one steering prompt. Compaction is never interrupted by normal input.

Control commands remain out-of-band. Tool progress follows Pi events. One final response is emitted after authoritative settlement. Minimal bridge state tracks compaction, buffered input, and whether accepted input still needs a final response.
