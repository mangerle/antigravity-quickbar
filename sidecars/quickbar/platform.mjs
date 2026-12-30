// 跨平台路径解析：用于定位 Antigravity 用户配置目录（DevToolsActivePort）与插件数据目录。
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * 返回当前平台下 Antigravity 与本插件所需的目录路径。
 * @param {{ platform?: string, home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function platformPaths({ platform = process.platform, home = homedir(), env = process.env } = {}) {
  let configDir;
  if (platform === 'win32') {
    configDir = env.APPDATA || join(home, 'AppData', 'Roaming');
  } else if (platform === 'darwin') {
    configDir = join(home, 'Library', 'Application Support');
  } else if (platform === 'linux') {
    configDir = env.XDG_CONFIG_HOME || join(home, '.config');
  } else {
    throw new Error(`不支持的操作系统平台: ${platform}`);
  }

  const profile = env.AG_QUICKBAR_PROFILE || join(configDir, 'Antigravity');
  const data = env.ANTIGRAVITY_EXECUTABLE_DATA_DIR
    || env.AG_QUICKBAR_DATA_DIR
    || join(home, '.gemini', 'antigravity', 'sidecar_data', 'antigravity-quickbar', 'quickbar', 'data');

  return {
    profile,
    data,
    pluginConfig: join(home, '.gemini', 'config', 'config.json'),
  };
}
