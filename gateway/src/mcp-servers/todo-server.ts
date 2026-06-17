import { ToolDefinition } from "./system-server.js";

export const TODO_TOOLS: ToolDefinition[] = [
  {
    name: "get_todo_list",
    description: "获取用户当前所有的待办事项清单（包含 ID、待办内容、优先级、状态等信息）。",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "add_todo_item",
    description: "在待办事项列表中新增一个待办任务。大模型必须将用户口述的任务描述自动提炼并翻译为简短的待办标题内容，并智能推断优先级。",
    parameters: {
      type: "object",
      properties: {
        content: {
          type: "string",
          description: "待办内容描述（中文）。例如：完成用户系统对接方案设计",
        },
        priority: {
          type: "string",
          enum: ["high", "medium", "low"],
          description: "优先级：high（高）、medium（中）、low（低）。请根据任务紧急程度智能推断。",
        },
      },
      required: ["content", "priority"],
    },
  },
];
