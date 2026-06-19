import { assertEquals } from "@std/assert";
import { switchSessionExplicit } from "../.pi/extensions/chat-control-ext.ts";

Deno.test("switchSessionExplicit switches by explicit path", async () => {
  const calls: string[] = [];
  const ctx = {
    sessionManager: { getSessionFile: () => "/tmp/before.jsonl" },
    switchSession: async (path: string) => {
      calls.push(path);
      return { cancelled: false };
    },
  };

  const result = await switchSessionExplicit(ctx, "/tmp/after.jsonl");

  assertEquals(calls, ["/tmp/after.jsonl"]);
  assertEquals(result.details.success, true);
  assertEquals(result.details.before, "/tmp/before.jsonl");
  assertEquals(result.details.requested, "/tmp/after.jsonl");
});

Deno.test("switchSessionExplicit fails clearly when switchSession is unavailable", async () => {
  const result = await switchSessionExplicit({
    sessionManager: { getSessionFile: () => undefined },
  }, "/tmp/after.jsonl");

  assertEquals(result.details.success, false);
  assertEquals(result.details.reason, "switch_session_unavailable");
});
