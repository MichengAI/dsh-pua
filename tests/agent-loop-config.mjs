/**
 * AgentLoop 夹具配置。
 * 0.2.x 的 schema 用 `agents` 的 `default([])` 补齐空配置；0.2.3-alpha.4 起移除声明式 agent 创建，
 * 0.3.0 起 `agents` 变成 `z.never()`（传 `{ agents: [] }` 会校验失败），因此配置只保留空对象，
 * Agent 一律由用例通过 `ctx.agents.create()` 创建。
 */
export function resolveAgentLoopConfig() {
  return {};
}
