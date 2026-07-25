import { assertFalse } from "@std/assert";

Deno.test("chat control extension does not expose unsupported session switching tool", async () => {
  const source = await Deno.readTextFile(".pi/extensions/chat-control-ext.ts");
  assertFalse(source.includes("agent_session_set"));
  assertFalse(source.includes("switchSessionExplicit"));
});
