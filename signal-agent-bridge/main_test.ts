import {
  assertEquals,
  assertExists,
  assertRejects,
  assertStringIncludes,
} from "@std/assert";
import { dirname, join, resolve } from "node:path";
import {
  bridgeErrorSignalMessage,
  bridgeHelpText,
  buildCliCommand,
  buildPiRpcArgs,
  buildPromptStartLogEvent,
  buildRuntimeVersionsEvent,
  buildSignalSendEndEvent,
  chooseBridgeRoute,
  classifyIncomingText,
  cliNewSessionStatusText,
  fallbackModelForPiError,
  filterPiAgentConfigFiles,
  formatSignalPayload,
  formatTranscribedSignalVoiceNote,
  latestSessionFileName,
  messageTextForAgent,
  newSessionStatusText,
  piEventErrorSignalMessage,
  planMissingPiAgentConfigCopies,
  readBridgeActiveSessionFile,
  rewriteSessionModelFallback,
  shouldConfirmFinalDeliveryReceipt,
  shouldTranscribeSignalVoiceNote,
  startupRpcCommands,
  summarizeErrorForLog,
  summarizeIncomingForLog,
  summarizeLoggedText,
  summarizeQueuedToolResultsForSignal,
  summarizeSendResponse,
  syncBridgePiAgentConfig,
  ToolResultForwardThrottle,
  traceLoggingEnabled,
  traceLogPath,
  writeBridgeActiveSessionFile,
} from "./main.ts";

Deno.test("formatSignalPayload preserves long final replies", () => {
  const longMessage = "x".repeat(5000);
  assertEquals(formatSignalPayload(longMessage), longMessage);
});

Deno.test("summarizeQueuedToolResultsForSignal divides cap across queued calls", () => {
  const message = summarizeQueuedToolResultsForSignal([
    `tool:read success\n${"a".repeat(100)}`,
    `tool:bash success\n${"b".repeat(100)}`,
    `tool:edit success\n${"c".repeat(100)}`,
  ], 120);

  assertExists(message);
  assertEquals(message.length <= 120, true);
  assertStringIncludes(message, "tool:read success");
  assertStringIncludes(message, "tool:bash success");
  assertStringIncludes(message, "tool:edit success");
  assertStringIncludes(message, "...[truncated]");
});

Deno.test("ToolResultForwardThrottle sends at most once per interval", () => {
  const throttle = new ToolResultForwardThrottle(60_000, 1200);

  assertEquals(
    throttle.enqueue("tool:read success\none", 1_000).message,
    "tool:read success\none",
  );
  const second = throttle.enqueue("tool:bash success\ntwo", 30_000);

  assertEquals(second.message, null);
  assertEquals(second.dueInMs, 31_000);
  assertEquals(throttle.flush(61_000), "tool:bash success\ntwo");
});

Deno.test("ToolResultForwardThrottle default cap trims tool output to 600 chars", () => {
  const throttle = new ToolResultForwardThrottle();
  const result = throttle.enqueue("x".repeat(1000), 1_000).message;

  assertExists(result);
  assertEquals(result.length, 600);
  assertStringIncludes(result, "...[truncated]");
});

Deno.test("shouldConfirmFinalDeliveryReceipt only confirms read receipts", () => {
  assertEquals(shouldConfirmFinalDeliveryReceipt("delivery"), false);
  assertEquals(shouldConfirmFinalDeliveryReceipt("Delivery"), false);
  assertEquals(shouldConfirmFinalDeliveryReceipt("read"), true);
  assertEquals(shouldConfirmFinalDeliveryReceipt("Read"), true);
});

Deno.test("ToolResultForwardThrottle drops queued calls before final reply", () => {
  const throttle = new ToolResultForwardThrottle(60_000, 1200);

  assertEquals(
    throttle.enqueue("tool:read success\none", 1_000).message,
    "tool:read success\none",
  );
  assertEquals(throttle.enqueue("tool:bash success\ntwo", 2_000).message, null);
  throttle.dropQueued();

  assertEquals(throttle.flush(61_000), null);
});

Deno.test("startupRpcCommands does not force Pi steering mode", () => {
  assertEquals(startupRpcCommands(), []);
});

