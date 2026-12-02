# API 供应商配置（本地）

这个目录存放**本机**的 API 供应商配置。真正的配置文件是：

```
config/providers.json
```

它由 `server.mjs` 创建和读写，权限设为仅当前用户可读（POSIX 上为 `0600`）。`.gitignore` 已排除它，**不要提交、截图或分享**。需要换位置时，启动前设置 `DND_CONFIG` 环境变量指向另一个 JSON 文件。

## 两种模式

| 模式 | 何时使用 | 密钥位置 | 浏览器能看到密钥吗 |
|---|---|---|---|
| **本地服务模式**（推荐） | `npm start` 后从 `http://127.0.0.1:8787/` 打开 | `config/providers.json` | 不能。浏览器只收到脱敏的供应商信息；请求由 server 附加密钥。 |
| **浏览器模式** | 直接打开 `dist/index.html`，或放在普通静态主机上 | 浏览器独立的 `localStorage` 键 `dnd-open.providers.v1` | 页面脚本可以读取，但不会进入战役、提示词、日志或导出。 |

在本地服务模式下，`/api/config` 只返回 `hasKey`、`hasExtraHeaders` 等布尔值，不返回密钥或请求头的值。DM / 玩家 agent 没有任何读取该文件或调用任意 URL 的工具。

## 手动编辑

可以手动编辑 `config/providers.json`，然后在 API 配置页点击“重新加载配置文件”（或重启服务）。字段：

```json
{
  "format": "dnd-open-api-config",
  "version": 1,
  "providers": [
    {
      "id": "deepseek-main",
      "name": "DeepSeek",
      "presetId": "deepseek",
      "kind": "openai",
      "baseUrl": "https://api.deepseek.com",
      "apiKey": "sk-...",
      "extraHeaders": {},
      "models": ["deepseek-chat", "deepseek-reasoner"],
      "timeoutMs": 180000
    }
  ]
}
```

- `kind`：`openai`（/chat/completions）或 `anthropic`（/v1/messages）。
- `id`：`A-Z a-z 0-9 _ . -`，在当前文件内唯一。
- `baseUrl`：只写 Base，不要写完整的 `/chat/completions`（写了也能识别）。
- `models`：仅用于下拉建议，不是白名单。
- `extraHeaders`：可选，最多 30 个字符串头。

## 安全边界

1. 服务默认只绑定 `127.0.0.1`；`/api/config`、`/api/chat`、`/api/models`、`/api/search`、`/api/fetch` 还会拒绝非本机来源和非同源浏览器请求。
2. `server.mjs` 不记录请求体、请求头或密钥，只记录上游状态码、主机名和耗时。
3. 剧本专家联网研究只使用 `/api/search` 和 `/api/fetch`：只允许公开 http(s)、80/443，拒绝 localhost、内网/保留地址和重定向到这些地址；不读取 `config/providers.json`。角色专家和适配专家不联网，只接收角色卡、用户选择和玩家可见的剧本材料。
4. 如果确实需要在局域网共享游戏，必须显式设置 `DND_ALLOW_REMOTE=1`，并自行承担密钥被局域网调用的风险。
5. 发布仓库前检查：`git status` 不应出现 `config/providers.json`。
