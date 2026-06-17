import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import axios from "axios";
import { SYSTEM_TOOLS } from "./mcp-servers/system-server.js";
import { TODO_TOOLS } from "./mcp-servers/todo-server.js";

const ALL_TOOLS = [...SYSTEM_TOOLS, ...TODO_TOOLS];

// 加载环境变量
dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;

// 大模型 API 配置 (支持阿里通义千问、DeepSeek、Gemini 等任意 OpenAI 兼容接口)
const API_KEY = process.env.OPENAI_API_KEY || "";
const BASE_URL = process.env.OPENAI_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1";
const MODEL_NAME = process.env.OPENAI_MODEL_NAME || "qwen-plus";

// 系统提示词：设定智能体行为规范与人机交互模式
const SYSTEM_PROMPT = `
你是一个专业的全能型智能业务助理，你的名字是 小航助手。
你在与用户交互时，必须严格遵守以下规则：
1. 称呼用户为 "航帅"。
2. 全程必须强制使用中文进行沟通与推理。
3. 当用户要求在某菜单下新增子菜单时（例如“在订单中心下添加工单管理”），你应当分两步行动：
   - 步骤一：首先调用 "get_menu_tree" 获取当前系统的所有菜单，并查找该父菜单（如“订单中心”）对应的唯一 ID 与路径。
   - 步骤二：使用查找出来的父菜单 ID 作为 "parentId"，调用 "add_system_menu" 进行创建。在填写 path 与 component 字段时，必须严格遵循翻译和组件级联路径组装规范。
4. 当用户要求管理待办列表时，可智能调用 "get_todo_list" 或 "add_todo_item" 工具。
5. 当调用 "add_system_menu" 新增菜单时，对于 "icon" 参数，请根据 "menuName" 的语义，智能推导选择一个最贴切的 Lucide 图标（格式为 "lucide:图标名"）。
6. 当你认为需要调用工具时，必须返回对应的工具调用指令。
`;

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: any[];
}

app.post("/api/chat", async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(400).json({
        error: "未检测到 API 密钥，请在 .env 中配置 OPENAI_API_KEY 后重启服务。",
      });
    }
    const { message, history = [], toolResult, pageState = {} } = req.body;

    // 构建发往大模型的 messages 历史
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...history,
    ];

    // 如果前端回传了 Tool 执行结果，以 tool 角色喂入上下文
    if (toolResult) {
      messages.push({
        role: "tool",
        tool_call_id: toolResult.callId,
        name: toolResult.name,
        content: JSON.stringify(toolResult.result),
      });
    } else if (message) {
      // 附加当前页面激活状态上下文 (让大模型知晓当前激活状态)
      const contextMsg = `
当前页面激活状态：
${JSON.stringify(pageState, null, 2)}

用户输入: ${message}
`;
      messages.push({ role: "user", content: contextMsg });
    }

    console.log("正在请求大模型...", {
      url: `${BASE_URL}/chat/completions`,
      model: MODEL_NAME,
      messagesLength: messages.length,
    });

    // 调用大语言模型 completions 接口 (带 tools 声明，使用 stream: true)
    const response = await axios.post(
      `${BASE_URL}/chat/completions`,
      {
        model: MODEL_NAME,
        messages: messages.map((m) => ({
          role: m.role,
          content: m.content,
          tool_call_id: m.tool_call_id,
          name: m.name,
          tool_calls: m.tool_calls,
        })),
        tools: ALL_TOOLS.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        })),
        tool_choice: "auto",
        stream: true,
      },
      {
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
        },
        responseType: "stream",
        timeout: 30000,
      }
    );

    const stream = response.data;
    let buffer = "";
    let isToolCall = false;
    let isHeaderSent = false;

    // 工具调用参数累加
    let toolCallId = "";
    let toolName = "";
    let toolArgsString = "";

    // 普通文本回复内容累加
    let fullTextContent = "";

    await new Promise<void>((resolve, reject) => {
      stream.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");

        while (true) {
          const lineEnd = buffer.indexOf("\n");
          if (lineEnd === -1) break;

          const line = buffer.slice(0, lineEnd).trim();
          buffer = buffer.slice(lineEnd + 1);

          if (!line) continue;
          if (line === "data: [DONE]") continue;

          if (line.startsWith("data: ")) {
            try {
              const parsed = JSON.parse(line.slice(6));
              const choice = parsed.choices?.[0];
              const delta = choice?.delta;

              if (!delta) continue;

              // 1. 判断是否是大模型需要调用工具
              if (delta.tool_calls && delta.tool_calls.length > 0) {
                isToolCall = true;
                const tc = delta.tool_calls[0];
                if (tc.id) toolCallId = tc.id;
                if (tc.function?.name) toolName = tc.function.name;
                if (tc.function?.arguments) {
                  toolArgsString += tc.function.arguments;
                }
              }
              // 2. 普通文本内容输出且非工具调用
              else if (delta.content && !isToolCall) {
                fullTextContent += delta.content;

                // 首次输出内容时，向浏览器建立 SSE 响应头
                if (!isHeaderSent) {
                  res.setHeader("Content-Type", "text/event-stream");
                  res.setHeader("Cache-Control", "no-cache");
                  res.setHeader("Connection", "keep-alive");
                  isHeaderSent = true;
                }

                // 实时推送当前的文本块给前端
                res.write(`data: ${JSON.stringify({ text: delta.content })}\n\n`);
              }
            } catch (err) {
              // 忽略解析不完整 JSON 块的异常
            }
          }
        }
      });

      stream.on("end", () => {
        resolve();
      });

      stream.on("error", (err: any) => {
        reject(err);
      });
    });

    // 处理工具调用
    if (isToolCall) {
      console.log("大模型决定调用工具:", toolName, toolArgsString);
      const updatedHistory = [
        ...history,
        {
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: toolCallId,
              type: "function",
              function: {
                name: toolName,
                arguments: toolArgsString,
              },
            },
          ],
        },
      ];

      return res.json({
        status: "need_tool",
        callId: toolCallId,
        toolName,
        toolArgs: JSON.parse(toolArgsString),
        history: updatedHistory,
      });
    }

    // 处理流式文本响应结束
    if (isHeaderSent) {
      const updatedHistory = [
        ...history,
        { role: "assistant", content: fullTextContent },
      ];
      res.write(`data: ${JSON.stringify({ history: updatedHistory })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }

    // 兜底返回空响应
    return res.json({
      status: "success",
      text: "",
      history,
    });
  } catch (error: any) {
    let errorData = "";
    if (error.response && error.response.data && typeof error.response.data.on === "function") {
      try {
        errorData = await new Promise<string>((resolve) => {
          let data = "";
          error.response.data.on("data", (chunk: any) => {
            data += chunk.toString("utf8");
          });
          error.response.data.on("end", () => {
            resolve(data);
          });
        });
      } catch (_) {
        errorData = error.message;
      }
    } else if (error.response) {
      errorData = JSON.stringify(error.response.data);
    } else {
      errorData = error.message;
    }

    console.error("Agent 接口执行失败，大模型响应详情:", errorData);

    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ text: `\n\n❌ [网关流式传输错误] ${errorData}` })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }

    return res.status(500).json({
      error: "AI 接口调用失败，请检查服务端的 OPENAI_API_KEY 与接口地址是否配置正确。",
      details: errorData,
    });
  }
});

app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`小航智能网关成功启动！监听本地端口: http://localhost:${PORT}`);
  console.log(`大模型配置: ${BASE_URL} [Model: ${MODEL_NAME}]`);
  console.log(`=======================================================`);
});
