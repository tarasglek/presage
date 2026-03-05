import { assertEquals } from "@std/assert";
import {
  bridgeErrorSignalMessage,
  chooseMessageAction,
  classifyIncomingText,
  messageTextForAgent,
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

Deno.test("messageTextForAgent handles text and attachment-only audio", () => {
  assertEquals(
    messageTextForAgent({
      from: "ACI:abc",
      kind: "text",
      text: "hello",
      attachment_count: 0,
      has_audio_attachment: false,
    }),
    "hello",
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
    "[voice note received: /tmp/presage-audio.ogg]",
  );

  assertEquals(
    messageTextForAgent({
      from: "ACI:abc",
      kind: "attachment_only",
      attachment_count: 2,
      has_audio_attachment: false,
    }),
    "[attachment message received: 2 attachment(s)]",
  );
});

Deno.test("bridgeErrorSignalMessage does not forward sync errors to Signal", () => {
  const msg = bridgeErrorSignalMessage(
    new Error("failed to initialize messages stream"),
  );
  assertEquals(msg, null);
});
