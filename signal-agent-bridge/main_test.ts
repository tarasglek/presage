import { assertEquals } from "@std/assert";
import {
  bridgeErrorSignalMessage,
  chooseMessageAction,
  classifyIncomingText,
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

Deno.test("bridgeErrorSignalMessage does not forward sync errors to Signal", () => {
  const msg = bridgeErrorSignalMessage(
    new Error("failed to initialize messages stream"),
  );
  assertEquals(msg, null);
});
