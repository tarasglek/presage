import { Type } from "@sinclair/typebox";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

function modelLabel(model: any): string {
  if (!model) return "none";
  return `${model.provider ?? "unknown"}/${model.id ?? "unknown"}`;
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "agent_llm_get",
    description: "Get the currently active agent model",
    parameters: Type.Object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const current = (ctx as any).model ?? null;
      return {
        content: [{ type: "text", text: `Current model: ${modelLabel(current)}` }],
        details: { current },
      };
    },
  });

  pi.registerTool({
    name: "agent_llm_set",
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
          content: [{ type: "text", text: `Model not found: ${params.provider}/${params.modelId}` }],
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
}
