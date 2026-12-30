// Antigravity Quickbar 无头 Sidecar 入口：负责单实例启动、加载提示词存储并挂载前端组件。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platformPaths } from './platform.mjs';
import { SidecarOwner } from './owner.mjs';
import { PromptStore } from './prompt-store.mjs';
import { RuntimeUi, makeRendererSource } from './runtime-ui.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const paths = platformPaths();

const isHostSidecar = Boolean(
  process.env.ANTIGRAVITY_SIDECAR_WEB_PORT
  || process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR
  || (process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN),
);

const ownership = isHostSidecar ? new SidecarOwner(paths.data) : null;
const promptStore = new PromptStore(paths.data);

let pluginEnabledCache = true;
let pluginEnabledCheckedAt = -Infinity;

function isPluginEnabled() {
  if (Date.now() - pluginEnabledCheckedAt < 1000) return pluginEnabledCache;
  let enabled = true;
  try {
    const config = JSON.parse(readFileSync(paths.pluginConfig, 'utf8').replace(/^\uFEFF/, ''));
    if (config?.plugins?.['antigravity-quickbar']?.enabled === false) {
      enabled = false;
    }
  } catch {
    // 配置文件不可读时默认启用。
  }
  pluginEnabledCache = enabled;
  pluginEnabledCheckedAt = Date.now();
  return enabled;
}

const widgetPath = join(HERE, '..', '..', 'widget', 'quickbar-widget.cjs');
const widgetSource = readFileSync(widgetPath, 'utf8');

const integration = new RuntimeUi({
  promptStore,
  source: makeRendererSource(widgetSource, ownership?.token || null, ownership?.startedAt || 0),
  profile: paths.profile,
  dataDir: paths.data,
  owner: ownership?.token || null,
  owns: () => (ownership ? ownership.isOwner() : Promise.resolve(true)),
  enabled: () => isPluginEnabled(),
});

async function start() {
  if (ownership) {
    const claimed = await ownership.claim();
    if (!claimed) process.exit(0);
  }

  integration.start({ keepAlive: true });

  const shutdown = async () => {
    const forceExitTimer = setTimeout(() => process.exit(0), 2000);
    forceExitTimer.unref?.();
    await integration.stop();
    ownership?.stop();
    process.exit(0);
  };

  ownership?.watch(shutdown);
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      void shutdown();
    });
  }
}

void start().catch(error => {
  console.error('[Antigravity Quickbar] 后台服务启动失败:', error);
  process.exit(1);
});
