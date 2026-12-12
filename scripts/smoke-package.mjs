import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

// 只检查调用者指定目录的已安装包，不自行安装、读取用户会话或调用模型。
const prefix = process.argv[2];
if (!prefix) throw new Error('请提供已安装包的隔离目录。');
const modules = resolve(prefix, 'node_modules');
const requireInstalled = createRequire(pathToFileURL(join(modules, '@michengai/dsh-pua/package.json')));
const load = name => import(pathToFileURL(requireInstalled.resolve('@deepseek-ai/' + name)).href);
const loadOptional = async name => { try { return await load(name); } catch { return undefined; } };
const [
  { Context, Service },
  { CommandRuntime },
  sessionMod,
  sessionStoreMod,
  sessionDataMod,
  sessionDataPersistedMod,
  { SessionProjectionRegistry },
  { SystemPrompt, renderPrompt },
  toolsMod,
  pipelineMod,
  plugin,
] = await Promise.all([
  load('cordis'), load('dsh-commands'), load('dsh-session'), loadOptional('dsh-session-store'), loadOptional('dsh-session-data'), loadOptional('dsh-session-data-persisted'),
  load('dsh-session-projection'), load('dsh-system-prompt'),
  load('dsh-tools'), loadOptional('dsh-tools/pipeline'),
  import(pathToFileURL(join(modules, '@michengai/dsh-pua/lib/index.js')).href),
]);
const { SESSION_FORMAT_VERSION, checkSessionLog } = sessionMod;
const SessionStore = sessionStoreMod?.SessionStore ?? sessionMod.SessionStore;
const Session = sessionStoreMod?.Session ?? sessionMod.Session;
const PersistedSessionDataService = sessionDataPersistedMod?.PersistedSessionDataService ?? sessionDataPersistedMod?.default;
const createSession = (id, events = [], header, inheritedEventCount, service) => {
  if (typeof Session?.create === 'function') return Session.create(id, events, header, inheritedEventCount);
  if (typeof Session?.fromData !== 'function') {
    throw new Error('缺少 Session.create / Session.fromData（@deepseek-ai/dsh-session-store 或 @deepseek-ai/dsh-session）');
  }
  if (typeof sessionDataMod?.ArraySessionData !== 'function') {
    throw new Error('缺少 ArraySessionData（@deepseek-ai/dsh-session-data）');
  }
  return Session.fromData(
    new sessionDataMod.ArraySessionData(checkSessionLog(id, header, events, inheritedEventCount, 'snapshot'), service),
    { mode: 'create' },
  );
};
const { ToolRuntime, projectToolSchema } = toolsMod;
const pkg = JSON.parse(readFileSync(join(modules, '@michengai/dsh-pua/package.json'), 'utf8'));
const ctx = new Context();
const gitCwd = process.argv[3];
if (gitCwd) {
  const { LocalSubprocessRuntime } = await load('dsh-subprocess-local');
  new LocalSubprocessRuntime(ctx);
}
if (!ctx.get('sessionData')) {
  if (PersistedSessionDataService) new PersistedSessionDataService(ctx);
  else if (sessionDataMod?.SessionDataService) new sessionDataMod.SessionDataService(ctx);
}
new SessionStore(ctx);
await ctx.plugin(SessionProjectionRegistry).await();
new CommandRuntime(ctx);
await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false }).await();
new ToolRuntime(ctx);
if (typeof ctx.tools?.setExecutor === 'function' && pipelineMod) {
  const { ToolExecutionPipeline, executeToolBatch } = pipelineMod;
  const pipeline = new ToolExecutionPipeline(ctx);
  ctx.tools.setExecutor({
    describe: tools => ({ schemas: projectToolSchema ? tools.map(t => projectToolSchema(t, false)) : [] }),
    execute: async input => {
      const isSingleCall = !input.calls && input.name;
      const batchInput = isSingleCall
        ? { ...input, calls: [{ id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments ?? {}) }] }
        : input;
      const outcome = await executeToolBatch(batchInput, pipeline, () => 10);
      return isSingleCall ? (outcome.results[0]?.result ?? outcome) : outcome;
    },
  });
} else if (typeof ctx.tools?.setRoot === 'function' && pipelineMod?.NativeToolRegistry) {
  ctx.tools.setRoot(new pipelineMod.NativeToolRegistry());
}
const configBox = { current: { alwaysOn: true, flavor: 'auto', offline: false, mode: 'pua', subagents: false } };
const write = Symbol.for('cosmokit.volatile.write');
class MemorySettings extends Service {
  constructor(context) { super(context, 'settings'); }
  configure() { return () => {}; }
  value() {
    const config = configBox.current;
    return config && typeof config.get === 'function' ? config.get() : config;
  }
  get(ns) { return ns === 'michengai-pua' ? this.value() : undefined; }
  describe() { return [{ ns: 'michengai-pua', revision: 0, value: this.value() }]; }
  async update(_ns, patch) {
    const config = configBox.current;
    if (config && typeof config.get === 'function' && write in config) config[write]({ ...config.get(), ...patch });
    else if (config) Object.assign(config, patch);
  }
}
new MemorySettings(ctx);
const installed = ctx.plugin(plugin);
try {
  await installed.await();
  if (installed.config) configBox.current = installed.config;
  const messages = [];
  const agent = {
    id: 'package-smoke',
    session: createSession('package-smoke', [], { id: 'package-smoke', version: SESSION_FORMAT_VERSION, createdAt: 1, isSeeded: false, ...(gitCwd ? { cwd: gitCwd } : {}) }, undefined, ctx.get('sessionData')),
    followup: message => messages.push(message), steer: message => messages.push(message),
  };
  const run = line => ctx.commands.execute(agent, line, [], new AbortController().signal);
  assert.equal((await run('/pua in')).result.kind, 'error');
  await run('/pua pua flavor');
  assert.equal(messages.length, 0);
  for (const line of ['/pua flavor huawei', '/pua on']) {
    assert.equal((await ctx.commands.execute(agent, line, [], new AbortController().signal)).result.kind, 'success');
  }
  const text = renderPrompt(await ctx.systemPrompt.assemble({ agent }));
  assert.match(text, /军令状/);
  assert.match(text, /PUA-DIAGNOSIS/);
  assert.match(text, /每一句话都用当前味道的语气在说话/);
  assert.match(text, /# PUA 展示协议/);
  assert.equal(ctx.settings.get('michengai-pua').flavor, 'auto');
  const outcome = await ctx.tools.execute({
    calls: [{ id: 'smoke-reference', name: 'pua_reference', arguments: JSON.stringify({ path: 'skills/pua/SKILL.md' }) }],
    agent,
    signal: new AbortController().signal,
  });
  const reference = outcome.results?.[0]?.result ?? outcome;
  assert.equal(reference.isError, false);
  assert.equal(reference.value, readFileSync(join(modules, '@michengai/dsh-pua/assets/pua/upstream/skills/pua/SKILL.md'), 'utf8'));
  await run('/pua p9 审查团队交付');
  assert.match(renderPrompt(await ctx.systemPrompt.assemble({ agent })), /当前 DSH 模式：p9/);
  await run('/pua flavor auto');
  assert.match(renderPrompt(await ctx.systemPrompt.assemble({ agent })), /风味未锁定/);
  await run('/pua again');
  assert.match(messages.at(-1).content[0].text, /路径 B/);
  await run('/pua done-check');
  assert.match(messages.at(-1).content[0].text, /done_with_evidence/);
  assert.equal((await run('/pua review')).result.kind, 'success');
  assert.match(messages.at(-1).content[0].text, gitCwd ? /Git 索引观察/ : /未获取 Git 证据/);
  await run('/pua off');
  assert.match(renderPrompt(await ctx.systemPrompt.assemble({ agent })), /已关闭/);
  await installed.dispose();
  assert.equal(ctx.commands.find(agent, 'pua'), undefined);
  assert.equal(ctx.tools.get('pua_reference'), undefined);
  console.log(`安装包验证通过：${pkg.name}@${pkg.version}，完整核心、P9、auto、settings、资料工具、审查${gitCwd ? '及真实 Git 预检' : '降级'}、开关和卸载正常。`);
} finally {
  await ctx.fiber.dispose();
}
