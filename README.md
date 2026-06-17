# XiaoHang AI Assistant (小航智能助理)

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Vue3](https://img.shields.io/badge/vue-3.x-green.svg)](https://vuejs.org/)
[![Node](https://img.shields.io/badge/node-%3E%3D%2018-blue.svg)](https://nodejs.org/)

**XiaoHang AI Assistant** 是一个轻量级、开箱即用的企业级 AI 助理开发框架。它采用 **“Node.js 中转网关 + 前端 MCP（Model Context Protocol）工具代理 + SSE 双模流式解析”** 的解耦架构，能够完美解决大模型在局域网/内网环境下的 API 调用限制，并以极简的自然语言交互自动调用您的前端业务 API。

---

## ✨ 核心特性

1. **🚀 极简自然语言交互**：用户只需发出一句话（例如：*“帮我在订单中心下新增一个二级菜单：售后工单”*），AI 就能自动解析并调用前端对应的业务 API 执行。
2. **🔄 独创的协商工作流 (Negotiation Loop)**：
   * 大模型运行在独立的 Node.js 网关中，仅负责推理出“需要调用什么工具及对应参数”。
   * 网关将决策下发给前端，由前端在浏览器上下文执行真实的 API（如带 Token 鉴权的请求、文件上传等）。
   * 前端将执行结果反馈给网关，大模型读取反馈后给出最终回复。
   * **完美避开了在后端存留用户 Token 或敏感凭证的安全风险！**
3. **⚡ SSE 打字机流式与工具调用双模融合**：
   * 当 AI 仅需文本回复时，网关开启 SSE（Server-Sent Events）进行流式推送，前端渲染顺滑的打字机特效。
   * 当 AI 需要发起工具调用（Tool Calls）时，网关在后台缓存并拼接完整参数，静默交由前端执行，双模无缝融合。
4. **🎨 零依赖的全局组件挂载**：前端组件开箱即用，支持文件拖拽、气泡对话，核心代理层与 Vue 视图完全解耦。

---

## 📐 架构设计

```
+-------------------+                    +--------------------+                    +--------------------+
|   前端浏览器      | -- 1. 发送消息 --> |    小航网关        | -- 2. 携带 tools -> |   大语言模型底座   |
|  (Vue3 App)       | <- 4. SSE 实时流 - |  (Express Server)  | <- 3. 流式返回 ---- | (通义千问/DeepSeek)|
|                   |                    |                    |                    |                    |
|                   | -- 5. 执行 API --> |                    |                    |                    |
|                   | <- 6. 反馈结果 --- |                    |                    |                    |
+-------------------+                    +--------------------+                    +--------------------+
```

---

## 📂 项目目录结构

```bash
xiaohang-ai-assistant/
├── gateway/                             # 后端大模型中转网关
│   ├── src/
│   │   ├── index.ts                     # 网关入口启动文件 (SSE流/Tool Call解析)
│   │   └── mcp-servers/                 # MCP 工具 Schema 定义目录
│   │       ├── system-server.ts         # 系统管理工具 Schema 示例
│   │       └── todo-server.ts           # 待办事项工具 Schema 示例
│   ├── .env.example                     # 环境变量配置文件模版
│   ├── tsconfig.json
│   └── package.json
└── frontend/                            # 前端集成组件 SDK
    ├── components/
    │   ├── XiaoHangAssistant.vue        # 独立悬浮 AI 助理抽屉组件 (Vue3)
    │   └── ai-tools/                    # 前端 API 处理器代理层
    │       ├── system-tools.ts          # 对应后端的系统管理前端 API 执行器
    │       └── todo-tools.ts            # 对应后端的待办事项前端 API 执行器
```

---

## 🛠️ 快速开始

### 1. 启动网关服务 (Gateway)

1. 进入 `gateway` 目录，安装依赖：
   ```bash
   cd gateway
   npm install
   ```
2. 复制配置文件并修改：
   ```bash
   cp .env.example .env
   ```
   在 `.env` 中填入您的大模型 API 密钥以及对应的 Base URL 和 Model Name（支持通义千问、DeepSeek、Gemini 等任意 OpenAI 兼容的 API）：
   ```env
   OPENAI_API_KEY=your_api_key_here
   OPENAI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
   OPENAI_MODEL_NAME=qwen-plus
   ```
3. 启动开发服务器：
   ```bash
   npm run dev
   ```

---

### 2. 前端引入与挂载 (Frontend)

1. 将 `frontend` 目录下的整个 `components` 复制到您的 Vue 3 项目中（如 `src/components/xiaohang`）。
2. 在您的全局布局组件（如 `BasicLayout.vue` 或 `App.vue`）中直接挂载悬浮组件：
   ```vue
   <script setup>
   import XiaoHangAssistant from '@/components/xiaohang/XiaoHangAssistant.vue';
   </script>

   <template>
     <div class="app-layout">
       <router-view />
       <!-- 全局挂载小航智能助理 -->
       <XiaoHangAssistant />
     </div>
   </template>
   ```

---

## 💡 扩展指南：如何定制您自己的 MCP 工具？

如果您想让 AI 具备调用您的特定业务 API 的能力（例如“帮我新增一条待办事项”）：

### 第一步：在后端网关注册工具描述 (Schema)
在 `gateway/src/mcp-servers/todo-server.ts` 中声明工具格式：
```typescript
export const TODO_TOOLS = [
  {
    name: "add_todo_item",
    description: "在待办列表中新增一个事项。大模型必须把用户口述的事项自动翻译并提炼成简短的内容。",
    parameters: {
      type: "object",
      properties: {
        content: { type: "string", description: "待办内容（中文）" },
        priority: { type: "string", enum: ["high", "medium", "low"], description: "优先级" }
      },
      required: ["content", "priority"]
    }
  }
];
```
并将该工具文件引入到 `gateway/src/index.ts` 的 `ALL_TOOLS` 中。

### 第二步：在前端实现真实的 API 调用
在 `frontend/components/ai-tools/todo-tools.ts` 中实现具体的调用逻辑：
```typescript
export const todoToolHandlers = {
  async add_todo_item(args: { content: string; priority: string }) {
    // 这里调用您前端项目中的真实 Axios 请求，天然携带当前登录用户的 Token
    const res = await axios.post('/api/todo', args);
    return res.data;
  }
};
```
并在 `XiaoHangAssistant.vue` 组件的 `toolHandlers` 中进行注册：
```typescript
import { todoToolHandlers } from './ai-tools/todo-tools';

const toolHandlers = {
  ...todoToolHandlers
};
```

---

## 📄 开源协议
本项目基于 [MIT](LICENSE) 协议开源，欢迎自由商用与扩展！
