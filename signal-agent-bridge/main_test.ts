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
  buildPiSpawnSpec,
  buildPromptStartLogEvent,
  buildRuntimeVersionsEvent,
  buildSignalSendEndEvent,
  buildSteeringPromptCommand,
  chooseBridgeRoute,
  classifyIncomingText,
  drainAttachmentOutbox,
  cliNewSessionStatusText,
  finalThrottleWaitMs,
  formatSignalPayload,
  formatTranscribedSignalVoiceNote,
  messageTextForAgent,
  newSessionStatusText,
  isPromptSettlementEvent,
  piEventErrorSignalMessage,
  PresageInteractiveClient,
  RpcClient,
  shouldConfirmFinalDeliveryReceipt,
  shouldTranscribeSignalVoiceNote,
  startupRpcCommands,
  summarizeErrorForLog,
  summarizeIncomingForLog,
  summarizeLoggedText,
  summarizeQueuedToolResultsForSignal,
  summarizeSendResponse,
  ToolResultForwardThrottle,
  traceLoggingEnabled,
  traceLogPath,
} from "./main.ts";

function createFakePresageChild() {
  let stdoutController!: ReadableStreamDefaultController<Uint8Array>;
  let resolveStatus!: (status: Deno.CommandStatus) => void;
  const writes: string[] = [];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const status = new Promise<Deno.CommandStatus>((resolve) => {
    resolveStatus = resolve;
  });
  const stdout = new ReadableStream<Uint8Array>({
    start(controller) {
      stdoutController = controller;
    },
  });
  const stdin = new WritableStream<Uint8Array>({
    write(chunk) {
      writes.push(decoder.decode(chunk));
    },
  });
  return {
    child: {
      stdin,
      stdout,
      status,
      kill: () =>
        resolveStatus({ success: false, code: 143, signal: "SIGTERM" }),
    } as unknown as Deno.ChildProcess,
    writes,
    respond(response: unknown) {
      stdoutController.enqueue(encoder.encode(`${JSON.stringify(response)}\n`));
    },
    exit(code = 1) {
      stdoutController.close();
      resolveStatus({ success: code === 0, code, signal: null });
    },
  };
}

Deno.test("PresageInteractiveClient rejects pending command and restarts after child exit", async () => {
  const children = [createFakePresageChild(), createFakePresageChild()];
  let spawnIndex = 0;
  const client = new PresageInteractiveClient("/fake/presage", {
    spawn: () => children[spawnIndex++]!.child,
  });

  await client.start();
  const pending = client.waitForOneMessage();
  children[0].exit(1);

  await assertRejects(
    () => pending,
    Error,
    "presage interactive exited with code 1",
  );

  const recovered = client.waitForOneMessage();
  children[1].respond({
    ok: true,
    command: "wait_for_one_message",
    details: "no_message",
  });

  assertEquals(await recovered, {
    ok: true,
    command: "wait_for_one_message",
    details: "no_message",
  });
  assertEquals(children[1].writes.length, 1);
});

Deno.test("PresageInteractiveClient restart centralizes child replacement", async () => {
  const children = [createFakePresageChild(), createFakePresageChild()];
  let spawnIndex = 0;
  const client = new PresageInteractiveClient("/fake/presage", {
    spawn: () => children[spawnIndex++]!.child,
  });

  await client.start();
  await client.restart();

  const response = client.waitForOneMessage();
  children[1].respond({
    ok: true,
    command: "wait_for_one_message",
    details: "no_message",
  });
  assertEquals((await response).ok, true);
  assertEquals(children[0].writes.length, 0);
  assertEquals(children[1].writes.length, 1);
});

Deno.test("RpcClient invokes fatal exit when its active child exits", async () => {
  const fake = createFakePresageChild();
  const fatalCodes: number[] = [];
  const client = new RpcClient("/tmp", () => {}, [], "/tmp", {
    spawn: () => fake.child,
    fatalExit: (code) => fatalCodes.push(code),
  });

  await client.start();
  fake.exit(1);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assertEquals(fatalCodes, [1]);
});

Deno.test("RpcClient does not invoke fatal exit after intentional stop", async () => {
  const fake = createFakePresageChild();
  const fatalCodes: number[] = [];
  const client = new RpcClient("/tmp", () => {}, [], "/tmp", {
    spawn: () => fake.child,
    fatalExit: (code) => fatalCodes.push(code),
  });

  await client.start();
  await client.stop();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assertEquals(fatalCodes, []);
});