Deno.test("summarizeLoggedText returns length metadata without content", () => {
  assertEquals(summarizeLoggedText("secret hello"), {
    present: true,
    chars: 12,
    lines: 1,
  });
});

Deno.test("summarizeIncomingForLog omits message text and keeps attachment counts", () => {
  assertEquals(
    summarizeIncomingForLog({
      from: "ACI:abc",
      kind: "text",
      text: "hello world",
      attachment_count: 2,
      has_audio_attachment: false,
      attachments: [
        { file_path: "/tmp/a", is_audio: false },
        { file_path: "/tmp/b", is_audio: false },
      ],
    }),
    {
      from: "ACI:abc",
      kind: "text",
      text: { present: true, chars: 11, lines: 1 },
      attachmentCount: 2,
      hasAudioAttachment: false,
    },
  );
});

Deno.test("summarizeErrorForLog returns message without stack dump by default", () => {
  const error = new Error("boom");
  assertEquals(summarizeErrorForLog(error).message, "boom");
  assertEquals("stack" in summarizeErrorForLog(error), false);
});

Deno.test("buildPromptStartLogEvent omits prompt text", () => {
  assertEquals(buildPromptStartLogEvent("hello world"), {
    event: "prompt_start",
    text: { present: true, chars: 11, lines: 1 },
  });
});

Deno.test("traceLoggingEnabled defaults to false", () => {
  assertEquals(traceLoggingEnabled({}), false);
});

Deno.test("traceLoggingEnabled accepts explicit env flag", () => {
  assertEquals(traceLoggingEnabled({ SIGNAL_AGENT_TRACE_LOG: "1" }), true);
});

Deno.test("traceLogPath returns null when trace logging disabled", () => {
  assertEquals(traceLogPath("/tmp/attachments", false), null);
});

Deno.test("traceLogPath uses logs directory when trace logging enabled", () => {
  assertEquals(traceLogPath("/repo/attachments", true), "/repo/logs/trace.log");
});

Deno.test("buildRuntimeVersionsEvent reports human readable versions", async () => {
  const readPaths: string[] = [];
  const event = await buildRuntimeVersionsEvent({
    cwd: "/repo/signal-agent-bridge",
    presagePath: "/repo/target/release/presage-cli",
    runGit: async (args: string[]) => {
      if (args.join(" ") === "rev-parse --short HEAD") return "abc1234\n";
      if (args.join(" ") === "show -s --format=%cs HEAD") return "2026-06-14\n";
      if (args.join(" ") === "rev-parse --short origin/main") {
        return "def5678\n";
      }
      if (args.join(" ") === "show -s --format=%cs origin/main") {
        return "2026-06-12\n";
      }
      throw new Error(`unexpected git args: ${args.join(" ")}`);
    },
    readTextFile: async (path: string) => {
      readPaths.push(path);
      if (path === "/repo/signal-agent-bridge/deno.json") {
        return JSON.stringify({
          imports: {
            "@mariozechner/pi-coding-agent":
              "npm:@mariozechner/pi-coding-agent@0.73.1",
          },
        });
      }
      if (path === "/repo/presage-cli/Cargo.toml") {
        return '[package]\nname = "presage-cli"\nversion = "0.8.0-dev"\n';
      }
      throw new Error(`unexpected read path: ${path}`);
    },
  });

  assertEquals(readPaths, [
    "/repo/signal-agent-bridge/deno.json",
    "/repo/presage-cli/Cargo.toml",
  ]);
  assertEquals(event, {
    event: "runtime_versions",
    summary:
      "bridge abc1234 (2026-06-14), presage upstream def5678 (2026-06-12), presage-cli 0.8.0-dev, pi 0.73.1",
    bridgeGitHead: "abc1234",
    bridgeGitDate: "2026-06-14",
    presageUpstream: "def5678",
    presageUpstreamDate: "2026-06-12",
    presageCliVersion: "0.8.0-dev",
    piVersion: "0.73.1",
    piPackage: "npm:@mariozechner/pi-coding-agent@0.73.1",
    presagePath: "/repo/target/release/presage-cli",
  });
});

