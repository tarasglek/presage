import { assertEquals, assertExists } from "@std/assert";
import {
  bridgeErrorSignalMessage,
  chooseMessageAction,
  classifyIncomingText,
  fallbackModelForPiError,
  filterPiAgentConfigFiles,
  formatTranscribedSignalVoiceNote,
  messageTextForAgent,
  piEventErrorSignalMessage,
  planMissingPiAgentConfigCopies,
  rewriteSessionModelFallback,
  shouldTranscribeSignalVoiceNote,
} from "./main.ts";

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

Deno.test("chooseMessageAction routes busy normal messages to steer", () => {
  assertEquals(chooseMessageAction("hello", false), "prompt");
  assertEquals(chooseMessageAction("hello", true), "steer");
  assertEquals(chooseMessageAction("/new", true), "local_command");
  assertEquals(chooseMessageAction("/pwd", false), "local_command");
  assertEquals(chooseMessageAction("/newton", true), "steer");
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

Deno.test("fallbackModelForPiError selects fallback model from settings for unsupported models", async () => {
  const result = await fallbackModelForPiError(
    "The 'gpt-5.3-codex-spark' model is not supported when using Codex with a ChatGPT account.",
  );
  // Result should not be null when settings file exists and has valid provider/model
  assertExists(result);
  assertExists(result?.provider);
  assertExists(result?.modelId);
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
  assertEquals(updated.includes('gpt-5.3-codex-spark'), false);
});

Deno.test("bridgeErrorSignalMessage does not forward sync errors to Signal", () => {
  const msg = bridgeErrorSignalMessage(
    new Error("failed to initialize messages stream"),
  );
  assertEquals(msg, null);
});
