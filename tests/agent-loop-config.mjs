/** 0.2.0 起 AgentLoop 把并行上限解析成 volatile 引用；0.3.0 起移除声明式 agents 配置。 */
export function resolveAgentLoopConfig(AgentLoop, agents = []) {
  if (agents.length > 0) return { agents };
  if (typeof AgentLoop?.Config === 'function') {
    try {
      AgentLoop.Config({});
      return {};
    } catch {
      return { agents };
    }
  }
  return {};
}
