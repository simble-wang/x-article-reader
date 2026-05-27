# 🎧 X Article Reader

> 把 X (Twitter) 上的长文章变成播客，边走边听。

一个 Chrome 扩展——在 X 的文章页面自动注入「🎧 朗读文章」按钮，一键将文章内容提取并通过 TTS 引擎朗读出来。支持多种 TTS 后端切换，内置播放列表管理，真正的"稍后听"。

---

## ✨ 功能亮点

- **一键朗读** — 在 X Article 页面自动出现播放按钮，点击即听
- **稍后听** — 文章加入播放列表，攒一堆慢慢消化
- **多 TTS 引擎** — 支持 Edge TTS（免费）、阿里云通义千问 TTS、OpenAI 兼容 API，随时切换
- **播放控制** — 播放/暂停/上一段/下一段/停止/语速调节，Popup 统一操控
- **智能分段** — 长文自动按 800 字切段压包，消除"结巴"感，预加载下一段实现无缝衔接
- **暗色 UI** — 精致的 Popup 控制面板，三 Tab 切换（播放 / 设置 / 日志）

## 📸 截图

（待补充）

## 🏗️ 架构设计

```
┌─────────────────────────────────────────────────────┐
│  X Article 页面                                       │
│  ┌──────────────┐                                    │
│  │ Content Script│── 提取文章 ──▶ chrome.runtime.sendMessage │
│  │  🎧 朗读按钮  │                                    │
│  └──────────────┘                                    │
└─────────────────────────────────────────────────────┘
          │
          ▼
┌─────────────────────────────────────────────────────┐
│  Background Service Worker (包工头)                    │
│  ┌────────────┐  ┌──────────────┐  ┌─────────────┐  │
│  │ tts-manager │  │   playlist   │  │  消息路由    │  │
│  │  分段/调度   │  │ storage.local│  │  index.js   │  │
│  └────────────┘  └──────────────┘  └─────────────┘  │
└─────────────────────────────────────────────────────┘
          │                     │
          ▼                     ▼
┌──────────────────┐   ┌────────────────┐
│ Offscreen Document│   │   Popup UI     │
│  音频播放引擎      │   │ 播放 / 设置 / 日志│
│  Edge TTS WebSocket│  │ 状态实时推送     │
└──────────────────┘   └────────────────┘
```

**核心原则**：Content Script 只管扒字，Background 只管调度，Offscreen 只管出声，Popup 只管展示。各司其职，绝不越界。

## 🚀 安装方式

### 本地加载（开发者模式）

1. Clone 本仓库：
   ```bash
   git clone https://github.com/simble-wang/x-article-reader.git
   ```
2. 打开 Chrome，访问 `chrome://extensions/`
3. 右上角打开 **开发者模式**
4. 点击 **加载已解压的扩展程序**，选择项目根目录
5. 在 X 的文章页面（如 `x.com/xxx/article/...`）即可看到 🎧 按钮

## ⚙️ TTS 引擎配置

点击扩展图标 → 切换到「设置」Tab：

### Edge TTS（免费，默认）
- 直接可用，无需配置
- 支持 15+ 种中文音色 + 英文 / 日文音色
- 通过 Bing 的 WebSocket 接口合成

### 阿里云通义千问 TTS
- 需要 [DashScope API Key](https://dashscope.console.aliyun.com/)
- 支持 `qwen-tts-latest`、`qwen3-tts-flash` 等模型
- 音色丰富：普通话/粤语/川话/闽南语等方言

### OpenAI 兼容 API
- 填入 API 地址、Key、模型名和音色
- 兼容任何实现了 `/v1/audio/speech` 接口的服务

## 📁 项目结构

```
x-article-reader/
├── manifest.json          # MV3 扩展清单
├── constants.js           # 全局常量 & 消息协议
├── background/
│   ├── index.js           # Service Worker 入口，消息路由
│   ├── tts-manager.js     # TTS 调度核心：分段/合成/预加载/播放控制
│   └── playlist.js        # 播放列表 CRUD (chrome.storage.local)
├── content/
│   └── index.js           # 注入 🎧 按钮，提取文章内容
├── offscreen/
│   ├── offscreen.html     # Offscreen Document 载体
│   └── offscreen.js       # 音频播放引擎 + Edge TTS WebSocket
├── popup/
│   ├── popup.html         # Popup 控制面板
│   ├── popup.css          # 暗色主题 UI 样式
│   └── popup.js           # Popup 交互逻辑
└── tts-adapters/          # TTS 适配器层（预留扩展）
    ├── base-adapter.js
    ├── edge-tts.js
    └── openai-compatible.js
```

## 🔧 技术要点

- **Manifest V3** — 使用 Offscreen Document 解决 Service Worker 无法播放音频的限制
- **智能文本压包** — 800 字黄金阈值，兼顾首包延迟和播放连贯性
- **Pub/Sub 状态推送** — Background 主动推状态给 Popup，告别轮询
- **心跳保活** — 每 20s 发 Ping 防止长段落播放时 Service Worker 被杀
- **MIME 嗅探** — 自动检测音频格式（MP3/WAV/OGG），兼容不同 TTS 引擎输出
- **HTTP → HTTPS 自动升级** — 兼容阿里云 OSS 返回的 HTTP 链接

## 📝 开发日志

详见 [FOR_XIANBAO.md](./FOR_XIANBAO.md) —— 一份从零踩坑到完工的实战复盘，记录了所有架构决策、弃用方案和血泪教训。

## 📜 License

MIT

---

> *"看文章太累？让耳朵替眼睛干活。"*