Deno.test("drainAttachmentOutbox sends and deletes one file at a time", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(join(dir, "b.m4a"), "b");
    await Deno.writeTextFile(join(dir, "a.m4a"), "a");
    const sends: string[][] = [];
    const client = {
      send(_uuid: string, _message: string, files: string[]) {
        sends.push(files);
        return Promise.resolve({ ok: true });
      },
    };

    await drainAttachmentOutbox(client, "recipient", dir);

    assertEquals(sends, [[join(dir, "a.m4a")], [join(dir, "b.m4a")]]);
    assertEquals([...Deno.readDirSync(dir)], []);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("drainAttachmentOutbox stops and preserves files after failure", async () => {
  const dir = await Deno.makeTempDir();
  try {
    for (const name of ["a.m4a", "b.m4a", "c.m4a"]) {
      await Deno.writeTextFile(join(dir, name), name);
    }
    const sends: string[][] = [];
    const client = {
      send(_uuid: string, _message: string, files: string[]) {
        sends.push(files);
        return Promise.resolve({ ok: sends.length < 2 });
      },
    };

    await drainAttachmentOutbox(client, "recipient", dir);

    assertEquals(sends, [[join(dir, "a.m4a")], [join(dir, "b.m4a")]]);
    assertEquals(
      [...Deno.readDirSync(dir)].map((entry) => entry.name).sort(),
      ["b.m4a", "c.m4a"],
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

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

Deno.test("incoming user activity resets the final-send throttle", () => {
  assertEquals(finalThrottleWaitMs(null, 50_000), 0);
  assertEquals(finalThrottleWaitMs(20_000, 40_000), 10_000);
  assertEquals(finalThrottleWaitMs(40_000, 40_000), 30_000);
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

Deno.test("buildSteeringPromptCommand always allows busy prompt steering", () => {
  assertEquals(buildSteeringPromptCommand("hello"), {
    type: "prompt",
    message: "hello",
    streamingBehavior: "steer",
  });
});

Deno.test("prompt lifecycle settles only on agent_settled", () => {
  assertEquals(isPromptSettlementEvent({ type: "agent_end" }), false);
  assertEquals(isPromptSettlementEvent({ type: "agent_settled" }), true);
});

Deno.test("chooseBridgeRoute sends all normal input through Pi prompt", () => {
  assertEquals(chooseBridgeRoute("hello"), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/new"), { type: "new" });
  assertEquals(chooseBridgeRoute("/cancel"), { type: "cancel" });
  assertEquals(chooseBridgeRoute("/pwd"), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/newton"), { type: "prompt" });
});

Deno.test("chooseBridgeRoute recognizes cli command", () => {
  assertEquals(chooseBridgeRoute("/cli"), { type: "cli" });
  assertEquals(chooseBridgeRoute(" /cli "), { type: "cli" });
});

Deno.test("buildCliCommand uses exact global session path", () => {
  const command = buildCliCommand({
    cwd: "/repo/signal-agent-bridge",
    sessionPath: "/home/user/.pi/agent/sessions/project/session.jsonl",
  });
  assertEquals(
    command,
    "cd /repo/signal-agent-bridge && pi --session /home/user/.pi/agent/sessions/project/session.jsonl",
  );
});

Deno.test("buildCliCommand shell-quotes unsafe paths", () => {
  const command = buildCliCommand({
    cwd: "/repo/with space/signal-agent-bridge",
    sessionPath: "/home/user/session with ' quote.jsonl",
  });
  assertEquals(
    command,
    "cd '/repo/with space/signal-agent-bridge' && pi --session '/home/user/session with '\\'' quote.jsonl'",
  );
});

Deno.test("buildPiRpcArgs uses global sessions and only the bridge extension", () => {
  const args = buildPiRpcArgs({
    cwd: "/repo/signal-agent-bridge",
    skillPaths: ["./skills"],
  });

  assertEquals(args.slice(0, 3), ["--mode", "rpc", "--continue"]);
  assertEquals(args.includes("--session-dir"), false);
  assertEquals(args.includes("npm:@mariozechner/pi-coding-agent"), false);
  assertEquals(
    args.includes(
      "/repo/signal-agent-bridge/.pi/extensions/chat-control-ext.ts",
    ),
    true,
  );
  assertEquals(
    args.includes(
      "/repo/signal-agent-bridge/.pi/extensions/pi-shared-provider.ts",
    ),
    false,
  );
});

Deno.test("Pi spawn uses global executable without agent-dir override", () => {
  const spec = buildPiSpawnSpec({
    args: ["--mode", "rpc", "--continue"],
    cwd: "/repo/signal-agent-bridge",
    attachmentDir: "/tmp/outbox",
  });
  assertEquals(spec.command, "pi");
  assertEquals(spec.options.args, ["--mode", "rpc", "--continue"]);
  assertEquals(spec.options.env?.ATTACHMENT_DIR, "/tmp/outbox");
  assertEquals("PI_CODING_AGENT_DIR" in (spec.options.env ?? {}), false);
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

Deno.test("bridgeErrorSignalMessage does not forward sync errors to Signal", () => {
  const msg = bridgeErrorSignalMessage(
    new Error("failed to initialize messages stream"),
  );
  assertEquals(msg, null);
});
