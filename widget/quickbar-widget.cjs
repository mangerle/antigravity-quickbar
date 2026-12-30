// 注入到 Antigravity 页面主世界的快捷提示词组件（Shadow DOM 隔离样式，自动跟随宿主主题与语言）。
module.exports = function installAgQuickbarWidget() {
  if (window.__agQuickbarInstalled) return;
  if (!document.documentElement) {
    document.addEventListener('DOMContentLoaded', installAgQuickbarWidget, { once: true });
    return;
  }
  if (!window.agQuickbarHost) return;

  window.__agQuickbarInstalled = true;

  const ROOT_ID = 'ag-quickbar-root';
  const PULSE_ID = 'ag-pulse-status-bar';
  const MAX_TEXT_LENGTH = 20000;

  const MESSAGES = {
    zh: {
      seedContinue: '继续。',
      seedNext: '请总结当前进展，并给出下一步建议。',
      seedReview: '请审查这段代码，指出潜在的问题和改进建议。',
      toolbarLabel: '快捷提示词',
      promptsTitle: '快捷提示词',
      promptsEmpty: '还没有快捷提示词。',
      promptsEmptyHint: '点击右上角“管理提示词”添加常用提示词，点选即可插入到输入框光标处。',
      promptsManage: '管理提示词',
      promptsInsertFailed: '无法插入：输入框当前不可编辑。',
      promptsLoading: '正在加载提示词…',
      promptsRetry: '重试',
      managerTitle: '管理提示词',
      managerSubtitle: '保存在本地插件数据目录中，重启 Antigravity 后仍然可用。',
      managerClose: '关闭',
      managerAdd: '添加提示词',
      managerEdit: '编辑',
      managerDelete: '删除',
      managerConfirmDelete: '确认删除',
      managerCancel: '取消',
      managerSave: '保存',
      managerTextLabel: '提示词内容',
      managerTextPlaceholder: '输入要插入到输入框光标处的提示词…',
      managerRequired: '请输入提示词内容。',
      managerTooLong: '提示词内容不能超过 20000 个字符。',
      managerEmpty: '还没有快捷提示词。添加一条后即可在输入框中一键插入。',
      managerDiscard: '放弃正在编辑的提示词吗？',
      managerDiscardConfirm: '放弃并关闭',
      managerKeepEditing: '继续编辑',
      managerConflict: '提示词已在其他窗口中被修改，请重新加载后再试。',
      managerReload: '重新加载',
      managerSaveFailed: '保存失败：{message}',
      managerLoadFailed: '加载失败：{message}',
      managerDragHandle: '拖拽排序',
    },
    en: {
      seedContinue: 'Continue.',
      seedNext: 'Summarize the current progress and suggest the next step.',
      seedReview: 'Review this code and point out potential issues and improvements.',
      toolbarLabel: 'Quick prompts',
      promptsTitle: 'Quick prompts',
      promptsEmpty: 'No quick prompts yet.',
      promptsEmptyHint: 'Click "Manage prompts" in the top-right to add prompts and insert them at the cursor.',
      promptsManage: 'Manage prompts',
      promptsInsertFailed: 'Could not insert: the composer is not editable right now.',
      promptsLoading: 'Loading prompts…',
      promptsRetry: 'Retry',
      managerTitle: 'Manage prompts',
      managerSubtitle: 'Saved in local plugin data and preserved across Antigravity restarts.',
      managerClose: 'Close',
      managerAdd: 'Add prompt',
      managerEdit: 'Edit',
      managerDelete: 'Delete',
      managerConfirmDelete: 'Confirm delete',
      managerCancel: 'Cancel',
      managerSave: 'Save',
      managerTextLabel: 'Prompt text',
      managerTextPlaceholder: 'Write the text to insert at the cursor…',
      managerRequired: 'Enter prompt text.',
      managerTooLong: 'Prompt text cannot exceed 20,000 characters.',
      managerEmpty: 'No quick prompts yet. Add one to insert it from the composer.',
      managerDiscard: 'Discard the prompt you are editing?',
      managerDiscardConfirm: 'Discard and close',
      managerKeepEditing: 'Keep editing',
      managerConflict: 'Prompts changed in another window. Reload and try again.',
      managerReload: 'Reload',
      managerSaveFailed: 'Could not save: {message}',
      managerLoadFailed: 'Could not load prompts: {message}',
      managerDragHandle: 'Drag to reorder',
    },
  };

  const lang = /^zh\b/i.test(String(navigator.language || '')) ? 'zh' : 'en';
  const t = (key, params = {}) => {
    let text = MESSAGES[lang]?.[key] ?? MESSAGES.en[key] ?? key;
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
    return text;
  };

  const makeSeedPrompts = () => ([
    { id: 'seed-continue', text: t('seedContinue') },
    { id: 'seed-next', text: t('seedNext') },
    { id: 'seed-review', text: t('seedReview') },
  ]);

  // 主题检测：跟随 Antigravity 宿主浅色/深色主题。
  const themeCanvas = document.createElement('canvas');
  themeCanvas.width = 1;
  themeCanvas.height = 1;
  const themeCtx = themeCanvas.getContext('2d', { willReadFrequently: true });
  const colorMedia = window.matchMedia('(prefers-color-scheme: dark)');

  function detectThemeFromColor(color) {
    if (!color || !themeCtx || !CSS.supports('color', color)) return null;
    themeCtx.clearRect(0, 0, 1, 1);
    themeCtx.fillStyle = 'transparent';
    themeCtx.fillStyle = color;
    themeCtx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = themeCtx.getImageData(0, 0, 1, 1).data;
    if (a < 250) return null;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) >= 145 ? 'light' : 'dark';
  }

  function detectExplicitTheme(el) {
    if (!el) return null;
    for (const attr of ['data-theme', 'data-color-mode', 'data-theme-mode', 'data-vscode-theme-kind']) {
      const val = el.getAttribute(attr)?.toLowerCase();
      if (/^(light|light-theme|vs|vscode-light|hc-light)$/.test(val)) return 'light';
      if (/^(dark|dark-theme|vs-dark|vscode-dark|hc-black|hc-dark)$/.test(val)) return 'dark';
    }
    const cls = el.classList;
    const isLight = ['light', 'light-theme', 'theme-light', 'vscode-light', 'vs'].some(c => cls.contains(c));
    const isDark = ['dark', 'dark-theme', 'theme-dark', 'vscode-dark', 'hc-black'].some(c => cls.contains(c));
    if (isLight !== isDark) return isLight ? 'light' : 'dark';
    return null;
  }

  function resolveHostTheme(anchor) {
    const doc = document.documentElement;
    const declared = detectExplicitTheme(document.body) || detectExplicitTheme(doc);
    if (declared) return declared;
    const bgVar = detectThemeFromColor(getComputedStyle(doc).getPropertyValue('--background').trim());
    if (bgVar) return bgVar;
    for (let el = anchor?.parentElement; el; el = el.parentElement) {
      const found = detectExplicitTheme(el) || detectThemeFromColor(getComputedStyle(el).backgroundColor);
      if (found) return found;
    }
    const scheme = getComputedStyle(doc).colorScheme;
    if (scheme === 'light' || scheme === 'dark') return scheme;
    return colorMedia.matches ? 'dark' : 'light';
  }

  const STYLES = `
:host {
  --qb-scheme: dark;
  --qb-bg: #242629;
  --qb-surface: #2c2f34;
  --qb-fg: #e4e6eb;
  --qb-muted: #a3aab5;
  --qb-hover: rgba(255, 255, 255, 0.08);
  --qb-active: rgba(255, 255, 255, 0.13);
  --qb-border: #3f444d;
  --qb-sep: rgba(255, 255, 255, 0.1);
  --qb-accent: #85a8ff;
  --qb-accent-bg: #315fc4;
  --qb-accent-fg: #ffffff;
  --qb-danger: #f08a8a;
  --qb-danger-bg: rgba(240, 138, 138, 0.14);
  --qb-input-bg: #1c1e21;
  --qb-shadow: 0 12px 32px rgba(0, 0, 0, 0.42), 0 2px 8px rgba(0, 0, 0, 0.28);
  --qb-backdrop: rgba(0, 0, 0, 0.48);
  color-scheme: var(--qb-scheme);
  font-family: "Google Sans Flex", "Google Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  color: var(--qb-fg);
  font-size: 13px;
}
:host([data-theme="light"]) {
  --qb-scheme: light;
  --qb-bg: #ffffff;
  --qb-surface: #f5f7fa;
  --qb-fg: #1f2430;
  --qb-muted: #5c6675;
  --qb-hover: rgba(24, 37, 59, 0.06);
  --qb-active: rgba(24, 37, 59, 0.11);
  --qb-border: #d4dbe6;
  --qb-sep: rgba(24, 37, 59, 0.1);
  --qb-accent: #315fc4;
  --qb-accent-bg: #315fc4;
  --qb-accent-fg: #ffffff;
  --qb-danger: #c63b3b;
  --qb-danger-bg: rgba(198, 59, 59, 0.1);
  --qb-input-bg: #ffffff;
  --qb-shadow: 0 12px 28px rgba(20, 35, 64, 0.16), 0 2px 6px rgba(20, 35, 64, 0.08);
  --qb-backdrop: rgba(15, 23, 42, 0.36);
}
* { box-sizing: border-box; }
button, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled { cursor: default; opacity: 0.55; }
button:focus-visible, textarea:focus-visible {
  outline: 2px solid var(--qb-accent);
  outline-offset: 1px;
}

.trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--qb-muted);
  transition: background-color 140ms ease, color 140ms ease;
}
.trigger:hover, .trigger[aria-expanded="true"] {
  background: var(--qb-hover);
  color: var(--qb-fg);
}
.trigger svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.popover {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 8px;
  width: 312px;
  max-width: calc(100vw - 24px);
  border-radius: 12px;
  border: 1px solid var(--qb-border);
  background: var(--qb-bg);
  color: var(--qb-fg);
  box-shadow: var(--qb-shadow);
  z-index: 2147483001;
}
.popover::backdrop { background: transparent; pointer-events: none; }
.popover[hidden] { display: none; }

.pop-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px 8px 6px;
  border-bottom: 1px solid var(--qb-sep);
  margin-bottom: 6px;
}
.pop-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--qb-fg);
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--qb-muted);
  transition: background-color 120ms ease, color 120ms ease;
}
.icon-btn:hover { background: var(--qb-hover); color: var(--qb-fg); }
.icon-btn svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.prompt-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 230px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.prompt-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--qb-fg);
  font-size: 13px;
  line-height: 1.42;
  transition: background-color 120ms ease;
}
.prompt-item:hover, .prompt-item:focus-visible {
  background: var(--qb-hover);
}
.prompt-item:active {
  background: var(--qb-active);
}
.prompt-item-text {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-word;
}

.pop-empty, .pop-status {
  padding: 12px 8px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--qb-muted);
}
.pop-empty-title {
  color: var(--qb-fg);
  font-weight: 500;
  margin-bottom: 4px;
}
.pop-error {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 7px;
  background: var(--qb-danger-bg);
  color: var(--qb-danger);
  font-size: 12px;
  line-height: 1.4;
}

.modal-layer {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 20px;
  border: 0;
  background: var(--qb-backdrop);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2147483002;
}
.modal-layer[hidden] { display: none; }
.modal-layer::backdrop { background: transparent; }

.modal-card {
  width: 540px;
  max-width: 100%;
  max-height: min(640px, calc(100vh - 40px));
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid var(--qb-border);
  background: var(--qb-bg);
  color: var(--qb-fg);
  box-shadow: var(--qb-shadow);
  overflow: hidden;
}
.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid var(--qb-sep);
}
.modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.modal-subtitle {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--qb-muted);
}
.modal-body {
  padding: 14px 18px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--qb-danger-bg);
  color: var(--qb-danger);
  font-size: 12.5px;
  line-height: 1.4;
}
.banner-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--qb-border);
  background: var(--qb-surface);
  color: var(--qb-fg);
  font-size: 12.5px;
  font-weight: 500;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.btn:hover:not(:disabled) { background: var(--qb-hover); }
.btn-primary {
  border-color: transparent;
  background: var(--qb-accent-bg);
  color: var(--qb-accent-fg);
}
.btn-primary:hover:not(:disabled) { filter: brightness(1.08); background: var(--qb-accent-bg); }
.btn-danger {
  border-color: transparent;
  background: var(--qb-danger-bg);
  color: var(--qb-danger);
}
.btn-danger:hover:not(:disabled) { filter: brightness(1.06); background: var(--qb-danger-bg); }
.btn-sm {
  height: 26px;
  padding: 0 9px;
  font-size: 12px;
  border-radius: 6px;
}

.editor-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--qb-border);
  background: var(--qb-surface);
}
.editor-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--qb-muted);
}
.editor-textarea {
  width: 100%;
  min-height: 92px;
  max-height: 240px;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid var(--qb-border);
  background: var(--qb-input-bg);
  color: var(--qb-fg);
  resize: vertical;
  line-height: 1.48;
  font-size: 13px;
}
.editor-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.manager-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.modal-body.is-reordering {
  user-select: none;
  cursor: grabbing;
}
.manager-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 60px;
  padding: 10px 12px 10px 8px;
  border-radius: 10px;
  border: 1px solid var(--qb-border);
  background: var(--qb-surface);
  flex: none;
  transition: opacity 120ms ease, border-color 120ms ease;
}
.manager-row.is-dragging {
  opacity: 0.45;
  border-style: dashed;
  border-color: var(--qb-accent);
}
.manager-row.drop-before::before,
.manager-row.drop-after::after {
  content: "";
  position: absolute;
  left: 6px;
  right: 6px;
  height: 2px;
  border-radius: 2px;
  background: var(--qb-accent);
  pointer-events: none;
}
.manager-row.drop-before::before {
  top: -5px;
}
.manager-row.drop-after::after {
  bottom: -5px;
}
.drag-handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 32px;
  border-radius: 6px;
  color: var(--qb-muted);
  cursor: grab;
  flex: none;
  touch-action: none;
  transition: background-color 120ms ease, color 120ms ease;
}
.drag-handle:hover {
  background: var(--qb-hover);
  color: var(--qb-fg);
}
.drag-handle.is-disabled {
  opacity: 0.35;
  cursor: default;
  pointer-events: none;
}
.drag-handle svg {
  width: 14px;
  height: 14px;
  fill: currentColor;
}
.manager-row-text {
  flex: 1 1 auto;
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.45;
  font-size: 13px;
}
.manager-row-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
`;

  const ICON_PROMPT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.2A1.7 1.7 0 0 1 4.2 2.5h7.6a1.7 1.7 0 0 1 1.7 1.7v5.6a1.7 1.7 0 0 1-1.7 1.7H6.8L3.7 13.8v-2.3h-.05A1.65 1.65 0 0 1 2.5 9.8V4.2Z"/><path d="M5.4 5.9h5.2M5.4 8.3h3.5"/></svg>';
  const ICON_SLIDERS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h3M9.5 4.5h4M5.5 4.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0ZM2.5 11.5h6M12.5 11.5h1M8.5 11.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0Z"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
  const ICON_GRIP = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.5" cy="4" r="1.15"/><circle cx="10.5" cy="4" r="1.15"/><circle cx="5.5" cy="8" r="1.15"/><circle cx="10.5" cy="8" r="1.15"/><circle cx="5.5" cy="12" r="1.15"/><circle cx="10.5" cy="12" r="1.15"/></svg>';

  let disposed = false;
  let node = null;
  let shadow = null;
  let composer = null;
  let savedSelection = null;
  let popoverOpen = false;
  let managerOpen = false;
  let layoutRaf = null;
  let mutationObserver = null;
  let themeObserver = null;
  let pollTimer = null;
  let activeDragCleanup = null;

  function cancelActiveDrag() {
    if (activeDragCleanup) {
      const cleanup = activeDragCleanup;
      activeDragCleanup = null;
      cleanup();
    }
  }

  const state = {
    loading: false,
    saving: false,
    loaded: false,
    version: 0,
    customized: false,
    prompts: makeSeedPrompts(),
    error: '',
    insertError: '',
    conflict: false,
    // 管理弹窗编辑状态
    editingMode: null, // 'add' | 'edit' | null
    editingId: null,
    draftText: '',
    draftError: '',
    confirmDeleteId: null,
    confirmDiscard: false,
  };

  const isVisible = el => Boolean(
    el
    && el.isConnected
    && !el.closest('[hidden],[inert]')
    && el.getClientRects().length > 0
    && getComputedStyle(el).visibility !== 'hidden',
  );

  function composerLayoutValid(pair) {
    const { editor, row, branch } = pair;
    if (!row?.parentElement || !branch) return false;
    const rowStyle = getComputedStyle(row);
    if (!['flex', 'inline-flex'].includes(rowStyle.display)
      || rowStyle.flexDirection !== 'row'
      || ['absolute', 'fixed'].includes(rowStyle.position)
      || row.closest('header,[role="banner"]')) {
      return false;
    }
    if (['absolute', 'fixed'].includes(getComputedStyle(branch).position)) return false;
    const r = row.getBoundingClientRect();
    const e = editor.getBoundingClientRect();
    const p = row.parentElement.getBoundingClientRect();
    const gap = Math.max(0, r.top - e.bottom, e.top - r.bottom);
    const overlap = Math.min(r.bottom, e.bottom) - Math.max(r.top, e.top);
    return r.width > 0
      && r.height > 0
      && e.width > 0
      && e.height > 0
      && gap <= 48
      && overlap <= 2
      && Math.min(r.right, e.right) > Math.max(r.left, e.left)
      && p.height <= e.height + r.height + 96;
  }

  function findComposer() {
    const semanticEditors = Array.from(
      document.querySelectorAll('[role="combobox"][contenteditable="true"],[role="textbox"][contenteditable="true"]'),
    ).filter(isVisible);
    const editors = Array.from(new Set([
      ...semanticEditors,
      ...Array.from(document.querySelectorAll('[aria-label="Message input"]')).filter(isVisible),
    ]));

    const stableModels = Array.from(document.querySelectorAll('[data-testid="model-selector-trigger"]')).filter(isVisible);
    const models = stableModels.length
      ? stableModels
      : Array.from(document.querySelectorAll('button[role="combobox"][aria-haspopup],button[aria-label^="Select model"]')).filter(isVisible);

    const pairs = [];
    const ownsEditor = (el, ed) => el.closest('[data-testid="agent-input-box"]') === ed.closest('[data-testid="agent-input-box"]');

    for (const model of models) {
      for (const editor of editors) {
        if (!ownsEditor(model, editor)) continue;
        let row = model.parentElement;
        let distance = 1;
        while (
          row?.parentElement
          && !row.parentElement.contains(editor)
          && row.parentElement !== document.body
          && row.parentElement !== document.documentElement
        ) {
          row = row.parentElement;
          distance++;
        }
        if (
          !row
          || row === document.body
          || row.contains(editor)
          || !row.parentElement?.contains(editor)
          || [document.body, document.documentElement].includes(row.parentElement)
        ) {
          continue;
        }
        for (let el = editor; el && el !== row.parentElement; el = el.parentElement) distance++;
        let branch = model;
        while (branch.parentElement !== row) branch = branch.parentElement;
        const pair = {
          editor,
          model,
          row,
          branch,
          box: editor.closest('[data-testid="agent-input-box"]'),
          distance,
        };
        if (composerLayoutValid(pair)) pairs.push(pair);
      }
    }

    // 兼容无模型选择器的子代理输入框。
    for (const editor of editors) {
      const box = editor.closest('[data-testid="agent-input-box"]');
      if (!box || !isVisible(box)) continue;
      const owned = el => el.closest('[data-testid="agent-input-box"]') === box;
      const activeEditors = Array.from(box.querySelectorAll('[contenteditable="true"]')).filter(el => owned(el) && isVisible(el));
      if (!activeEditors.includes(editor) || activeEditors.length !== 1) continue;
      if (Array.from(box.querySelectorAll('[data-testid="model-selector-trigger"]')).some(el => owned(el) && isVisible(el))) continue;
      const controls = Array.from(
        box.querySelectorAll('[data-testid="send-button"],[data-tooltip-id*="send-button"],[data-testid="stop-button"],[data-testid="cancel-button"]'),
      ).filter(el => owned(el) && isVisible(el));
      for (const send of controls) {
        let row = send.parentElement;
        let distance = 1;
        while (row?.parentElement && row.parentElement !== box && !row.parentElement.contains(editor)) {
          row = row.parentElement;
          distance++;
        }
        if (!row || row.contains(editor) || !row.parentElement?.contains(editor) || !box.contains(row)) continue;
        const firstChild = row.firstElementChild;
        if (!firstChild || firstChild.contains(send)) continue;
        for (let el = editor; el && el !== row.parentElement; el = el.parentElement) distance++;
        const pair = { editor, model: null, row, branch: firstChild, box, distance };
        if (composerLayoutValid(pair) && !pairs.some(p => p.editor === editor && p.row === row)) {
          pairs.push(pair);
        }
      }
    }

    pairs.sort((a, b) => a.distance - b.distance);
    if (!pairs.length) return null;
    const focused = pairs.filter(p => p.editor === document.activeElement || p.editor.contains(document.activeElement));
    if (focused.length === 1) return focused[0];
    const retained = pairs.filter(p => p.branch === composer?.branch && p.editor === composer?.editor);
    if (retained.length === 1) return retained[0];
    return pairs[0];
  }

  function resolveAnchorAfter(row, branch) {
    const pulseBar = row.querySelector(`:scope > #${PULSE_ID}`);
    return pulseBar || branch;
  }

  function captureEditorSelection() {
    const editor = composer?.editor;
    if (!editor || !editor.isConnected) {
      savedSelection = null;
      return;
    }
    if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
      savedSelection = {
        kind: 'input',
        editor,
        start: editor.selectionStart ?? editor.value.length,
        end: editor.selectionEnd ?? editor.value.length,
      };
      return;
    }
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (editor.contains(range.startContainer) && editor.contains(range.endContainer)) {
        savedSelection = { kind: 'range', editor, range: range.cloneRange() };
        return;
      }
    }
    savedSelection = { kind: 'end', editor };
  }

  function moveCaretToEnd(editor) {
    const sel = window.getSelection();
    if (!sel) return null;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    return range;
  }

  function insertTextIntoComposer(text) {
    const editor = composer?.editor;
    if (!editor || !editor.isConnected || !isVisible(editor)) return false;

    if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
      if (editor.disabled || editor.readOnly) return false;
      editor.focus({ preventScroll: true });
      const start = savedSelection?.kind === 'input' && savedSelection.editor === editor
        ? savedSelection.start
        : (editor.selectionStart ?? editor.value.length);
      const end = savedSelection?.kind === 'input' && savedSelection.editor === editor
        ? savedSelection.end
        : (editor.selectionEnd ?? editor.value.length);
      const nextCursor = start + text.length;
      if (typeof editor.setRangeText === 'function') {
        editor.setRangeText(text, start, end, 'end');
      } else {
        editor.value = `${editor.value.slice(0, start)}${text}${editor.value.slice(end)}`;
        editor.setSelectionRange?.(nextCursor, nextCursor);
      }
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return true;
    }

    if (editor.getAttribute('contenteditable') === 'false') return false;
    editor.focus({ preventScroll: true });

    const sel = window.getSelection();
    if (!sel) return false;

    let range = null;
    if (
      savedSelection?.kind === 'range'
      && savedSelection.editor === editor
      && savedSelection.range.startContainer.isConnected
      && editor.contains(savedSelection.range.startContainer)
      && savedSelection.range.endContainer.isConnected
      && editor.contains(savedSelection.range.endContainer)
    ) {
      range = savedSelection.range.cloneRange();
      sel.removeAllRanges();
      sel.addRange(range);
    } else if (sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).startContainer)) {
      range = sel.getRangeAt(0);
    } else {
      range = moveCaretToEnd(editor);
    }

    const beforeText = editor.textContent || '';
    let inserted = false;
    let handledByEditor = false;
    const isEditorTarget = event => event.target === editor || (event.target instanceof Node && editor.contains(event.target));
    const onBeforeInput = event => {
      if (isEditorTarget(event) && event.defaultPrevented) {
        handledByEditor = true;
      }
    };
    const onInput = event => {
      if (isEditorTarget(event)) {
        handledByEditor = true;
      }
    };
    editor.addEventListener('beforeinput', onBeforeInput);
    window.addEventListener('beforeinput', onBeforeInput);
    editor.addEventListener('input', onInput);
    window.addEventListener('input', onInput);
    try {
      inserted = document.execCommand('insertText', false, text);
    } catch {
      inserted = false;
    } finally {
      editor.removeEventListener('beforeinput', onBeforeInput);
      window.removeEventListener('beforeinput', onBeforeInput);
      editor.removeEventListener('input', onInput);
      window.removeEventListener('input', onInput);
    }

    const textChanged = (editor.textContent || '') !== beforeText;
    if (handledByEditor || textChanged) {
      inserted = true;
    } else {
      // 降级：手动在选区插入文本节点并派发 input 事件，兼容不响应 execCommand 的编辑器。
      try {
        const beforeEvent = new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        });
        const allowDefault = editor.dispatchEvent(beforeEvent);
        if (allowDefault && range) {
          range.deleteContents();
          const textNode = document.createTextNode(text);
          range.insertNode(textNode);
          range.setStartAfter(textNode);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          editor.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: text,
          }));
        }
        inserted = true;
      } catch {
        return false;
      }
    }

    editor.focus({ preventScroll: true });
    return inserted;
  }

  function applyTheme() {
    if (!node) return;
    const theme = resolveHostTheme(node);
    if (node.getAttribute('data-theme') !== theme) {
      node.setAttribute('data-theme', theme);
    }
  }

  function positionPopover() {
    if (!popoverOpen || !shadow) return;
    const trigger = shadow.getElementById('qb-trigger');
    const pop = shadow.getElementById('qb-popover');
    if (!trigger || !pop) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(312, window.innerWidth - 24);
    pop.style.width = `${width}px`;
    const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.right - width));
    pop.style.left = `${left}px`;

    const popHeight = pop.offsetHeight || 240;
    const roomAbove = rect.top - 16;
    const roomBelow = window.innerHeight - rect.bottom - 16;
    const placeAbove = popHeight <= roomAbove || roomAbove >= roomBelow;
    const top = placeAbove
      ? Math.max(12, rect.top - popHeight - 8)
      : Math.min(window.innerHeight - popHeight - 12, rect.bottom + 8);
    pop.style.top = `${top}px`;
  }

  function closePopover() {
    if (!popoverOpen) return;
    popoverOpen = false;
    state.insertError = '';
    const pop = shadow?.getElementById('qb-popover');
    const trigger = shadow?.getElementById('qb-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (pop) {
      if (pop.matches(':popover-open')) {
        try { pop.hidePopover(); } catch {}
      }
      pop.hidden = true;
    }
  }

  function openPopover({ focusFirst = false } = {}) {
    if (disposed || !shadow) return;
    popoverOpen = true;
    state.insertError = '';
    const pop = shadow.getElementById('qb-popover');
    const trigger = shadow.getElementById('qb-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    if (pop) {
      pop.hidden = false;
      if (!pop.matches(':popover-open')) {
        try { pop.showPopover(); } catch {}
      }
    }
    renderPopover();
    positionPopover();
    void loadPrompts();
    if (focusFirst) {
      requestAnimationFrame(() => {
        shadow?.querySelector('.prompt-item')?.focus();
      });
    }
  }

  function isEditingDirty() {
    if (!state.editingMode) return false;
    if (state.editingMode === 'add') return state.draftText.trim().length > 0;
    const target = state.prompts.find(item => item.id === state.editingId);
    return target ? target.text !== state.draftText : state.draftText.trim().length > 0;
  }

  function openManager() {
    closePopover();
    managerOpen = true;
    state.editingMode = null;
    state.editingId = null;
    state.draftText = '';
    state.draftError = '';
    state.confirmDeleteId = null;
    state.confirmDiscard = false;
    const modal = shadow?.getElementById('qb-modal');
    if (modal) {
      modal.hidden = false;
      if (!modal.matches(':popover-open')) {
        try { modal.showPopover(); } catch {}
      }
    }
    renderManager();
    shadow?.querySelector('.modal-card')?.focus({ preventScroll: true });
    if (!state.loaded) void loadPrompts();
  }

  function requestCloseManager() {
    if (isEditingDirty()) {
      state.confirmDiscard = true;
      renderManager();
      return;
    }
    closeManagerImmediate();
  }

  function closeManagerImmediate() {
    cancelActiveDrag();
    managerOpen = false;
    state.editingMode = null;
    state.editingId = null;
    state.draftText = '';
    state.draftError = '';
    state.confirmDeleteId = null;
    state.confirmDiscard = false;
    const modal = shadow?.getElementById('qb-modal');
    if (modal) {
      if (modal.matches(':popover-open')) {
        try { modal.hidePopover(); } catch {}
      }
      modal.hidden = true;
    }
  }

  async function loadPrompts() {
    if (!window.agQuickbarHost || state.loading) return;
    state.loading = true;
    state.error = '';
    renderAll();
    try {
      const data = await window.agQuickbarHost.getPrompts();
      state.version = Number.isSafeInteger(data?.version) ? data.version : 0;
      state.customized = data?.customized === true;
      state.prompts = state.customized
        ? (Array.isArray(data?.prompts) ? data.prompts : [])
        : makeSeedPrompts();
      state.loaded = true;
      state.conflict = false;
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
    } finally {
      state.loading = false;
      renderAll();
    }
  }

  async function persistPrompts(nextPrompts) {
    if (!window.agQuickbarHost || state.saving) return false;
    state.saving = true;
    state.error = '';
    state.conflict = false;
    renderManager();
    try {
      const res = await window.agQuickbarHost.savePrompts({
        prompts: nextPrompts,
        expectedVersion: state.version,
      });
      if (res?.conflict) {
        state.conflict = true;
        state.version = Number.isSafeInteger(res.version) ? res.version : state.version;
        state.customized = res.customized === true;
        state.prompts = state.customized ? (res.prompts || []) : makeSeedPrompts();
        return false;
      }
      state.version = Number.isSafeInteger(res?.version) ? res.version : state.version + 1;
      state.customized = true;
      state.prompts = Array.isArray(res?.prompts) ? res.prompts : nextPrompts;
      state.loaded = true;
      return true;
    } catch (error) {
      state.error = t('managerSaveFailed', { message: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function renderPopover() {
    if (!shadow || !popoverOpen) return;
    const body = shadow.getElementById('qb-pop-body');
    if (!body) return;
    body.replaceChildren();

    if (state.loading && !state.loaded) {
      const el = document.createElement('div');
      el.className = 'pop-status';
      el.textContent = t('promptsLoading');
      body.append(el);
      positionPopover();
      return;
    }

    if (state.error && !state.loaded) {
      const wrap = document.createElement('div');
      wrap.className = 'pop-status';
      const msg = document.createElement('div');
      msg.textContent = t('managerLoadFailed', { message: state.error });
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-sm';
      retry.style.marginTop = '8px';
      retry.textContent = t('promptsRetry');
      retry.addEventListener('click', () => { void loadPrompts(); });
      wrap.append(msg, retry);
      body.append(wrap);
      positionPopover();
      return;
    }

    if (!state.prompts.length) {
      const empty = document.createElement('div');
      empty.className = 'pop-empty';
      const title = document.createElement('div');
      title.className = 'pop-empty-title';
      title.textContent = t('promptsEmpty');
      const hint = document.createElement('div');
      hint.textContent = t('promptsEmptyHint');
      empty.append(title, hint);
      body.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'prompt-list';
      list.setAttribute('role', 'listbox');
      state.prompts.forEach((item, index) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'prompt-item';
        btn.setAttribute('role', 'option');
        btn.title = item.text;
        const span = document.createElement('span');
        span.className = 'prompt-item-text';
        span.textContent = item.text;
        btn.append(span);

        btn.addEventListener('click', () => {
          closePopover();
          const ok = insertTextIntoComposer(item.text);
          if (!ok) {
            state.insertError = t('promptsInsertFailed');
            openPopover();
          }
        });

        btn.addEventListener('keydown', event => {
          const items = Array.from(list.querySelectorAll('.prompt-item'));
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            items[(index + 1) % items.length]?.focus();
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            items[(index - 1 + items.length) % items.length]?.focus();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            closePopover();
            shadow?.getElementById('qb-trigger')?.focus();
          }
        });

        list.append(btn);
      });
      body.append(list);
    }

    if (state.insertError) {
      const err = document.createElement('div');
      err.className = 'pop-error';
      err.textContent = state.insertError;
      body.append(err);
    }

    positionPopover();
  }

  function renderManager() {
    if (!shadow || !managerOpen) return;
    const body = shadow.getElementById('qb-modal-body');
    if (!body) return;
    const prevTextarea = shadow.getElementById('qb-editor-textarea');
    const restoreEditorFocus = Boolean(prevTextarea && shadow.activeElement === prevTextarea);
    const prevSelStart = restoreEditorFocus ? prevTextarea.selectionStart : null;
    const prevSelEnd = restoreEditorFocus ? prevTextarea.selectionEnd : null;
    body.replaceChildren();

    if (state.confirmDiscard) {
      const banner = document.createElement('div');
      banner.className = 'banner';
      const msg = document.createElement('span');
      msg.textContent = t('managerDiscard');
      const actions = document.createElement('div');
      actions.className = 'banner-actions';
      const keepBtn = document.createElement('button');
      keepBtn.type = 'button';
      keepBtn.className = 'btn btn-sm';
      keepBtn.textContent = t('managerKeepEditing');
      keepBtn.addEventListener('click', () => {
        state.confirmDiscard = false;
        renderManager();
      });
      const discardBtn = document.createElement('button');
      discardBtn.type = 'button';
      discardBtn.className = 'btn btn-sm btn-danger';
      discardBtn.textContent = t('managerDiscardConfirm');
      discardBtn.addEventListener('click', () => { closeManagerImmediate(); });
      actions.append(keepBtn, discardBtn);
      banner.append(msg, actions);
      body.append(banner);
    }

    if (state.conflict) {
      const banner = document.createElement('div');
      banner.className = 'banner';
      const msg = document.createElement('span');
      msg.textContent = t('managerConflict');
      const reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'btn btn-sm';
      reloadBtn.textContent = t('managerReload');
      reloadBtn.addEventListener('click', () => { void loadPrompts(); });
      banner.append(msg, reloadBtn);
      body.append(banner);
    } else if (state.error) {
      const banner = document.createElement('div');
      banner.className = 'banner';
      const msg = document.createElement('span');
      msg.textContent = state.error;
      banner.append(msg);
      body.append(banner);
    }

    if (!state.editingMode) {
      const topRow = document.createElement('div');
      topRow.className = 'toolbar-row';
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-primary';
      addBtn.disabled = state.saving;
      addBtn.textContent = t('managerAdd');
      addBtn.addEventListener('click', () => {
        state.editingMode = 'add';
        state.editingId = null;
        state.draftText = '';
        state.draftError = '';
        state.confirmDeleteId = null;
        state.confirmDiscard = false;
        renderManager();
        shadow?.getElementById('qb-editor-textarea')?.focus();
      });
      topRow.append(addBtn);
      body.append(topRow);
    } else {
      const box = document.createElement('div');
      box.className = 'editor-box';
      const labelRow = document.createElement('div');
      labelRow.className = 'editor-label';
      const label = document.createElement('span');
      label.textContent = t('managerTextLabel');
      const counter = document.createElement('span');
      counter.textContent = `${state.draftText.length} / ${MAX_TEXT_LENGTH}`;
      labelRow.append(label, counter);

      const textarea = document.createElement('textarea');
      textarea.id = 'qb-editor-textarea';
      textarea.className = 'editor-textarea';
      textarea.placeholder = t('managerTextPlaceholder');
      textarea.value = state.draftText;
      textarea.disabled = state.saving;
      const syncTextareaValue = () => {
        state.draftText = textarea.value;
        state.draftError = '';
        counter.textContent = `${state.draftText.length} / ${MAX_TEXT_LENGTH}`;
      };
      textarea.addEventListener('input', syncTextareaValue);
      textarea.addEventListener('paste', event => {
        event.stopPropagation();
        const pasted = event.clipboardData?.getData('text/plain');
        if (typeof pasted === 'string') {
          event.preventDefault();
          const start = textarea.selectionStart ?? textarea.value.length;
          const end = textarea.selectionEnd ?? textarea.value.length;
          if (typeof textarea.setRangeText === 'function') {
            textarea.setRangeText(pasted, start, end, 'end');
          } else {
            textarea.value = `${textarea.value.slice(0, start)}${pasted}${textarea.value.slice(end)}`;
            const pos = start + pasted.length;
            textarea.setSelectionRange?.(pos, pos);
          }
          syncTextareaValue();
        }
      });

      const actions = document.createElement('div');
      actions.className = 'editor-actions';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.disabled = state.saving;
      cancelBtn.textContent = t('managerCancel');
      cancelBtn.addEventListener('click', () => {
        state.editingMode = null;
        state.editingId = null;
        state.draftText = '';
        state.draftError = '';
        state.confirmDiscard = false;
        renderManager();
      });

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary';
      saveBtn.disabled = state.saving;
      saveBtn.textContent = t('managerSave');
      saveBtn.addEventListener('click', async () => {
        const text = state.draftText;
        if (!text.trim()) {
          state.draftError = t('managerRequired');
          renderManager();
          return;
        }
        if (text.length > MAX_TEXT_LENGTH) {
          state.draftError = t('managerTooLong');
          renderManager();
          return;
        }

        const nextList = state.editingMode === 'add'
          ? [...state.prompts, { id: `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, text }]
          : state.prompts.map(item => (item.id === state.editingId ? { ...item, text } : item));

        const saved = await persistPrompts(nextList);
        if (saved) {
          state.editingMode = null;
          state.editingId = null;
          state.draftText = '';
          state.draftError = '';
          state.confirmDiscard = false;
          renderManager();
        }
      });

      actions.append(cancelBtn, saveBtn);
      box.append(labelRow, textarea);
      if (state.draftError) {
        const err = document.createElement('div');
        err.className = 'pop-error';
        err.style.marginTop = '0';
        err.textContent = state.draftError;
        box.append(err);
      }
      box.append(actions);
      body.append(box);
    }

    if (!state.prompts.length) {
      const empty = document.createElement('div');
      empty.className = 'pop-status';
      empty.textContent = t('managerEmpty');
      body.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'manager-list';
      const canDrag = !state.saving && state.prompts.length > 1;
      const startRowDrag = (fromIndex, rowEl, downEvent) => {
        if (!canDrag || downEvent.button !== 0) return;
        downEvent.preventDefault();
        downEvent.stopPropagation();
        cancelActiveDrag();

        const startY = downEvent.clientY;
        let dragging = false;
        let insertIndex = fromIndex;

        const clearIndicators = () => {
          for (const el of list.querySelectorAll('.manager-row')) {
            el.classList.remove('is-dragging', 'drop-before', 'drop-after');
          }
          body.classList.remove('is-reordering');
        };

        const updateDropTarget = clientY => {
          // 靠近弹窗主体上下边缘时辅助滚动。
          const bodyRect = body.getBoundingClientRect();
          if (clientY < bodyRect.top + 28) body.scrollTop -= 8;
          else if (clientY > bodyRect.bottom - 28) body.scrollTop += 8;

          const rows = Array.from(list.querySelectorAll('.manager-row'));
          for (const el of rows) el.classList.remove('drop-before', 'drop-after');

          let nextIndex = rows.length;
          for (let i = 0; i < rows.length; i++) {
            const rect = rows[i].getBoundingClientRect();
            if (clientY < rect.top + rect.height / 2) {
              nextIndex = i;
              break;
            }
          }
          insertIndex = nextIndex;
          if (nextIndex < rows.length) {
            rows[nextIndex].classList.add('drop-before');
          } else if (rows.length > 0) {
            rows[rows.length - 1].classList.add('drop-after');
          }
        };

        const onMove = moveEvent => {
          moveEvent.stopPropagation();
          if (!dragging) {
            if (Math.abs(moveEvent.clientY - startY) < 4) return;
            dragging = true;
            rowEl.classList.add('is-dragging');
            body.classList.add('is-reordering');
          }
          moveEvent.preventDefault();
          updateDropTarget(moveEvent.clientY);
        };

        const finish = commit => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          window.removeEventListener('pointercancel', onCancel, true);
          clearIndicators();
          activeDragCleanup = null;
          if (!commit || !dragging) return;

          const targetIndex = insertIndex > fromIndex ? insertIndex - 1 : insertIndex;
          if (targetIndex === fromIndex || targetIndex < 0 || targetIndex >= state.prompts.length) return;
          const nextList = state.prompts.slice();
          const [moved] = nextList.splice(fromIndex, 1);
          nextList.splice(targetIndex, 0, moved);
          void persistPrompts(nextList);
        };

        const onUp = upEvent => {
          upEvent.stopPropagation();
          finish(true);
        };
        const onCancel = cancelEvent => {
          cancelEvent.stopPropagation();
          finish(false);
        };

        activeDragCleanup = () => finish(false);
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
      };

      state.prompts.forEach((item, index) => {
        const row = document.createElement('div');
        row.className = 'manager-row';

        const handle = document.createElement('span');
        handle.className = `drag-handle${canDrag ? '' : ' is-disabled'}`;
        handle.setAttribute('role', 'button');
        handle.setAttribute('aria-label', t('managerDragHandle'));
        handle.title = t('managerDragHandle');
        handle.innerHTML = ICON_GRIP;
        handle.addEventListener('pointerdown', event => startRowDrag(index, row, event));

        const textEl = document.createElement('div');
        textEl.className = 'manager-row-text';
        textEl.textContent = item.text;
        textEl.title = item.text;

        const actions = document.createElement('div');
        actions.className = 'manager-row-actions';

        if (state.confirmDeleteId === item.id) {
          const confirmBtn = document.createElement('button');
          confirmBtn.type = 'button';
          confirmBtn.className = 'btn btn-sm btn-danger';
          confirmBtn.disabled = state.saving;
          confirmBtn.textContent = t('managerConfirmDelete');
          confirmBtn.addEventListener('click', async () => {
            const nextList = state.prompts.filter(entry => entry.id !== item.id);
            const saved = await persistPrompts(nextList);
            if (saved) {
              state.confirmDeleteId = null;
              renderManager();
            }
          });
          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'btn btn-sm';
          cancelBtn.disabled = state.saving;
          cancelBtn.textContent = t('managerCancel');
          cancelBtn.addEventListener('click', () => {
            state.confirmDeleteId = null;
            renderManager();
          });
          actions.append(confirmBtn, cancelBtn);
        } else {
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'btn btn-sm';
          editBtn.disabled = state.saving;
          editBtn.textContent = t('managerEdit');
          editBtn.addEventListener('click', () => {
            state.editingMode = 'edit';
            state.editingId = item.id;
            state.draftText = item.text;
            state.draftError = '';
            state.confirmDeleteId = null;
            state.confirmDiscard = false;
            renderManager();
            shadow?.getElementById('qb-editor-textarea')?.focus();
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-sm';
          delBtn.disabled = state.saving;
          delBtn.textContent = t('managerDelete');
          delBtn.addEventListener('click', () => {
            state.confirmDeleteId = item.id;
            renderManager();
          });
          actions.append(editBtn, delBtn);
        }

        row.append(handle, textEl, actions);
        list.append(row);
      });
      body.append(list);
    }

    if (restoreEditorFocus) {
      const nextTextarea = shadow.getElementById('qb-editor-textarea');
      if (nextTextarea) {
        nextTextarea.focus({ preventScroll: true });
        if (typeof prevSelStart === 'number' && typeof prevSelEnd === 'number') {
          nextTextarea.setSelectionRange?.(prevSelStart, prevSelEnd);
        }
      }
    }
  }

  function renderAll() {
    renderPopover();
    renderManager();
  }

  function createWidgetNode() {
    const el = document.createElement('div');
    el.id = ROOT_ID;
    el.style.cssText = 'display:inline-flex;align-items:center;flex:0 0 auto;height:28px;margin:0 2px;position:relative;';
    const root = el.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${STYLES}</style>
      <button id="qb-trigger" class="trigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="${t('toolbarLabel')}" title="${t('toolbarLabel')}">${ICON_PROMPT}</button>
      <div id="qb-popover" class="popover" popover="manual" hidden>
        <div class="pop-header">
          <span class="pop-title">${t('promptsTitle')}</span>
          <button id="qb-manage-btn" class="icon-btn" type="button" aria-label="${t('promptsManage')}" title="${t('promptsManage')}">${ICON_SLIDERS}</button>
        </div>
        <div id="qb-pop-body"></div>
      </div>
      <div id="qb-modal" class="modal-layer" popover="manual" hidden>
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${t('managerTitle')}" tabindex="-1">
          <div class="modal-header">
            <div>
              <h2 class="modal-title">${t('managerTitle')}</h2>
              <p class="modal-subtitle">${t('managerSubtitle')}</p>
            </div>
            <button id="qb-modal-close" class="icon-btn" type="button" aria-label="${t('managerClose')}" title="${t('managerClose')}">${ICON_CLOSE}</button>
          </div>
          <div id="qb-modal-body" class="modal-body"></div>
        </div>
      </div>`;

    const trigger = root.getElementById('qb-trigger');
    trigger.addEventListener('pointerdown', event => {
      event.preventDefault();
      captureEditorSelection();
    });
    trigger.addEventListener('click', event => {
      if (popoverOpen) {
        closePopover();
      } else {
        openPopover({ focusFirst: event.detail === 0 });
      }
    });

    root.getElementById('qb-manage-btn').addEventListener('click', () => {
      openManager();
    });

    root.getElementById('qb-modal-close').addEventListener('click', () => {
      requestCloseManager();
    });

    const modalLayer = root.getElementById('qb-modal');
    modalLayer.addEventListener('click', event => {
      if (event.target === modalLayer) requestCloseManager();
    });

    // 阻止弹窗内的键盘、剪贴板与焦点事件冒泡到主对话输入框容器，防止宿主抢占焦点或截获粘贴。
    const stopBubble = event => { event.stopPropagation(); };
    for (const evt of [
      'keydown', 'keyup', 'keypress',
      'paste', 'copy', 'cut',
      'beforeinput', 'input',
      'compositionstart', 'compositionupdate', 'compositionend',
      'pointerdown', 'mousedown', 'mouseup', 'click',
      'focusin', 'focusout',
    ]) {
      modalLayer.addEventListener(evt, stopBubble);
    }
    const popoverEl = root.getElementById('qb-popover');
    for (const evt of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'click']) {
      popoverEl.addEventListener(evt, stopBubble);
    }

    return { el, root };
  }

  function mount() {
    if (disposed) return;

    // 清理可能残留的旧节点。
    for (const orphan of document.querySelectorAll(`#${ROOT_ID}`)) {
      if (orphan !== node) orphan.remove();
    }

    const found = findComposer();
    if (!found) {
      composer = null;
      closePopover();
      if (node && !managerOpen) {
        node.remove();
      }
      return;
    }

    composer = found;
    const { row, branch } = found;
    const anchorAfter = resolveAnchorAfter(row, branch);

    if (!node) {
      const created = createWidgetNode();
      node = created.el;
      shadow = created.root;
    }

    if (node.parentElement !== row || node.previousElementSibling !== anchorAfter) {
      row.insertBefore(node, anchorAfter.nextSibling);
    }

    applyTheme();
    if (popoverOpen) positionPopover();
  }

  function scheduleMount() {
    if (disposed || layoutRaf !== null) return;
    layoutRaf = requestAnimationFrame(() => {
      layoutRaf = null;
      mount();
    });
  }

  const onDocPointerDown = event => {
    if (!popoverOpen || !node) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (!path.includes(node)) closePopover();
  };

  const onDocFocusIn = event => {
    if (!managerOpen || !shadow) return;
    const modal = shadow.getElementById('qb-modal');
    if (!modal) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (!path.includes(modal)) {
      const target = shadow.getElementById('qb-editor-textarea') || shadow.querySelector('.modal-card');
      target?.focus({ preventScroll: true });
    }
  };

  const onDocKeyDown = event => {
    if (event.key !== 'Escape') return;
    if (activeDragCleanup) {
      event.preventDefault();
      event.stopPropagation();
      cancelActiveDrag();
      return;
    }
    if (managerOpen) {
      event.preventDefault();
      event.stopPropagation();
      requestCloseManager();
    } else if (popoverOpen) {
      event.preventDefault();
      event.stopPropagation();
      closePopover();
      shadow?.getElementById('qb-trigger')?.focus();
    }
  };

  const onWindowResize = () => {
    if (popoverOpen) positionPopover();
  };

  const onColorSchemeChange = () => applyTheme();

  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('focusin', onDocFocusIn, true);
  document.addEventListener('keydown', onDocKeyDown, true);
  window.addEventListener('resize', onWindowResize, { passive: true });
  window.addEventListener('scroll', onWindowResize, { passive: true, capture: true });
  colorMedia.addEventListener?.('change', onColorSchemeChange);

  mutationObserver = new MutationObserver(() => {
    scheduleMount();
  });
  mutationObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });

  themeObserver = new MutationObserver(() => applyTheme());
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode'] });
  if (document.body) {
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode'] });
  }

  pollTimer = setInterval(() => {
    mount();
  }, 1200);

  window.__agQuickbarSync = () => {
    if (!disposed) void loadPrompts();
  };

  window.__agQuickbarDispose = () => {
    cancelActiveDrag();
    disposed = true;
    if (layoutRaf !== null) cancelAnimationFrame(layoutRaf);
    clearInterval(pollTimer);
    mutationObserver?.disconnect();
    themeObserver?.disconnect();
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('focusin', onDocFocusIn, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    window.removeEventListener('resize', onWindowResize, { passive: true });
    window.removeEventListener('scroll', onWindowResize, { passive: true, capture: true });
    colorMedia.removeEventListener?.('change', onColorSchemeChange);
    closePopover();
    closeManagerImmediate();
    node?.remove();
    node = null;
    shadow = null;
    composer = null;
    delete window.__agQuickbarInstalled;
    delete window.__agQuickbarSync;
    delete window.__agQuickbarDispose;
  };

  mount();
  void loadPrompts();
};
