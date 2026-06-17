// 对应网关 todo-server.ts 的前端 API 代理处理器
// 开源用户需要根据自己系统的真实 API 替换这里的导入与调用逻辑

import axios from 'axios';

// 模拟本地内存待办数据 (如果没有真实后端，可作为 Mock 运行)
let mockTodoList = [
  { id: 1, content: '完成小航智能助理项目文档编写', priority: 'high', status: 'pending' },
  { id: 2, content: '测试 SSE 流式打字机效果', priority: 'medium', status: 'completed' },
];

export const todoToolHandlers = {
  // 1. 获取所有待办事项
  async get_todo_list() {
    try {
      // 真实环境下：const res = await axios.get('/api/todos'); return res.data;
      return mockTodoList;
    } catch (error) {
      console.error('获取待办列表失败:', error);
      return [];
    }
  },

  // 2. 新增一个待办项
  async add_todo_item(args: { content: string; priority: string }) {
    try {
      const newTodo = {
        id: Date.now(),
        content: args.content,
        priority: args.priority,
        status: 'pending',
      };
      
      // 真实环境下：const res = await axios.post('/api/todos', newTodo); return res.data;
      mockTodoList.push(newTodo);
      console.log('成功添加待办事项:', newTodo);
      
      return { message: '待办项添加成功', data: newTodo };
    } catch (error: any) {
      console.error('新增待办失败:', error);
      return { error: error.message || 'API 调用异常' };
    }
  },
};
