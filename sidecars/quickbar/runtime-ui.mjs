// 本地 CDP 运行时注入器：自动发现 Antigravity 窗口、注入快捷提示词组件并桥接持久化存储。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { platformPaths } from './platform.mjs';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const BINDING_PREFIX = '__agQuickbarRuntimeCallV1';
const MAX_PAYLOAD_BYTES = 4 * 1024 * 1024;

export function isValidTarget(target, port) {
  try {
    const pageUrl = new URL(target.url);
    const wsUrl = new URL(target.webSocketDebuggerUrl);
    return target.type === 'page'
      && ['http:', 'https:'].includes(pageUrl.protocol)
      && LOOPBACK_HOSTS.has(pageUrl.hostname)
      && wsUrl.protocol === 'ws:'
      && LOOPBACK_HOSTS.has(wsUrl.hostname)
      && Number(wsUrl.port) === port;
  } catch {
    return false;
  }
}

function httpGetJson(port, path) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path, method: 'GET' }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        body += chunk;
        if (body.length > 1048576) req.destroy(new Error('CDP 目标列表响应过大'));
      });
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) throw new Error(`CDP 目标发现失败，状态码 ${res.statusCode}`);
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('CDP 目标发现超时')));
    req.end();
  });
}

export async function discoverTargets(profileDir) {
  const content = await readFile(join(profileDir, 'DevToolsActivePort'), 'utf8');
  if (content.length > 1024) throw new Error('DevToolsActivePort 文件异常');
  const port = Number(content.split(/\r?\n/)[0]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('DevToolsActivePort 端口无效');
  const targets = await httpGetJson(port, '/json/list');
  if (!Array.isArray(targets)) throw new Error('CDP 目标列表格式无效');
  return targets.filter(target => isValidTarget(target, port));
}

export class CdpConnection {
  constructor(url, { WebSocketImpl = globalThis.WebSocket, timeout = 5000, onEvent = () => {}, onClose = () => {} } = {}) {
    this.url = url;
    this.WebSocketImpl = WebSocketImpl;
    this.timeout = timeout;
    this.onEvent = onEvent;
    this.onClose = onClose;
    this.pending = new Map();
    this.nextId = 0;
    this.closed = false;
    this.ws = null;
  }

  async open() {
    if (!this.WebSocketImpl) throw new Error('当前 Node.js 运行时不支持原生 WebSocket');
    this.ws = new this.WebSocketImpl(this.url);
    this.ws.addEventListener('message', event => {
      try {
        if (typeof event.data !== 'string' || event.data.length > MAX_PAYLOAD_BYTES) return;
        const message = JSON.parse(event.data);
        if (message.id) {
          const item = this.pending.get(message.id);
          if (!item) return;
          this.pending.delete(message.id);
          clearTimeout(item.timer);
          if (message.error) {
            item.reject(new Error(`CDP 命令执行失败: ${message.error.code}`));
          } else {
            item.resolve(message.result || {});
          }
        } else if (message.method) {
          this.onEvent(message);
        }
      } catch {
        // 忽略无关或非预期的 CDP 报文。
      }
    });
    this.ws.addEventListener('close', () => this.disconnect());

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.close();
        reject(new Error('CDP WebSocket 连接超时'));
      }, this.timeout);
      this.ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      this.ws.addEventListener('error', () => {
        clearTimeout(timer);
        this.close();
        reject(new Error('CDP WebSocket 连接失败'));
      }, { once: true });
    });
    return this;
  }

  command(method, params = {}) {
    if (this.closed || this.ws?.readyState !== 1) {
      return Promise.reject(new Error('CDP 连接已断开'));
    }
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 命令超时: ${method}`));
      }, this.timeout);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  disconnect() {
    if (this.closed) return;
    this.closed = true;
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error('CDP 连接已断开'));
    }
    this.pending.clear();
    this.onClose();
  }

  close() {
    this.disconnect();
    this.ws?.close();
  }
}

// 注入到页面主世界的桥接函数：仅传递快捷提示词数据与状态。
function rendererBridge(binding) {
  if (window !== window.top) return;
  if (window.__agQuickbarBridge && window.agQuickbarHost) return;
  window.__agQuickbarBridge?.dispose();

  const pending = new Map();
  let sequence = 0;

  const call = (type, input) => new Promise((resolve, reject) => {
    if (pending.size >= 8) {
      reject(new Error('请求队列已满'));
      return;
    }
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('快捷提示词服务响应超时'));
    }, 10000);
    pending.set(id, { resolve, reject, timer });
    try {
      window[binding](JSON.stringify({ id, type, input }));
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });

  window.__agQuickbarBridge = {
    binding,
    resolve(id, result, errorMessage) {
      const item = pending.get(id);
      if (!item) return;
      clearTimeout(item.timer);
      pending.delete(id);
      if (errorMessage) {
        item.reject(new Error(errorMessage));
      } else {
        item.resolve(result);
      }
    },
    reconnect() {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('快捷提示词服务正在重连'));
      }
      pending.clear();
    },
    dispose() {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('快捷提示词服务已停止'));
      }
      pending.clear();
      delete window.__agQuickbarBridge;
    },
  };

  window.agQuickbarHost = {
    getPrompts: () => call('get-prompts', {}),
    savePrompts: input => call('save-prompts', input),
  };
}

export function makeRendererSource(widgetSource, owner = null, generation = 0) {
  const prefix = 'module.exports = ';
  const index = widgetSource.indexOf(prefix);
  if (index < 0) throw new Error('前端组件源码格式异常，缺少 module.exports');
  const widgetFn = widgetSource.slice(index + prefix.length).trim().replace(/;$/, '');

  const version = createHash('sha256')
    .update(widgetSource + rendererBridge.toString() + JSON.stringify([owner]))
    .digest('hex');

  const binding = owner ? `${BINDING_PREFIX}_${owner.replaceAll('-', '')}` : BINDING_PREFIX;
  const rank = JSON.stringify([generation, owner || '']);
  const upgrade = `if(window.__agQuickbarVersion!==${JSON.stringify(version)}){window.__agQuickbarDispose?.();window.__agQuickbarBridge?.dispose();delete window.agQuickbarHost;window.__agQuickbarVersion=${JSON.stringify(version)};}`;
  const body = `${upgrade}window.__agQuickbarOwner=${JSON.stringify(owner)};window.__agQuickbarRank=${rank};(${rendererBridge.toString()})(${JSON.stringify(binding)});(${widgetFn})();`;

  if (!owner) return body;
  return `if(!window.__agQuickbarRank||window.__agQuickbarRank[0]<${generation}||(window.__agQuickbarRank[0]===${generation}&&window.__agQuickbarRank[1]<=${JSON.stringify(owner)})){${body}}`;
}

export class RuntimeUi {
  constructor({
    promptStore,
    source,
    profile = platformPaths().profile,
    dataDir,
    owner = null,
    owns = async () => true,
    enabled = async () => true,
    discover = discoverTargets,
    connect = (url, options) => new CdpConnection(url, options),
    interval = 3000,
  } = {}) {
    this.promptStore = promptStore;
    this.source = source;
    this.profile = profile;
    this.dataDir = dataDir;
    this.owner = owner;
    this.owns = owns;
    this.enabled = enabled;
    this.discover = discover;
    this.connect = connect;
    this.interval = interval;
    this.sessions = new Map();
    this.running = false;
    this.stopping = false;
    this.busy = false;
    this.timer = null;
    this.binding = owner ? `${BINDING_PREFIX}_${owner.replaceAll('-', '')}` : BINDING_PREFIX;
    this.health = { state: 'waiting', message: '等待连接 Antigravity 窗口', windows: 0 };
  }

  rendererGuard(expression) {
    return this.owner ? `if(window.__agQuickbarOwner===${JSON.stringify(this.owner)}){${expression}}` : expression;
  }

  async setHealth(state, message, extra = {}) {
    this.health = {
      state,
      message,
      windows: this.sessions.size,
      checkedAt: new Date().toISOString(),
      ...extra,
    };
    if (this.dataDir && await this.owns()) {
      try {
        await mkdir(this.dataDir, { recursive: true });
        await writeFile(join(this.dataDir, 'integration-state.json'), JSON.stringify(this.health, null, 2));
      } catch {
        // 状态文件写入失败不影响主流程。
      }
    }
  }

  async broadcastPromptsUpdated(excludeConnection = null) {
    for (const connection of this.sessions.values()) {
      if (connection === excludeConnection || connection.closed) continue;
      for (const contextId of connection.contexts) {
        try {
          await connection.command('Runtime.evaluate', {
            expression: this.rendererGuard('window.__agQuickbarSync?.();'),
            contextId,
          });
        } catch {
          // 忽略单个窗口同步失败。
        }
      }
    }
  }

  async handleEvent(connection, message) {
    if (this.stopping || connection.closed) return;
    const params = message.params || {};

    if (message.method === 'Page.frameNavigated' && params.frame && !params.frame.parentId) {
      const replaced = connection.frameId !== params.frame.id;
      connection.generation++;
      connection.frameId = params.frame.id;
      connection.contexts.clear();
      connection.mounted = false;
      const trusted = params.frame.url === connection.origin || params.frame.url?.startsWith(`${connection.origin}/`);
      if (replaced && trusted) {
        for (const [id, ctx] of connection.contextCandidates) {
          if (ctx.frameId === connection.frameId && ctx.origin === connection.origin) {
            connection.contexts.add(id);
          }
        }
      }
      return;
    }

    if (message.method === 'Runtime.executionContextCreated') {
      if (params.context?.auxData?.isDefault) {
        connection.contextCandidates.set(params.context.id, {
          frameId: params.context.auxData.frameId,
          origin: params.context.origin,
        });
        if (connection.contextCandidates.size > 32) {
          connection.contextCandidates.delete(connection.contextCandidates.keys().next().value);
        }
        if (params.context.auxData.frameId === connection.frameId && params.context.origin === connection.origin) {
          connection.contexts.add(params.context.id);
        }
      }
      return;
    }

    if (message.method === 'Runtime.executionContextsCleared') {
      connection.generation++;
      connection.contexts.clear();
      connection.contextCandidates.clear();
      connection.mounted = false;
      return;
    }

    if (message.method === 'Runtime.executionContextDestroyed') {
      if (connection.contexts.has(params.executionContextId)) connection.generation++;
      connection.contexts.delete(params.executionContextId);
      connection.contextCandidates.delete(params.executionContextId);
      return;
    }

    if (message.method !== 'Runtime.bindingCalled' || params.name !== this.binding || !connection.contexts.has(params.executionContextId)) {
      return;
    }
    if (!await this.owns() || connection.closed || !connection.contexts.has(params.executionContextId)) return;
    if (typeof params.payload !== 'string' || params.payload.length > MAX_PAYLOAD_BYTES || connection.inflight >= 8) return;

    let payload;
    try {
      payload = JSON.parse(params.payload);
      if (!Number.isSafeInteger(payload.id) || payload.id < 1) return;
    } catch {
      return;
    }

    const generation = connection.generation;
    const isCurrent = () => !connection.closed && connection.generation === generation && connection.contexts.has(params.executionContextId);
    connection.inflight++;
    try {
      let result;
      if (payload.type === 'get-prompts') {
        result = await this.promptStore.read();
      } else if (payload.type === 'save-prompts') {
        result = await this.promptStore.save(payload.input);
        if (!result.conflict) {
          void this.broadcastPromptsUpdated(connection);
        }
      } else {
        throw new Error('不支持的请求类型');
      }

      if (this.stopping || !await this.owns() || !isCurrent()) return;
      await connection.command('Runtime.evaluate', {
        expression: this.rendererGuard(`window.__agQuickbarBridge?.resolve(${payload.id},${JSON.stringify(result)},null)`),
        contextId: params.executionContextId,
      });
    } catch (error) {
      if (this.stopping || !await this.owns() || !isCurrent()) return;
      const msg = error instanceof Error ? error.message : '操作失败';
      try {
        await connection.command('Runtime.evaluate', {
          expression: this.rendererGuard(`window.__agQuickbarBridge?.resolve(${payload.id},null,${JSON.stringify(msg)})`),
          contextId: params.executionContextId,
        });
      } catch {
        // 下次巡检自动恢复连接。
      }
    } finally {
      connection.inflight--;
    }
  }

  async attach(target) {
    const connection = this.connect(target.webSocketDebuggerUrl, {
      onEvent: message => { void this.handleEvent(connection, message); },
    });
    connection.origin = new URL(target.url).origin;
    connection.generation = 0;
    connection.contexts = new Set();
    connection.contextCandidates = new Map();
    connection.inflight = 0;
    connection.mounted = false;

    try {
      await connection.open();
      if (this.stopping || !await this.owns()) throw new Error('Sidecar 所有权已变更');
      const frame = await connection.command('Page.getFrameTree');
      connection.frameId = frame.frameTree?.frame?.id;
      if (!connection.frameId) throw new Error('未找到主渲染帧');

      await connection.command('Page.enable');
      await connection.command('Runtime.enable');
      await connection.command('Runtime.addBinding', { name: this.binding });

      const guardedSource = `if(location.origin===${JSON.stringify(connection.origin)}){${this.source}}`;
      connection.guardedSource = guardedSource;
      const added = await connection.command('Page.addScriptToEvaluateOnNewDocument', { source: guardedSource });
      connection.scriptId = added.identifier;

      if (this.stopping || !await this.owns()) {
        await connection.command('Page.removeScriptToEvaluateOnNewDocument', { identifier: connection.scriptId });
        throw new Error('Sidecar 所有权已变更');
      }

      const evalResult = await connection.command('Runtime.evaluate', { expression: guardedSource });
      if (evalResult.exceptionDetails) {
        throw new Error('前端快捷提示词组件初始化异常');
      }
      return connection;
    } catch (error) {
      try {
        if (connection.scriptId) {
          await connection.command('Page.removeScriptToEvaluateOnNewDocument', { identifier: connection.scriptId });
        }
      } catch {}
      try {
        if (this.owner) {
          await connection.command('Runtime.removeBinding', { name: this.binding });
        }
      } catch {}
      connection.close();
      throw error;
    }
  }

  async detach(connection) {
    const owned = await this.owns();
    if (owned) {
      try {
        await connection.command('Runtime.evaluate', {
          expression: this.rendererGuard('window.__agQuickbarDispose?.();window.__agQuickbarBridge?.dispose();delete window.agQuickbarHost;'),
        });
      } catch {
        // 页面已销毁时忽略清理错误。
      }
    }
    try {
      if (connection.scriptId) {
        await connection.command('Page.removeScriptToEvaluateOnNewDocument', { identifier: connection.scriptId });
      }
    } catch {}
    try {
      if (this.owner || owned) {
        await connection.command('Runtime.removeBinding', { name: this.binding });
      }
    } catch {}
    connection.close();
  }

  async detachAll() {
    for (const connection of this.sessions.values()) {
      await this.detach(connection);
    }
    this.sessions.clear();
  }

  async tick() {
    if (this.busy || this.stopping) return;
    this.busy = true;
    try {
      if (!await this.owns()) {
        await this.detachAll();
        return;
      }
      if (!await this.enabled()) {
        await this.detachAll();
        await this.setHealth('disabled', '插件已停用');
        return;
      }

      const targets = await this.discover(this.profile);
      const activeUrls = new Set(targets.map(item => item.webSocketDebuggerUrl));
      if (this.stopping || !await this.owns()) return;

      for (const [url, connection] of this.sessions) {
        if (!activeUrls.has(url) || connection.closed) {
          await this.detach(connection);
          this.sessions.delete(url);
        }
      }

      for (const target of targets) {
        const existing = this.sessions.get(target.webSocketDebuggerUrl);
        if (existing && existing.origin !== new URL(target.url).origin) {
          await this.detach(existing);
          this.sessions.delete(target.webSocketDebuggerUrl);
        }
      }

      for (const target of targets) {
        if (!this.sessions.has(target.webSocketDebuggerUrl)) {
          this.sessions.set(target.webSocketDebuggerUrl, await this.attach(target));
        }
      }

      if (this.stopping || !await this.owns()) {
        await this.detachAll();
        return;
      }

      for (const [url, connection] of this.sessions) {
        try {
          if (!connection.contexts.size) {
            const frame = await connection.command('Page.getFrameTree');
            connection.frameId = frame.frameTree?.frame?.id;
            connection.contextCandidates.clear();
            await connection.command('Runtime.disable');
            await connection.command('Runtime.enable');
            await connection.command('Runtime.addBinding', { name: this.binding });
            await connection.command('Runtime.evaluate', {
              expression: this.rendererGuard('window.__agQuickbarBridge?.reconnect?.();'),
            });
          }

          const checkExpr = `({mounted:Boolean(document.getElementById("ag-quickbar-root")?.isConnected),installed:Boolean(window.__agQuickbarInstalled),bridge:Boolean(window.__agQuickbarBridge&&window.agQuickbarHost${this.owner ? `&&window.__agQuickbarBridge.binding===${JSON.stringify(this.binding)}` : ''})})`;
          const result = await connection.command('Runtime.evaluate', {
            returnByValue: true,
            expression: checkExpr,
          });
          if (result.exceptionDetails) throw new Error('渲染页面尚未就绪');

          const status = result.result?.value;
          connection.mounted = status?.mounted === true;
          if (status && (!status.installed || !status.bridge)) {
            if (!await this.owns()) break;
            const recovery = await connection.command('Runtime.evaluate', { expression: connection.guardedSource });
            if (recovery.exceptionDetails) throw new Error('快捷提示词组件恢复失败');
          }
        } catch {
          try {
            if (connection.scriptId) {
              await connection.command('Page.removeScriptToEvaluateOnNewDocument', { identifier: connection.scriptId });
            }
          } catch {}
          await this.detach(connection);
          this.sessions.delete(url);
        }
      }

      const mounted = [...this.sessions.values()].some(c => c.mounted);
      await this.setHealth(
        mounted ? 'mounted' : this.sessions.size ? 'waiting-for-composer' : 'waiting',
        mounted ? '快捷提示词按钮已挂载到对话输入框' : this.sessions.size ? '已连接窗口，等待对话输入框出现' : '等待连接 Antigravity 窗口',
      );
    } catch (error) {
      const cdpMissing = error?.code === 'ENOENT';
      await this.setHealth(
        'reconnecting',
        cdpMissing ? '未找到 DevToolsActivePort，请使用 --remote-debugging-port=0 启动 Antigravity' : '本地 CDP 连接暂不可用，正在自动重试',
        { code: cdpMissing ? 'cdp-port-missing' : 'connection-unavailable' },
      );
    } finally {
      this.busy = false;
    }
  }

  start({ keepAlive = false } = {}) {
    if (this.running) return;
    this.running = true;
    this.stopping = false;
    void this.tick();
    this.timer = setInterval(() => { void this.tick(); }, this.interval);
    if (!keepAlive) this.timer.unref?.();
  }

  async stop() {
    this.running = false;
    this.stopping = true;
    clearInterval(this.timer);
    await this.detachAll();
  }
}
