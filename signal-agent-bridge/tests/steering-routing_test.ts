import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { chooseBridgeRoute } from "../main.ts";

Deno.test("normal messages always use the prompt path", () => {
  assertEquals(chooseBridgeRoute("hello"), { type: "prompt" });
  assertEquals(chooseBridgeRoute("stop and inspect logs"), { type: "prompt" });
});

Deno.test("only bridge control commands bypass the prompt path", () => {
  assertEquals(chooseBridgeRoute("/new"), { type: "new" });
  assertEquals(chooseBridgeRoute("/cancel"), { type: "cancel" });
  assertEquals(chooseBridgeRoute("/compact"), {
    type: "compact",
    customInstructions: undefined,
  });
  assertEquals(chooseBridgeRoute("/compact focus on bridge"), {
    type: "compact",
    customInstructions: "focus on bridge",
  });
  assertEquals(chooseBridgeRoute("/abort"), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/cd /tmp"), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/pwd"), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/ls"), { type: "prompt" });
});
