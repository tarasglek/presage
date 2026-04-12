import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  isBashTimeout,
  MAX_BASH_TIMEOUT_SECONDS,
  validateBashCall,
} from "../.pi/extensions/chat-control-ext.ts";

Deno.test("validateBashCall - missing timeout", () => {
  const error = validateBashCall({ command: "ls" });
  assertEquals(error, "bash requires an explicit timeout parameter");
});

Deno.test("validateBashCall - non-positive timeout", () => {
  assertEquals(validateBashCall({ timeout: 0 }), "bash timeout must be > 0");
  assertEquals(validateBashCall({ timeout: -1 }), "bash timeout must be > 0");
});

Deno.test("validateBashCall - non-finite timeout", () => {
  assertEquals(validateBashCall({ timeout: Infinity }), "bash timeout must be > 0");
  assertEquals(validateBashCall({ timeout: NaN }), "bash timeout must be > 0");
  assertEquals(validateBashCall({ timeout: "30" }), "bash timeout must be > 0");
});

Deno.test("validateBashCall - exceeding maximum", () => {
  const error = validateBashCall({ timeout: MAX_BASH_TIMEOUT_SECONDS + 1 });
  assertEquals(
    error,
    `bash timeout exceeds maximum allowed of ${MAX_BASH_TIMEOUT_SECONDS} seconds`,
  );
});

Deno.test("validateBashCall - valid timeout", () => {
  assertEquals(validateBashCall({ timeout: 1 }), null);
  assertEquals(validateBashCall({ timeout: MAX_BASH_TIMEOUT_SECONDS }), null);
});

Deno.test("isBashTimeout - successful command", () => {
  // Even if elapsed time is high, success is not a timeout
  const timeout = 1;
  const elapsedMs = (timeout + 1) * 1000;
  const result = isBashTimeout({ timeout }, elapsedMs, false);
  assertEquals(result, false);
});

Deno.test("isBashTimeout - fast error", () => {
  const timeout = 30;
  const elapsedMs = 500;
  const result = isBashTimeout({ timeout }, elapsedMs, true);
  assertEquals(result, false);
});

Deno.test("isBashTimeout - actual timeout", () => {
  const timeout = 1;
  const elapsedMs = 1050; // just over 1s
  const result = isBashTimeout({ timeout }, elapsedMs, true);
  assertEquals(result, true);
});

Deno.test("isBashTimeout - jitter slack", () => {
  const timeout = 1;
  const elapsedMs = 900; // 100ms short of 1s, within 250ms slack
  const result = isBashTimeout({ timeout }, elapsedMs, true);
  assertEquals(result, true);

  const elapsedMsTooShort = 700; // 300ms short, outside slack
  const resultTooShort = isBashTimeout({ timeout }, elapsedMsTooShort, true);
  assertEquals(resultTooShort, false);
});