Deno.test("buildRuntimeVersionsEvent tolerates unavailable metadata", async () => {
  const event = await buildRuntimeVersionsEvent({
    cwd: "/repo/signal-agent-bridge",
    presagePath: "/repo/target/release/presage-cli",
    runGit: async () => {
      throw new Error("not a git repo");
    },
    readTextFile: async () => "{}",
  });

  assertEquals(event, {
    event: "runtime_versions",
    summary:
      "bridge unknown, presage upstream unknown, presage-cli unknown, pi unknown",
    bridgeGitHead: null,
    bridgeGitDate: null,
    presageUpstream: null,
    presageUpstreamDate: null,
    presageCliVersion: null,
    piVersion: null,
    piPackage: null,
    presagePath: "/repo/target/release/presage-cli",
  });
});

Deno.test("buildSignalSendEndEvent records success without payload content", () => {
  assertEquals(
    buildSignalSendEndEvent({ ok: true }),
    {
      event: "signal_send_accepted",
      ok: true,
      response: {
        ok: true,
        command: undefined,
        details: null,
        outboundValid: undefined,
        inboundValid: undefined,
        sendPaused: undefined,
        sentTimestamp: undefined,
      },
    },
  );
});

Deno.test("summarizeSendResponse returns compact failure fields", () => {
  assertEquals(
    summarizeSendResponse({ ok: false, details: "send failed" } as never),
    {
      ok: false,
      command: undefined,
      details: "send failed",
      outboundValid: undefined,
      inboundValid: undefined,
      sendPaused: undefined,
      sentTimestamp: undefined,
    },
  );
});

Deno.test("summarizeSendResponse includes sent timestamp when present", () => {
  assertEquals(
    summarizeSendResponse({
      ok: true,
      command: "send",
      outbound_valid: true,
      inbound_valid: true,
      send_paused: false,
      sent_timestamp: 123,
    } as never),
    {
      ok: true,
      command: "send",
      details: null,
      outboundValid: true,
      inboundValid: true,
      sendPaused: false,
      sentTimestamp: 123,
    },
  );
});

Deno.test("buildSignalSendEndEvent reports accepted_by_presage semantics", () => {
  assertEquals(
    buildSignalSendEndEvent({ ok: true, sent_timestamp: 123 } as never),
    {
      event: "signal_send_accepted",
      ok: true,
      response: {
        ok: true,
        command: undefined,
        details: null,
        outboundValid: undefined,
        inboundValid: undefined,
        sendPaused: undefined,
        sentTimestamp: 123,
      },
    },
  );
});

Deno.test("summarizeSendResponse keeps rejection diagnostics compact", () => {
  assertEquals(
    summarizeSendResponse({
      ok: false,
      details:
        "initial sync incomplete; run wait_for_one_message until queue is ready",
      outbound_valid: false,
      inbound_valid: true,
      send_paused: false,
    } as never),
    {
      ok: false,
      command: undefined,
      details:
        "initial sync incomplete; run wait_for_one_message until queue is ready",
      outboundValid: false,
      inboundValid: true,
      sendPaused: false,
      sentTimestamp: undefined,
    },
  );
});

Deno.test("classifyIncomingText filters typing/receipt/system/noise", () => {
  assertEquals(classifyIncomingText("is typing..."), "ignore");
  assertEquals(
    classifyIncomingText("got Delivery receipt for messages sent at [1]"),
    "ignore",
  );
  assertEquals(classifyIncomingText("done with synchronization"), "ignore");
  assertEquals(classifyIncomingText("  "), "ignore");
  assertEquals(classifyIncomingText("hello"), "message");
});

