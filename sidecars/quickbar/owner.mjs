// Sidecar 单实例所有权控制：确保新启动的实例平稳接管，避免多进程重复注入。
import { readFile } from 'node:fs/promises';
import {
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  watch as watchDirectory,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';

function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function isValidRecord(record) {
  return Boolean(
    record
    && Number.isSafeInteger(record.pid)
    && record.pid > 0
    && Number.isFinite(record.startedAt)
    && typeof record.token === 'string',
  );
}

function isNewerRecord(a, b) {
  return a.startedAt > b.startedAt || (a.startedAt === b.startedAt && a.token > b.token);
}

export class SidecarOwner {
  constructor(dataDir, {
    pid = process.pid,
    startedAt = Math.floor(Date.now() - process.uptime() * 1000),
    token = randomUUID(),
    interval = 2000,
    isAlive = isProcessAlive,
  } = {}) {
    this.dataDir = dataDir;
    this.file = join(dataDir, 'active-sidecar.json');
    this.pid = pid;
    this.startedAt = startedAt;
    this.token = token;
    this.interval = interval;
    this.isAlive = isAlive;
    this.running = false;
    this.owned = false;
    this.generation = 0;
    this.checking = null;
    this.watching = null;
    this.watcher = null;
    this.timer = null;
  }

  async read() {
    return JSON.parse(await readFile(this.file, 'utf8'));
  }

  owns() {
    return this.running === true && this.owned === true;
  }

  invalidate() {
    this.generation++;
    this.owned = false;
    this.checking = null;
  }

  async isOwner() {
    if (!this.running) return false;
    if (this.checking) return this.checking;
    const generation = this.generation;
    const checking = (async () => {
      let owned = false;
      try {
        const record = await this.read();
        owned = Boolean(isValidRecord(record) && record.pid === this.pid && record.token === this.token);
      } catch {
        owned = false;
      }
      if (!this.running || generation !== this.generation) return false;
      this.owned = owned;
      return owned;
    })();
    this.checking = checking;
    try {
      return await checking;
    } finally {
      if (this.checking === checking) this.checking = null;
    }
  }

  async claim() {
    this.stop();
    mkdirSync(this.dataDir, { recursive: true });
    const lockFile = `${this.file}.lock`;
    const deadline = Date.now() + 5000;

    for (;;) {
      try {
        writeFileSync(lockFile, JSON.stringify({ pid: this.pid, token: this.token }), { flag: 'wx', mode: 0o600 });
        break;
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
        try {
          let record;
          try {
            record = JSON.parse(readFileSync(lockFile, 'utf8'));
          } catch {
            record = null;
          }
          const stale = record?.pid
            ? !this.isAlive(record.pid)
            : Date.now() - statSync(lockFile).mtimeMs > 10000;
          if (stale) {
            unlinkSync(lockFile);
            continue;
          }
        } catch (innerError) {
          if (innerError?.code === 'ENOENT') continue;
          throw innerError;
        }
        if (Date.now() > deadline) throw new Error('等待 Sidecar 所有权锁超时');
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    }

    const tempFile = `${this.file}.${this.token}.tmp`;
    try {
      const record = { pid: this.pid, startedAt: this.startedAt, token: this.token };
      try {
        const prior = JSON.parse(readFileSync(this.file, 'utf8'));
        if (isValidRecord(prior) && isNewerRecord(prior, record) && this.isAlive(prior.pid)) {
          return false;
        }
      } catch (error) {
        if (error?.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      }

      writeFileSync(tempFile, `${JSON.stringify(record)}\n`, { flag: 'wx', mode: 0o600 });
      const replaceDeadline = Date.now() + 1000;
      for (;;) {
        try {
          renameSync(tempFile, this.file);
          break;
        } catch (error) {
          if (!['EPERM', 'EACCES', 'EBUSY'].includes(error?.code) || Date.now() >= replaceDeadline) {
            throw error;
          }
          await new Promise(resolve => setTimeout(resolve, 20));
        }
      }
    } finally {
      try {
        unlinkSync(tempFile);
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      try {
        if (JSON.parse(readFileSync(lockFile, 'utf8')).token === this.token) {
          unlinkSync(lockFile);
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
    }

    this.running = true;
    return this.isOwner();
  }

  watch(onLost) {
    clearInterval(this.timer);
    this.watcher?.close();
    const token = Symbol('ownership-watch');
    this.watching = token;
    let checking = false;

    const check = async () => {
      if (checking || !this.running || this.watching !== token) return;
      checking = true;
      try {
        while (this.running && this.watching === token) {
          const generation = this.generation;
          const owned = await this.isOwner();
          if (!this.running || this.watching !== token) return;
          if (generation !== this.generation) continue;
          if (!owned) {
            this.stop();
            await onLost();
          }
          return;
        }
      } finally {
        checking = false;
      }
    };

    const run = () => void check().catch(() => this.stop());
    const changed = () => {
      if (this.watching !== token) return;
      this.invalidate();
      run();
    };

    try {
      this.watcher = watchDirectory(this.dataDir, (_event, fileName) => {
        if (fileName === null || String(fileName) === basename(this.file)) changed();
      });
      this.watcher.unref?.();
      this.watcher.on('error', () => {
        if (this.watching !== token) return;
        this.watcher?.close();
        this.watcher = null;
        changed();
      });
    } catch {
      // 文件监听不可用时回退到定时轮询。
    }

    this.timer = setInterval(run, this.interval);
    this.timer.unref?.();
    run();
  }

  stop() {
    this.running = false;
    this.watching = null;
    this.invalidate();
    clearInterval(this.timer);
    this.watcher?.close();
    this.watcher = null;
  }
}
