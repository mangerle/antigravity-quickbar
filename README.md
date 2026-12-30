# Antigravity Quickbar

轻量、本地优先的 Antigravity 快捷提示词插件：在对话输入框底部工具栏右侧（上下文占比右侧、模式切换左侧）添加一个快捷提示词图标按钮，支持保存、管理并将常用提示词一键插入到当前光标处。

## 核心功能

- **输入框工具栏图标按钮**：以 Shadow DOM 注入到 Antigravity 对话输入框底部工具栏（与 `antigravity-context` 和平共处，自动排在 `0%` 右侧；未安装 `antigravity-context` 时也能正常挂载）。
- **光标处插入提示词**：点选一条提示词后，直接插入到输入框当前光标位置，不覆盖已有草稿，不自动发送，插入后焦点保持在输入框。
- **内置提示词管理弹窗**：点击提示词弹窗右上角的滑杆按钮即可打开管理界面，支持添加、编辑、删除（带二次确认与未保存提醒）。首次使用自带 3 条示例提示词。
- **本地持久化与多窗口同步**：提示词保存在本地插件数据目录的 `prompts.json` 中，不联网，重启 Antigravity 后保留，多窗口自动同步。
- **主题与语言自适应**：自动跟随 Antigravity 浅色/深色主题与中英文环境。

## 环境要求

- Node.js >= 20
- 启动 Antigravity 时附带 `--remote-debugging-port=0` 参数（与 `antigravity-context` 相同，用于本地 CDP 挂载）。

## 安装方式

将本项目链接或复制到 Antigravity 插件目录：

```bash
ln -s /data/coding/web/antigravity-quickbar ~/.gemini/config/plugins/antigravity-quickbar
```

然后在 Antigravity 的 **Plugins / Customizations** 中启用 **Antigravity Quickbar**（若插件列表未立即刷新，重新加载或重启 Antigravity 即可）。

## 开发与测试

```bash
node --check sidecars/quickbar/main.mjs
node --check widget/quickbar-widget.cjs
node --test sidecars/quickbar/tests/*.test.mjs
```
