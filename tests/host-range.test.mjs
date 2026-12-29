import { installToolExecutor } from "./tool-executor.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import semver from 'semver';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const sourceTree = existsSync(new URL('../.github/workflows/ci.yml', import.meta.url));
const pkg = sourceTree ? JSON.parse(read('package.json')) : null;
const defaultTestedHosts = ['0.2.2-rc.1', '0.2.2-rc.5', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-rc.1', '0.4.0-rc.2'];

test('兼容列表覆盖 0.2.2 至 0.4.0 宿主，开发依赖钉到最新官方版本 0.4.0-rc.2', { skip: sourceTree ? false : '隔离兼容目录会改写开发依赖，只在源码树检查' }, () => {
  assert.equal(pkg.engines?.dsh, '>=0.2.2-rc.1 <0.5.0-0');
  const range = pkg.peerDependencies['@deepseek-ai/dsh-session'];
  assert.equal(range, '>=0.2.2-rc.1 <0.5.0-0');
  for (const [name, value] of Object.entries(pkg.peerDependencies)) {
    if (name.startsWith('@deepseek-ai/dsh-')) assert.equal(value, range, name);
  }
  for (const v of ['0.2.2-rc.1', '0.2.2-rc.5', '0.2.3-alpha.4', '0.2.9', '0.3.0-alpha.1', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0', '0.3.9', '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.9']) {
    assert.ok(semver.satisfies(v, range, { includePrerelease: true }), `放行 0.2.2+ 版本 ${v}`);
  }
  for (const v of ['0.1.7-rc.2', '0.2.0-rc.1', '0.2.0-rc.2', '0.2.1-rc.1', '0.2.1-rc.2', '0.2.1-rc.3', '0.2.1-rc.4', '0.2.1-rc.5', '0.2.2-alpha.1', '0.5.0-alpha.1', '0.5.0-rc.1', '0.5.0', '1.0.0']) {
    assert.equal(semver.satisfies(v, range, { includePrerelease: true }), false, `拦截范围外版本 ${v}`);
  }
  for (const [name, version] of Object.entries(pkg.devDependencies)) {
    if (name.startsWith('@deepseek-ai/dsh-')) assert.equal(version, '0.4.0-rc.2', name);
  }
  assert.equal(pkg.devDependencies['@deepseek-ai/cordis'], '4.3.0');
  assert.equal(pkg.devDependencies['@deepseek-ai/schemastery'], '3.21.0');
  assert.equal(pkg.peerDependencies['@deepseek-ai/cordis'], '>=4.1.0 <5.0.0');
  assert.equal(pkg.peerDependencies['@deepseek-ai/schemastery'], '>=3.19.0 <4.0.0');
  assert.equal(pkg.peerDependencies.react, '^18.2.0 || ^19.0.0');
  assert.equal(pkg.peerDependencies['react-dom'], '^18.2.0 || ^19.0.0');
  assert.ok(semver.satisfies('4.3.0', pkg.peerDependencies['@deepseek-ai/cordis'], { includePrerelease: true }));
  assert.ok(semver.satisfies('3.21.0', pkg.peerDependencies['@deepseek-ai/schemastery'], { includePrerelease: true }));
});

test('插件列表按宿主契约导出中英文 locale', { skip: sourceTree ? false : '隔离兼容目录不复制 locale' }, () => {
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.equal(pkg.files.includes('locale'), true);
  const en = JSON.parse(read('locale/en.json')).meta;
  const zh = JSON.parse(read('locale/zh.json')).meta;
  assert.equal(en.title, 'PUA settings');
  assert.equal(zh.title, 'PUA 配置');
  assert.equal(en.description, 'Help your agent try another approach and verify its work before calling it done.');
  assert.equal(zh.description, '让 Agent 少一点敷衍，多一点尝试和验证');
  assert.equal(pkg.exports['./remote/locale/*.json'], './locale/remote/*.json');
  const remoteEn = JSON.parse(read('locale/remote/en.json')).meta;
  const remoteZh = JSON.parse(read('locale/remote/zh.json')).meta;
  assert.equal(remoteEn.title, 'PUA remote');
  assert.equal(remoteZh.title, 'PUA 接口');
  assert.equal(typeof remoteEn.description, 'string');
  assert.equal(typeof remoteZh.description, 'string');
});

test('CI 与说明中的兼容列表和 peer 一致', { skip: sourceTree ? false : '隔离兼容目录不复制 CI 和说明' }, () => {
  const ci = read('.github/workflows/ci.yml');
  // 只解析 matrix 的 version 行，并接受任意 semver 形态（含 0.3.0 这类稳定号）：
  // 全文件扫引号版本会把 node-version 之类配置当成宿主列，也会让新增稳定号宿主静默漏检。
  const matrixLine = /^\s*version: \[(.+)\]$/m.exec(ci)?.[1];
  assert.ok(matrixLine, '未找到 CI matrix 的 version 行');
  const ciHosts = [...matrixLine.matchAll(/'([^']+)'/g)].map(match => match[1]).sort();
  for (const host of ciHosts) assert.match(host, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, `CI 矩阵含非法版本形态 ${host}`);
  assert.deepEqual(ciHosts, [...defaultTestedHosts].sort(), 'CI 矩阵与默认测试宿主不一致');
  // 单一真源：check-compat.mjs 的 HOST_PINS 键必须与测试名单一致，防止三份清单各自漂移。
  const pins = [...read('scripts/check-compat.mjs').matchAll(/^ {2}'(\d+\.\d+\.\d+[^']*)': \{/gm)].map(match => match[1]).sort();
  assert.deepEqual(pins, [...defaultTestedHosts].sort(), 'check-compat.mjs 的 HOST_PINS 与默认测试宿主不一致');
  for (const file of ['README.md', 'README.zh-CN.md', 'README.en.md', 'README.ja.md', 'README.es.md', 'README.fr.md', 'README.de.md', 'README.ru.md', 'README.pt.md']) {
    const text = read(file);
    for (const version of defaultTestedHosts) assert.equal(text.includes(version), true, `${file} 缺少 ${version}`);
    assert.equal(text.includes('<0.5.0-0'), true, `${file} 未声明支持范围上界 <0.5.0-0`);
    assert.equal(text.includes('0.4.0-0'), false, `${file} 残留旧上界 <0.4.0-0`);
    assert.equal(text.includes('0.3.0-0'), false, `${file} 残留旧上界 <0.3.0-0`);
    assert.equal(text.includes('0.3.28'), true, file);
    assert.match(text, /0\.2\.2/, file);
  }
});