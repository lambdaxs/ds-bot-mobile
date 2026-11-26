# DSH 插件手机端双引擎架构与契约规范

> 目标：手机 App「发现」页彻底脱离 DSH 旧网页聊天壳，提供**原生级速度与纯净体验**，同时保证后续在家里 Mac 上继续迭代 DSH 插件时，桌面与手机双端不漂移、永不白屏。

---

## 1. 双引擎分工

手机端通过 `GET /api/mobile/panels` 动态拉取家里 DSH profile 中安装的面板插件，由 `mobile/src/plugins/registry.ts` 中的 `resolvePluginEngine()` 自动分流：

| 引擎 | 适用对象 | 运行方式 |
|---|---|---|
| **Native Engine** | 运维大盘（Phase 1）、游戏库列表（Phase 1）、音乐（Phase 2）、云盘（Phase 2）、知识库（Phase 3） | React Native 纯原生页面，通过单跳签名网关 `/api/mobile/*` 直接消费家里插件后端 JSON API |
| **Pure Direct** | 家庭看板（`/home/`）、游戏运行态（`/games/<id>/`） | WebView 直接打开纯业务 HTML，不套任何 DSH 壳 |
| **Pure Micro-Shell** | 未来新装的未知 DSH 插件、版本超前自动降级、用户点击右上角「用插件网页版打开」 | `/api/mobile/panel/<id>`（~4 KB 极简宿主页 + 永久缓存 60 KB React 运行时 + 仅加载当前这 1 个插件的 `lib/client.js`，零聊天页、零 `/api/bot`） |

---

## 2. 迭代对齐与版本协商规则

### 规则 A：业务逻辑 100% 留在家里插件后端
- 手机原生端不复制业务规则（巡检逻辑、搜歌源、文件存储、游戏存档规则、vault 索引等全留在家里）。
- 新增数据项（如运维大盘新增监控项目、游戏库新增小游戏、云盘新增目录、音乐新增歌曲）手机端零改代码自动同步。

### 规则 B：`package.json` 中的 `dsh.mobile` 契约声明
任何 DSH 插件可在 `package.json` 中声明（未声明时默认 `apiVersion: 1, minNativeVersion: 1`）：

```json
{
  "dsh": {
    "mobile": {
      "apiVersion": 1,
      "minNativeVersion": 1,
      "directPath": "/home/"
    }
  }
}
```

- **向后兼容改动**（新增可选字段、修 bug、扩展后端数据源）：**保持 `apiVersion` 不变**。
- **破坏性改动**（删除/重命名旧字段，或新增手机原生尚未实现的重大交互）：**将 `apiVersion` 递增（如 `2`）**。
  - 手机端检测到 `server.apiVersion > local.supportedApiVersion`（或 `minNativeVersion > local.supportedApiVersion`）时，**自动无缝降级到 Pure Micro-Shell 运行桌面最新版 UI**，标题栏提示「插件已升级，当前以网页版运行」。
  - 待手机原生页面跟进后，同步将 `register-all.ts` 中的 `supportedApiVersion` 升级为 `2` 即可自动切回原生。

### 规则 C：逃生口
所有原生插件右上角 `···` 菜单均保留「用插件网页版打开」，可随时一键切至 Pure Micro-Shell 使用桌面端最新功能。

---

## 3. 各插件后端契约（v1）

| 插件 ID | 端点 | 鉴权 | 核心字段 |
|---|---|---|---|
| `ops-board` | `GET /api/mobile/ops-board[?force=1]` | X25519 单跳签名 | `{ ok, generatedAt, tookMs, cached, summary: { ok, bad, gone, external }, kinds, projects: [{ id, name, kind, where, owner, what, state, results: [{ label, ok, detail }] }] }` |
| `games` | `GET /api/mobile/games/catalog`<br>`DELETE /api/mobile/proxy/games/api/<id>/save` | X25519 单跳签名 | `{ ok, games: [{ id, title, by, line, path, save: { hasSave, rev, updatedAt, bytes } }] }` |
| `home-dashboard` | `directPath: /home/` | `dsbot-mobile` Cookie | 纯净独立页面 |
| `music` (Phase 2) | `/api/mobile/proxy/music-api/*` + `/api/mobile/proxy/cloud-drive/api/file`<br>`POST /api/mobile/media-token` | X25519 单跳签名 + 6h 只读设备绑定 Bearer 媒体令牌（支持 Range 拖动） | `library`, `search`, `download`, `enrich`, `duration`, `cover` |
| `cloud-drive` (Phase 2) | `/api/mobile/proxy/cloud-drive/api/*`<br>`POST /api/mobile/media-token` | X25519 单跳签名 + 只读媒体令牌（图片预览/音频直播/下载） | 目录浏览、全局递归搜索、上传、下载、预览、外链分享、新建目录、删除、重命名 |
| `knowledge-base` (Phase 3) | `POST /api/mobile/rpc/knowledge-base` | X25519 单跳签名 | `tree`、`note`、`note/save`、`note/create`、`note/rename`、`note/move`、`note/delete`、`note/status`、`note/kind`、`folder/*`、`trash/*`、`search`、`asset/read`、`asset/write`、`icon/svgs` |
