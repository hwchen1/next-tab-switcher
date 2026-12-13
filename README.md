# Next Tab Switcher

> 告别 Chrome 全屏隐藏导航栏后 `Ctrl + Tab` 盲切：按住 `Ctrl` 切换标签时居中展示固定纵向横条列表，松开即收起，手动鼠标点击绝不误弹。

[![Download Extension](https://img.shields.io/badge/下载插件-next--tab--switcher--v1.0.0.zip-14B8A6?style=for-the-badge)](https://github.com/hwchen1/next-tab-switcher/releases/latest/download/next-tab-switcher-v1.0.0.zip)

## ✨ 主要特性

- **支持 `Ctrl + Tab` 最近使用来回切（MRU 模式，可开关）**：开启后单按 `Ctrl + Tab` 切上一个网页，再按一次直接跳回原网页；按住 `Ctrl` 连按 `Tab` 沿冻结的 MRU 历史往下选，松开即确认。关闭即可切回固定顺序模式。
- **仅快捷键触发，零打扰**：只在按住 `Ctrl` 使用 `Ctrl + Tab` / `Ctrl + Shift + Tab`（或 `Option + Q` 切换弹窗）时显示，手动点击标签、开新标签、关闭标签绝不误弹。
- **按住 `Ctrl` 常驻，松开即隐藏**：跨标签与跨 iframe 实时同步 `Ctrl` 状态，思考切换时不提前消失，松开 `Ctrl` 立刻收起。
- **固定纵向横条，完整显示标题**：按 Chrome 标签栏固定顺序从上到下排列，每按一次 `Ctrl + Tab` 高亮向下循环一行（卡片位置绝不跳动），完整显示网页标题、网站图标、Chrome 分组胶囊与域名。
- **Chrome 原生 GM3 白天 / 黑夜主题**：自动跟随系统与 Chrome 明暗切换，也支持在插件弹窗或 `Option + Q` 窗口右上角手动切换 `跟随系统` / `白天主题` / `黑夜主题`。
- **附加居中搜索切换器（`Option + Q`）**：支持按标题 / 网址 / 分组关键词实时过滤，可在工具栏弹窗中切换浮窗位置（居中/顶部）与排序方式（固定顺序/最近使用）。

## 📥 下载与安装

1. 点击直接下载最新版本：**[next-tab-switcher-v1.0.0.zip](https://github.com/hwchen1/next-tab-switcher/releases/latest/download/next-tab-switcher-v1.0.0.zip)**（或前往 [Releases 页面](https://github.com/hwchen1/next-tab-switcher/releases)）
2. 解压得到 `next-tab-switcher` 文件夹
3. 在 Chrome 地址栏打开 `chrome://extensions/`
4. 打开右上角 **「开发者模式」**
5. 点击 **「加载已解压的扩展程序」**，选择解压后的文件夹（或直接拖进扩展页）

## ⌨️ 快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Ctrl + Tab` / `Ctrl + Shift + Tab` | 向下 / 向上循环切换标签（按住 `Ctrl` 期间浮窗常驻） |
| `Option + Q` / `Option + Shift + Q` | 打开居中搜索切换弹窗（可在 `chrome://extensions/shortcuts` 自定义） |
| `Esc` | 立即关闭浮窗 / 弹窗 |

> 注：受 Chrome 安全机制限制，在 `chrome://` 系统页面和应用商店页无法注入浮窗，继续按一次 `Ctrl + Tab` 切到普通网页即可恢复显示。

## 🔗 配套工具（Chrome 沉浸工作流全家桶）

- **[Arc Edge Sidebar](https://github.com/hwchen1/arc-edge-sidebar)**：左边缘悬停侧边栏 + 分组拖拽
- **[Next Tab Switcher](https://github.com/hwchen1/next-tab-switcher)**：`Ctrl + Tab` 可视化固定纵向切换列表
- **[MiniSearch (macOS App)](https://github.com/hwchen1/mini-search-mac)**：系统级全局 `⌥⌘N` 悬浮搜索/网址框（支持 `G ` 直问 Gemini）
- **[Mini Search - Gemini Helper](https://github.com/hwchen1/mini-search-gemini-helper)**：配合 MiniSearch 自动在 Gemini 填入并发送问题
