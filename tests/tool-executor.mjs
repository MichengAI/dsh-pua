let pipelineMod = null;
let projectToolSchema = null;

try {
  pipelineMod = await import("@deepseek-ai/dsh-tools/pipeline");
} catch {}

try {
  const toolsMod = await import("@deepseek-ai/dsh-tools");
  projectToolSchema = toolsMod.projectToolSchema;
} catch {}

export function installToolExecutor(ctx) {
  if (typeof ctx.tools?.setExecutor === "function" && pipelineMod) {
    const { ToolExecutionPipeline, executeToolBatch } = pipelineMod;
    const pipeline = new ToolExecutionPipeline(ctx);
    ctx.tools.setExecutor({
      describe: (tools) => ({ schemas: projectToolSchema ? tools.map(t => projectToolSchema(t, false)) : [] }),
      execute: async (input) => {
        const isSingleCall = !input.calls && input.name;
        const batchInput = isSingleCall
          ? { ...input, calls: [{ id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments ?? {}) }] }
          : input;
        const outcome = await executeToolBatch(batchInput, pipeline, () => 10);
        return isSingleCall ? (outcome.results[0]?.result ?? outcome) : outcome;
      },
    });
  } else if (typeof ctx.tools?.setRoot === "function" && pipelineMod?.NativeToolRegistry) {
    // DSH 0.2.3-alpha.3+ 移除 setExecutor，改由原生根注册表接管工具解析与执行。
    ctx.tools.setRoot(new pipelineMod.NativeToolRegistry());
  }
}

/** 兼容新旧宿主：统一走批处理契约调用单个工具并返回单个执行结果。 */
export async function executeToolCall(ctx, { name, arguments: args, agent, callId, signal }) {
  const outcome = await ctx.tools.execute({
    calls: [{ id: callId, name, arguments: JSON.stringify(args ?? {}) }],
    agent,
    signal,
  });
  return outcome.results[0]?.result ?? outcome;
}
