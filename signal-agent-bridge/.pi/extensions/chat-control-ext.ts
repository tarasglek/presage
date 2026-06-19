import { Type } from "typebox";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export const MAX_BASH_TIMEOUT_SECONDS = 30;
export const TIMEOUT_NOTE =
  "\n\nNote: this command hit its timeout. If it is intended to keep running or wait for input/connections, use the tmux skill instead of bash.";

/**
 * Validates bash tool calls and appends a tmux suggestion if they time out.
 * Does not override the built-in bash tool, but uses extension hooks to enforce policy.
 */
export function validateBashCall(input: any): string | null {
  const { timeout } = input;
  if (timeout === undefined || timeout === null) {
    return "bash requires an explicit timeout parameter";
  }
  if (
    typeof timeout !== "number" || !Number.isFinite(timeout) || timeout <= 0
  ) {
    return "bash timeout must be > 0";
  }
  if (timeout > MAX_BASH_TIMEOUT_SECONDS) {
    return `bash timeout exceeds maximum allowed of ${MAX_BASH_TIMEOUT_SECONDS} seconds`;
  }
  return null;
}

export function isBashTimeout(
  input: any,
  elapsedMs: number,
  isError: boolean,
): boolean {
  if (!isError) return false;
  const timeout = input?.timeout;
  if (typeof timeout !== "number") return false;

  // We allow a small slack (250ms) for timing jitter
  return elapsedMs >= timeout * 1000 - 250;
}

function modelLabel(model: any): string {
  if (!model) return "none";
  return `${model.provider ?? "unknown"}/${model.id ?? "unknown"}`;
}

export async function switchSessionExplicit(ctx: any, sessionPath: string) {
  const before = ctx.sessionManager?.getSessionFile?.();

  if (typeof ctx.switchSession !== "function") {
    return {
      content: [{
        type: "text" as const,
        text: "Session switching is unavailable in this context",
      }],
      details: {
        success: false,
        reason: "switch_session_unavailable",
        before,
        requested: sessionPath,
      },
    };
  }

  const result = await ctx.switchSession(sessionPath);
  const cancelled = result?.cancelled === true;

  return {
    content: [{
      type: "text" as const,
      text: cancelled
        ? `Session switch cancelled: ${sessionPath}`
        : `Session switched: ${before ?? "none"} -> ${sessionPath}`,
    }],
    details: {
      success: !cancelled,
      cancelled,
      before,
      requested: sessionPath,
    },
  };
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "agent_llm_get",
    label: "Get agent LLM",
    description: "Get the currently active agent model",
    parameters: Type.Object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const current = (ctx as any).model ?? null;
      return {
        content: [{
          type: "text",
          text: `Current model: ${modelLabel(current)}`,
        }],
        details: { current },
      };
    },
  });

  pi.registerTool({
    name: "agent_llm_set",
    label: "Set agent LLM",
    description: "Set the active agent model by provider and modelId",
    parameters: Type.Object({
      provider: Type.String(),
      modelId: Type.String(),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const before = (ctx as any).model ?? null;
      const target = ctx.modelRegistry.find(params.provider, params.modelId);

      if (!target) {
        return {
          content: [{
            type: "text",
            text: `Model not found: ${params.provider}/${params.modelId}`,
          }],
          details: {
            success: false,
            reason: "model_not_found",
            before,
            requested: params,
          },
        };
      }

      const success = await pi.setModel(target);
      const after = (ctx as any).model ?? target;
      return {
        content: [{
          type: "text",
          text: success
            ? `Model switched: ${modelLabel(before)} -> ${modelLabel(after)}`
            : `Failed to switch model: ${params.provider}/${params.modelId}`,
        }],
        details: {
          success,
          before,
          after,
          requested: params,
        },
      };
    },
  });

  pi.registerTool({
    name: "agent_session_set",
    label: "Set agent session",
    description: "Switch to an explicit session file path",
    parameters: Type.Object({
      sessionPath: Type.String(),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return await switchSessionExplicit(ctx, params.sessionPath);
    },
  });

  const bashStartTimes = new Map<string, number>();

  pi.on("tool_call", (event) => {
    if (event.toolName === "bash") {
      const error = validateBashCall(event.input);
      if (error) {
        return {
          block: true,
          reason: error,
        };
      }
      bashStartTimes.set(event.toolCallId, Date.now());
    }
  });

  pi.on("tool_result", (event) => {
    if (event.toolName === "bash") {
      const startedAt = bashStartTimes.get(event.toolCallId);
      bashStartTimes.delete(event.toolCallId);

      if (startedAt) {
        const elapsedMs = Date.now() - startedAt;
        if (isBashTimeout(event.input, elapsedMs, event.isError)) {
          return {
            content: event.content.map((content) => {
              if (content.type === "text") {
                return { ...content, text: content.text + TIMEOUT_NOTE };
              }
              return content;
            }),
          };
        }
      }
    }
  });
}
