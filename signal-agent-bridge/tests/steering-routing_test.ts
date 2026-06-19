import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { chooseBridgeRoute } from "../main.ts";

Deno.test("idle messages start prompts", () => {
  assertEquals(chooseBridgeRoute("hello", false), { type: "prompt" });
});

Deno.test("active messages steer", () => {
  assertEquals(chooseBridgeRoute("stop and inspect logs", true), {
    type: "steer",
  });
});

Deno.test("only /new and /cancel are runtime commands", () => {
  assertEquals(chooseBridgeRoute("/new", true), { type: "new" });
  assertEquals(chooseBridgeRoute("/cancel", true), { type: "cancel" });
  assertEquals(chooseBridgeRoute("/compact", false), {
    type: "compact",
    customInstructions: undefined,
  });
  assertEquals(chooseBridgeRoute("/compact focus on bridge", false), {
    type: "compact",
    customInstructions: "focus on bridge",
  });
  assertEquals(chooseBridgeRoute("/abort", true), { type: "steer" });
  assertEquals(chooseBridgeRoute("/cd /tmp", false), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/pwd", false), { type: "prompt" });
  assertEquals(chooseBridgeRoute("/ls", false), { type: "prompt" });
});