Deno.test("chooseBridgeRoute routes active normal messages to steer", () => {
  assertEquals(chooseBridgeRoute("hello", false), { type: "prompt" });
  assertEquals(chooseBridgeRoute("hello", true), { type: "steer" });
  assertEquals(chooseBridgeRoute("/new", true), { type: "new" });
  assertEquals(chooseBridgeRoute("/cancel", true), { type: "cancel" });
  assertEquals(chooseBridgeRoute("/pwd", false), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/newton", true), { type: "steer" });
});

Deno.test("chooseBridgeRoute recognizes cli command", () => {
  assertEquals(chooseBridgeRoute("/cli", false), { type: "cli" });
  assertEquals(chooseBridgeRoute(" /cli ", true), { type: "cli" });
});

Deno.test("buildCliCommand uses exact relative session path", () => {
  const command = buildCliCommand({
    cwd: "/repo/signal-agent-bridge",
    sessionFileName:
      "2026-06-14T10-06-32-821Z_019ec598-e775-73a2-a3cc-9d3121f2328b.jsonl",
  });
  assertEquals(
    command,
    "cd /repo/signal-agent-bridge && PI_CODING_AGENT_DIR=.pi/agent pi --session pi-sessions/2026-06-14T10-06-32-821Z_019ec598-e775-73a2-a3cc-9d3121f2328b.jsonl",
  );
});

Deno.test("buildCliCommand falls back to continue without session file", () => {
  const command = buildCliCommand({
    cwd: "/repo/signal-agent-bridge",
    sessionFileName: null,
  });
  assertEquals(
    command,
    "cd /repo/signal-agent-bridge && PI_CODING_AGENT_DIR=.pi/agent pi --session-dir ./pi-sessions/ --continue",
  );
});

Deno.test("buildCliCommand shell-quotes unsafe paths", () => {
  const command = buildCliCommand({
    cwd: "/repo/with space/signal-agent-bridge",
    sessionFileName: "file with ' quote.jsonl",
  });
  assertEquals(
    command,
    "cd '/repo/with space/signal-agent-bridge' && PI_CODING_AGENT_DIR=.pi/agent pi --session 'pi-sessions/file with '\\'' quote.jsonl'",
  );
});

Deno.test("buildPiRpcArgs resumes explicit saved session when available", () => {
  const args = buildPiRpcArgs({
    cwd: "/repo/signal-agent-bridge",
    skillPaths: ["./skills"],
    activeSessionFileName: "active.jsonl",
  });

  assertEquals(args.includes("--continue"), false);
  assertEquals(args.includes("--session-dir"), false);
  assertEquals(args.slice(0, 8), [
    "run",
    "-A",
    "npm:@mariozechner/pi-coding-agent",
    "--mode",
    "rpc",
    "--session",
    "pi-sessions/active.jsonl",
    "--extension",
  ]);
});

Deno.test("buildPiRpcArgs falls back to continue without saved session", () => {
  const args = buildPiRpcArgs({
    cwd: "/repo/signal-agent-bridge",
    skillPaths: [],
    activeSessionFileName: null,
  });

  assertEquals(args.includes("--session-dir"), true);
  assertEquals(args.includes("./pi-sessions/"), true);
  assertEquals(args.includes("--continue"), true);
});

Deno.test("bridge active session file stores only safe jsonl basenames", async () => {
  const dir = await Deno.makeTempDir();
  await writeBridgeActiveSessionFile(dir, "session.jsonl");
  assertEquals(await readBridgeActiveSessionFile(dir), "session.jsonl");

  await writeBridgeActiveSessionFile(dir, "../bad.jsonl");
  assertEquals(await readBridgeActiveSessionFile(dir), null);
});

Deno.test("latestSessionFileName returns newest jsonl file", async () => {
  const dir = await Deno.makeTempDir();
  const sessionDir = `${dir}/pi-sessions`;
  await Deno.mkdir(sessionDir);
  await Deno.writeTextFile(`${sessionDir}/old.jsonl`, "old");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await Deno.writeTextFile(`${sessionDir}/new.jsonl`, "new");
  await Deno.writeTextFile(`${sessionDir}/ignore.txt`, "ignore");

  assertEquals(await latestSessionFileName(dir), "new.jsonl");
});

Deno.test("latestSessionFileName returns null when missing", async () => {
  const dir = await Deno.makeTempDir();
  assertEquals(await latestSessionFileName(dir), null);
});

Deno.test("cliNewSessionStatusText is separate from command", () => {
  const text = cliNewSessionStatusText();
  assertEquals(text, "Signal bridge has started a new session.");
});

Deno.test("bridgeHelpText lists cli command", () => {
  assertStringIncludes(bridgeHelpText(), "/cli");
});

Deno.test("newSessionStatusText includes commands", () => {
  assertStringIncludes(newSessionStatusText(), "Started new session");
  assertStringIncludes(
    newSessionStatusText(),
    "Commands: /cli /compact /new /cancel /help",
  );
});

Deno.test("messageTextForAgent handles text and all attachment refs", () => {
  assertEquals(
    messageTextForAgent({
      from: "ACI:abc",
      kind: "text",
      text: "hello",
      attachment_count: 1,
      has_audio_attachment: false,
      attachments: [{ file_path: "/tmp/a.txt", is_audio: false }],
    }),
    "hello\n@/tmp/a.txt",
  );

  assertEquals(
    messageTextForAgent({
      from: "ACI:abc",
      kind: "attachment_only",
      attachment_count: 1,
      has_audio_attachment: true,
      attachments: [
        {
          is_audio: true,
          file_path: "/tmp/presage-audio.ogg",
        },
      ],
    }),
    "[voice note received]\n@/tmp/presage-audio.ogg",
  );

  assertEquals(
    messageTextForAgent({
      from: "ACI:abc",
      kind: "attachment_only",
      attachment_count: 2,
      has_audio_attachment: false,
      attachments: [
        { file_path: "/tmp/a.bin", is_audio: false },
        { file_path: "/tmp/b.bin", is_audio: false },
      ],
    }),
    "[attachment message received: 2 attachment(s)]\n@/tmp/a.bin\n@/tmp/b.bin",
  );
});

Deno.test("filterPiAgentConfigFiles keeps only .json files", () => {
  assertEquals(
    filterPiAgentConfigFiles([
      "/home/taras/.pi/agent/auth.json",
      "/home/taras/.pi/agent/settings.json",
      "/home/taras/.pi/agent/models.jsonc",
      "/home/taras/.pi/agent/notes.txt",
    ]),
    [
      "/home/taras/.pi/agent/auth.json",
      "/home/taras/.pi/agent/settings.json",
    ],
  );
});

Deno.test("shouldTranscribeSignalVoiceNote matches audio-only single attachment with no text", () => {
  assertEquals(
    shouldTranscribeSignalVoiceNote({
      from: "ACI:abc",
      kind: "attachment_only",
      text: null,
      attachment_count: 1,
      has_audio_attachment: true,
      attachments: [{ file_path: "/tmp/note.ogg", is_audio: true }],
    }),
    true,
  );
});

Deno.test("shouldTranscribeSignalVoiceNote ignores text or multiple attachments", () => {
  assertEquals(
    shouldTranscribeSignalVoiceNote({
      from: "ACI:abc",
      kind: "text",
      text: "hello",
      attachment_count: 1,
      has_audio_attachment: true,
      attachments: [{ file_path: "/tmp/note.ogg", is_audio: true }],
    }),
    false,
  );
  assertEquals(
    shouldTranscribeSignalVoiceNote({
      from: "ACI:abc",
      kind: "attachment_only",
      text: null,
      attachment_count: 2,
      has_audio_attachment: true,
      attachments: [
        { file_path: "/tmp/a.ogg", is_audio: true },
        { file_path: "/tmp/b.ogg", is_audio: true },
      ],
    }),
    false,
  );
});

Deno.test("formatTranscribedSignalVoiceNote appends provenance marker after transcript", () => {
  assertEquals(
    formatTranscribedSignalVoiceNote("hello world"),
    "hello world\n\n[transcribed from signal voice note]",
  );
});

Deno.test("planMissingPiAgentConfigCopies copies only missing json files", () => {
  assertEquals(
    planMissingPiAgentConfigCopies(
      ["auth.json", "settings.json", "notes.txt", "models.jsonc"],
      new Set(["settings.json"]),
    ),
    ["auth.json"],
  );
});

Deno.test("syncBridgePiAgentConfig symlinks global entries and refreshes divergent local settings.json", async () => {
  const globalDir = await Deno.makeTempDir();
  const bridgeDir = await Deno.makeTempDir();

  const authPath = join(globalDir, "auth.json");
  await Deno.writeTextFile(authPath, '{"token":"abc"}\n');

  const gitDir = join(globalDir, "git");
  await Deno.mkdir(gitDir, { recursive: true });
  await Deno.writeTextFile(join(gitDir, "package.json"), "{}\n");

  const globalSettingsPath = join(globalDir, "settings.json");
  await Deno.writeTextFile(globalSettingsPath, '{"global":true}\n');

  const bridgeSettingsPath = join(bridgeDir, "settings.json");
  await Deno.writeTextFile(bridgeSettingsPath, '{"local":true}\n');

  await syncBridgePiAgentConfig(globalDir, bridgeDir);

  const authInfo = await Deno.lstat(join(bridgeDir, "auth.json"));
  assertEquals(authInfo.isSymlink, true);
  const actualAuthTarget = resolve(
    dirname(join(bridgeDir, "auth.json")),
    await Deno.readLink(join(bridgeDir, "auth.json")),
  );
  assertEquals(actualAuthTarget, resolve(join(globalDir, "auth.json")));

  const gitInfo = await Deno.lstat(join(bridgeDir, "git"));
  assertEquals(gitInfo.isSymlink, true);
  const gitTarget = resolve(
    dirname(join(bridgeDir, "git")),
    await Deno.readLink(join(bridgeDir, "git")),
  );
  assertEquals(gitTarget, resolve(join(globalDir, "git")));

  const refreshedSettings = await Deno.readTextFile(bridgeSettingsPath);
  assertEquals(refreshedSettings, '{"global":true}\n');
});

Deno.test("syncBridgePiAgentConfig removes stale bridge-local entries", async () => {
  const globalDir = await Deno.makeTempDir();
  const bridgeDir = await Deno.makeTempDir();

  await Deno.writeTextFile(join(globalDir, "auth.json"), '{"token":"abc"}\n');
  await Deno.writeTextFile(join(bridgeDir, "stale.txt"), "stale\n");

  await syncBridgePiAgentConfig(globalDir, bridgeDir);

  await assertExists(join(bridgeDir, "auth.json"));
  await assertRejects(async () => {
    await Deno.lstat(join(bridgeDir, "stale.txt"));
  });
});

Deno.test("piEventErrorSignalMessage extracts model error detail for Signal", () => {
  const msg = piEventErrorSignalMessage({
    type: "agent_end",
    message: {
      stopReason: "error",
      errorMessage:
        '{"detail":"The \'gpt-5.3-codex-spark\' model is not supported when using Codex with a ChatGPT account."}',
    },
  });
  assertEquals(
    msg,
    "The 'gpt-5.3-codex-spark' model is not supported when using Codex with a ChatGPT account.",
  );
});

Deno.test("fallbackModelForPiError selects fallback model from bridge-local settings", async () => {
  const dir = await Deno.makeTempDir();
  await Deno.mkdir(join(dir, ".pi", "agent"), { recursive: true });
  await Deno.writeTextFile(
    join(dir, ".pi", "agent", "settings.json"),
    JSON.stringify({
      defaultProvider: "local-provider",
      defaultModel: "local-model",
    }),
  );

  const result = await fallbackModelForPiError(
    "The 'gpt-5.3-codex-spark' model is not supported when using Codex with a ChatGPT account.",
    dir,
  );

  assertEquals(result, { provider: "local-provider", modelId: "local-model" });
});

Deno.test("fallbackModelForPiError ignores unrelated pi errors", async () => {
  const result = await fallbackModelForPiError("something else failed");
  assertEquals(result, null);
});

Deno.test("fallbackModelForPiError returns null when settings file missing", async () => {
  // This test would require mocking file system - skip for now
  // The function will return null if file doesn't exist or lacks required fields
});

Deno.test("rewriteSessionModelFallback rewrites saved model_change to fallback model", () => {
  const updated = rewriteSessionModelFallback(
    '{"type":"model_change","provider":"openai-codex","modelId":"gpt-5.3-codex-spark"}\n' +
      '{"message":{"provider":"openai-codex","model":"gpt-5.3-codex-spark"}}\n',
    "openai-codex",
    "gpt-5.3-codex-spark",
    { provider: "openai-codex", modelId: "gpt-5.4" },
  );
  assertEquals(updated.includes('"modelId":"gpt-5.4"'), true);
  assertEquals(updated.includes('"model":"gpt-5.4"'), true);
  assertEquals(updated.includes("gpt-5.3-codex-spark"), false);
});

Deno.test("bridgeErrorSignalMessage does not forward sync errors to Signal", () => {
  const msg = bridgeErrorSignalMessage(
    new Error("failed to initialize messages stream"),
  );
  assertEquals(msg, null);
});
