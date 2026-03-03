import { assertEquals } from "@std/assert";
import {
  bridgeErrorSignalMessage,
  chooseMessageAction,
  classifyIncomingText,
  incomingFromTarget,
} from "./main.ts";

Deno.test("classifyIncomingText filters typing/receipt/system/noise", () => {
  assertEquals(classifyIncomingText("is typing..."), "ignore");
  assertEquals(classifyIncomingText("got Delivery receipt for messages sent at [1]"), "ignore");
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

Deno.test("bridgeErrorSignalMessage does not forward sync errors to Signal", () => {
  const msg = bridgeErrorSignalMessage(new Error("failed to initialize messages stream"));
  assertEquals(msg, null);
});

Deno.test("incomingFromTarget accepts only valid message event from target uuid", () => {
  const ok = incomingFromTarget(
    JSON.stringify({
      schema: "presage-cli.v1",
      type: "event",
      event: "message",
      kind: "data_message",
      direction: "received",
      timestamp: 123,
      text: "hello",
      thread: { kind: "contact", uuid: "u1" },
    }),
    "u1",
  );
  assertEquals(ok, { timestamp: 123, text: "hello" });

  const wrongUuid = incomingFromTarget(
    JSON.stringify({
      schema: "presage-cli.v1",
      type: "event",
      event: "message",
      kind: "data_message",
      direction: "received",
      timestamp: 124,
      text: "hello",
      thread: { kind: "contact", uuid: "u2" },
    }),
    "u1",
  );
  assertEquals(wrongUuid, null);

  const receipt = incomingFromTarget(
    JSON.stringify({
      schema: "presage-cli.v1",
      type: "event",
      event: "message",
      kind: "receipt",
      direction: "received",
      timestamp: 125,
      text: "got Read receipt for messages sent at [1]",
      thread: { kind: "contact", uuid: "u1" },
    }),
    "u1",
  );
  assertEquals(receipt, null);
});
