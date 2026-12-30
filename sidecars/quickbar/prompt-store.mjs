// 快捷提示词本地持久化存储：支持原子写入、版本号冲突检测与首次默认示例提示词。
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const MAX_PROMPT_TEXT_LENGTH = 20000;
export const MAX_PROMPT_COUNT = 200;

function normalizePromptList(items) {
  if (!Array.isArray(items)) {
    throw new Error('提示词列表格式无效');
  }
  if (items.length > MAX_PROMPT_COUNT) {
    throw new Error(`提示词数量不能超过 ${MAX_PROMPT_COUNT} 条`);
  }
  const seen = new Set();
  const normalized = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('单条提示词格式无效');
    }
    const rawText = typeof item.text === 'string' ? item.text : '';
    const trimmed = rawText.trim();
    if (!trimmed) {
      throw new Error('提示词内容不能为空');
    }
    if (rawText.length > MAX_PROMPT_TEXT_LENGTH) {
      throw new Error(`单条提示词不能超过 ${MAX_PROMPT_TEXT_LENGTH} 个字符`);
    }
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : randomUUID();
    if (seen.has(id)) id = randomUUID();
    seen.add(id);
    normalized.push({ id, text: rawText });
  }
  return normalized;
}

export class PromptStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = join(dataDir, 'prompts.json');
  }

  /**
   * 读取当前保存的提示词状态。文件不存在时返回未自定义初始态。
   * @returns {Promise<{ version: number, customized: boolean, prompts: Array<{ id: string, text: string }> }>}
   */
  async read() {
    try {
      const raw = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      const version = Number.isSafeInteger(parsed?.version) && parsed.version >= 0 ? parsed.version : 1;
      const customized = parsed?.customized === true;
      const prompts = Array.isArray(parsed?.prompts)
        ? parsed.prompts
          .filter(item => item && typeof item.id === 'string' && item.id.trim() && typeof item.text === 'string' && item.text.trim())
          .map(item => ({ id: item.id.trim(), text: item.text.slice(0, MAX_PROMPT_TEXT_LENGTH) }))
        : [];
      return { version, customized, prompts };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return { version: 0, customized: false, prompts: [] };
      }
      throw error;
    }
  }

  /**
   * 保存提示词列表。若传入 expectedVersion 与磁盘版本不一致，返回冲突标记。
   * @param {{ prompts: Array<{ id?: string, text: string }>, expectedVersion?: number }} input
   */
  async save(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new Error('保存请求参数无效');
    }
    const prompts = normalizePromptList(input.prompts);
    const current = await this.read();
    if (
      typeof input.expectedVersion === 'number'
      && Number.isSafeInteger(input.expectedVersion)
      && input.expectedVersion !== current.version
    ) {
      return {
        conflict: true,
        ...current,
      };
    }

    const next = {
      version: current.version + 1,
      customized: true,
      prompts,
    };

    await mkdir(this.dataDir, { recursive: true });
    const tempFile = `${this.file}.${randomUUID()}.tmp`;
    try {
      await writeFile(tempFile, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await rename(tempFile, this.file);
    } catch (error) {
      try {
        await unlink(tempFile);
      } catch {
        // 清理临时文件失败忽略。
      }
      throw error;
    }

    return {
      conflict: false,
      ...next,
    };
  }
}
