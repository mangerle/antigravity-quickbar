// Antigravity Quickbar 单元测试：覆盖提示词持久化存储、并发冲突检测、CDP 目标校验与单实例锁。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PromptStore, MAX_PROMPT_TEXT_LENGTH } from '../prompt-store.mjs';
import { isValidTarget, makeRendererSource } from '../runtime-ui.mjs';
import { SidecarOwner } from '../owner.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'ag-quickbar-test-'));
}

test('PromptStore：初始状态、保存读取、删光保持自定义态及冲突检测', async () => {
  const dir = makeTempDir();
  try {
    const store = new PromptStore(dir);

    const initial = await store.read();
    assert.equal(initial.version, 0);
    assert.equal(initial.customized, false);
    assert.deepEqual(initial.prompts, []);

    const saved = await store.save({
      prompts: [{ id: 'p1', text: '请总结当前进展。' }],
      expectedVersion: 0,
    });
    assert.equal(saved.conflict, false);
    assert.equal(saved.version, 1);
    assert.equal(saved.customized, true);
    assert.equal(saved.prompts.length, 1);
    assert.equal(saved.prompts[0].text, '请总结当前进展。');

    // 使用过期版本号写入应触发冲突
    const conflict = await store.save({
      prompts: [{ id: 'p2', text: '冲突写入' }],
      expectedVersion: 0,
    });
    assert.equal(conflict.conflict, true);
    assert.equal(conflict.version, 1);
    assert.equal(conflict.prompts[0].id, 'p1');

    // 删除全部提示词后仍保持 customized=true
    const cleared = await store.save({ prompts: [], expectedVersion: 1 });
    assert.equal(cleared.conflict, false);
    assert.equal(cleared.version, 2);
    assert.equal(cleared.customized, true);
    assert.deepEqual(cleared.prompts, []);

    const reloaded = await store.read();
    assert.equal(reloaded.version, 2);
    assert.equal(reloaded.customized, true);
    assert.deepEqual(reloaded.prompts, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('PromptStore：拒绝空白与超长提示词', async () => {
  const dir = makeTempDir();
  try {
    const store = new PromptStore(dir);
    await assert.rejects(() => store.save({ prompts: [{ id: 'empty', text: '   ' }] }), /不能为空/);
    await assert.rejects(
      () => store.save({ prompts: [{ id: 'long', text: 'a'.repeat(MAX_PROMPT_TEXT_LENGTH + 1) }] }),
      /不能超过/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('RuntimeUi：仅接受本机回环 CDP 页面目标并生成合法注入脚本', () => {
  assert.equal(
    isValidTarget({ type: 'page', url: 'http://127.0.0.1:4000/c/123', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' }, 9222),
    true,
  );
  assert.equal(
    isValidTarget({ type: 'page', url: 'https://example.com', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' }, 9222),
    false,
  );
  assert.equal(
    isValidTarget({ type: 'page', url: 'http://127.0.0.1:4000', webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/page/1' }, 9222),
    false,
  );

  const widgetSource = readFileSync(join(HERE, '..', '..', '..', 'widget', 'quickbar-widget.cjs'), 'utf8');
  const compiled = makeRendererSource(widgetSource, 'owner-token-1', 100);
  assert.doesNotThrow(() => new Function(compiled));
});

test('SidecarOwner：较新实例可接管所有权', async () => {
  const dir = makeTempDir();
  try {
    const older = new SidecarOwner(dir, { pid: process.pid, startedAt: 1000, token: 'a', isAlive: () => true });
    const newer = new SidecarOwner(dir, { pid: process.pid, startedAt: 2000, token: 'b', isAlive: () => true });

    assert.equal(await older.claim(), true);
    assert.equal(await newer.claim(), true);
    assert.equal(await older.isOwner(), false);
    assert.equal(await newer.isOwner(), true);

    older.stop();
    newer.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
