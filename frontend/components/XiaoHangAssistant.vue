<script setup lang="ts">
import { ref, nextTick } from 'vue';
import { systemToolHandlers } from './ai-tools/system-tools';
import { todoToolHandlers } from './ai-tools/todo-tools';

// 汇聚所有的业务工具处理器
const toolHandlers: Record<string, (args: any) => Promise<any>> = {
  ...systemToolHandlers,
  ...todoToolHandlers,
};

interface ChatItem {
  role: 'assistant' | 'user';
  content: string;
  isSystemAction?: boolean;
}

// 侧边栏开启状态
const isOpen = ref(false);
// 思考中状态
const isThinking = ref(false);
// 输入的文本内容
const inputText = ref('');
// 聊天列表容器引用
const chatListRef = ref<HTMLDivElement | null>(null);

// 初始欢迎语
const chatHistory = ref<ChatItem[]>([
  {
    role: 'assistant',
    content: '航帅，您好！我是您的小航智能助理。我目前支持以下系统级快捷指令：\n\n1. ⚙️ **新增系统菜单**：如 “帮我在系统管理下新增用户管理菜单”\n2. 📝 **快捷添加待办**：如 “帮我加一个今天下午测试小航助理的待办”\n3. 💬 您可以直接与我聊天，我支持毫秒级流式打字机响应！',
  },
]);

// 传给大模型的上下文历史
const rawChatHistory = ref<any[]>([]);

// 打开或关闭抽屉
const toggleDrawer = () => {
  isOpen.value = !isOpen.value;
  if (isOpen.value) {
    scrollToBottom();
  }
};

// 滚动到底部
const scrollToBottom = async () => {
  await nextTick();
  if (chatListRef.value) {
    chatListRef.value.scrollTop = chatListRef.value.scrollHeight;
  }
};

// 发送消息核心方法 (实现 SSE 解析与 Tool Calls 协商循环)
const sendMessage = async () => {
  const text = inputText.value.trim();
  if (!text || isThinking.value) return;

  chatHistory.value.push({ role: 'user', content: text });
  inputText.value = '';
  isThinking.value = true;
  scrollToBottom();

  try {
    let toolResult: any = null;
    let keepRunning = true;
    let currentHistory = [...rawChatHistory.value];

    // 智能代理的协商工作流 (Negotiation Loop)
    while (keepRunning) {
      const payload = {
        message: text,
        history: currentHistory,
        toolResult,
        pageState: {
          // 在此可以传递您系统中共享的全局激活上下文，例如：
          // currentUserId: 10001,
          // currentProjectId: 99
        },
      };

      // 1. 发起请求至本地网关
      const response = await window.fetch('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`网关请求失败: ${response.statusText}`);
      }

      // 2. 检测是 SSE 流式文本，还是全量 JSON (如 Tool Calls)
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('text/event-stream')) {
        // 创建一个空的气泡，用于打字机效果逐字渲染
        const assistantMsg = ref({
          role: 'assistant' as const,
          content: '',
        });
        chatHistory.value.push(assistantMsg.value);
        scrollToBottom();

        const reader = response.body?.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let nextHistory: any[] = [];

        if (reader) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;

              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split('\n');
              buffer = lines.pop() || '';

              for (const line of lines) {
                const cleanLine = line.trim();
                if (!cleanLine || !cleanLine.startsWith('data: ')) continue;
                const dataContent = cleanLine.slice(6);
                if (dataContent === '[DONE]') continue;

                try {
                  const parsed = JSON.parse(dataContent);
                  if (parsed.text) {
                    assistantMsg.value.content += parsed.text;
                    scrollToBottom();
                  }
                  if (parsed.history) {
                    nextHistory = parsed.history;
                  }
                } catch {
                  assistantMsg.value.content += dataContent;
                }
              }
            }
          } finally {
            reader.releaseLock();
          }
        }

        currentHistory = nextHistory;
        rawChatHistory.value = currentHistory;
        keepRunning = false; // 文字流式传输完毕，结束协商
      } else {
        // 全量 JSON 响应 (如大模型决策需要调用外部业务工具)
        const resData = await response.json();
        const { status, callId, toolName, toolArgs, text: responseText, history: nextHistory } = resData;

        currentHistory = nextHistory || [];

        if (status === 'need_tool') {
          // 添加正在执行的提示气泡
          chatHistory.value.push({
            role: 'assistant',
            content: `⚙️ 正在执行业务工具: ${toolName}...`,
            isSystemAction: true,
          });
          scrollToBottom();

          let resultData: any = null;

          // 调用前端注册的业务 API
          try {
            const handler = toolHandlers[toolName];
            if (handler) {
              resultData = await handler(toolArgs);
            } else {
              resultData = { error: `未注册的前端代理工具: ${toolName}` };
            }
          } catch (err: any) {
            console.error('前端代理工具执行异常:', err);
            resultData = { error: err.message || 'API 接口执行失败' };
          } finally {
            // 清理状态气泡
            chatHistory.value = chatHistory.value.filter((item) => !item.isSystemAction);
          }

          // 缓存工具执行结果，准备将其作为上下文发送下一轮请求
          toolResult = {
            callId,
            name: toolName,
            result: resultData,
          };
        } else {
          // 大模型最终作答，协商工作流结束
          keepRunning = false;
          chatHistory.value.push({
            role: 'assistant',
            content: responseText || '未获取到大模型回复',
          });
          rawChatHistory.value = currentHistory;
          scrollToBottom();
        }
      }
    }
  } catch (err: any) {
    console.error('连接网关失败:', err);
    chatHistory.value.push({
      role: 'assistant',
      content: `❌ 网关连接失败: ${err.message}。请确保已在本地启动 3000 端口网关服务。`,
    });
    scrollToBottom();
  } finally {
    isThinking.value = false;
  }
};
</script>

<template>
  <div class="xiaohang-assistant-wrapper">
    <!-- 右下角悬浮按钮 -->
    <button class="float-btn" title="唤起小航智能助理" @click="toggleDrawer">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
      </svg>
    </button>

    <!-- 右侧滑出对话抽屉 -->
    <div class="assistant-drawer" :class="{ 'drawer-open': isOpen }">
      <!-- 头部 -->
      <div class="drawer-header">
        <div class="header-title">
          <span class="avatar-dot"></span>
          小航智能助理
        </div>
        <button class="close-btn" @click="toggleDrawer">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <!-- 消息列表滚动区域 -->
      <div class="chat-list-container" ref="chatListRef">
        <div class="chat-list">
          <div
            v-for="(msg, idx) in chatHistory"
            :key="idx"
            class="chat-bubble-wrapper"
            :class="msg.role === 'user' ? 'user-align' : 'assistant-align'"
          >
            <!-- 气泡主体 -->
            <div 
              class="chat-bubble"
              :class="[
                msg.role === 'user' ? 'user-bubble' : 'assistant-bubble',
                msg.isSystemAction ? 'system-bubble' : ''
              ]"
            >
              <div class="bubble-text">{{ msg.content }}</div>
            </div>
          </div>

          <!-- 思考中点点点动画 -->
          <div v-if="isThinking" class="chat-bubble-wrapper assistant-align">
            <div class="chat-bubble assistant-bubble thinking-bubble">
              <span class="dot"></span>
              <span class="dot"></span>
              <span class="dot"></span>
            </div>
          </div>
        </div>
      </div>

      <!-- 输入对话区 -->
      <div class="input-area">
        <textarea
          v-model="inputText"
          placeholder="请输入您的问题或指令，按 Enter 键发送..."
          @keydown.enter.prevent="sendMessage"
          rows="3"
        ></textarea>
        <div class="input-actions">
          <span class="tips">Enter 键发送</span>
          <button class="send-btn" :disabled="isThinking" @click="sendMessage">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="22" y1="2" x2="11" y2="13"></line>
              <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
            </svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 右下角悬浮球 */
.float-btn {
  position: fixed;
  bottom: 24px;
  right: 24px;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, #1890ff 0%, #722ed1 100%);
  border: none;
  box-shadow: 0 4px 16px rgba(24, 144, 255, 0.4);
  color: white;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.3s cubic-bezier(0.25, 0.8, 0.25, 1);
  z-index: 9999;
}
.float-btn:hover {
  transform: scale(1.08) translateY(-2px);
  box-shadow: 0 6px 20px rgba(24, 144, 255, 0.6);
}

/* 抽屉容器 */
.assistant-drawer {
  position: fixed;
  top: 0;
  right: -450px;
  width: 420px;
  height: 100vh;
  background: rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(20px);
  box-shadow: -4px 0 24px rgba(0, 0, 0, 0.15);
  display: flex;
  flex-direction: column;
  transition: right 0.4s cubic-bezier(0.25, 0.8, 0.25, 1);
  z-index: 9998;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  border-left: 1px solid rgba(255, 255, 255, 0.3);
}
.drawer-open {
  right: 0;
}

@media (max-width: 480px) {
  .assistant-drawer {
    width: 100%;
    right: -100%;
  }
  .drawer-open {
    right: 0;
  }
}

/* 头部 */
.drawer-header {
  padding: 16px 20px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f1f1f;
  display: flex;
  align-items: center;
  gap: 8px;
}
.avatar-dot {
  width: 8px;
  height: 8px;
  background-color: #52c41a;
  border-radius: 50%;
  display: inline-block;
  box-shadow: 0 0 8px #52c41a;
}
.close-btn {
  background: none;
  border: none;
  color: #8c8c8c;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
  border-radius: 4px;
  transition: background 0.2s;
}
.close-btn:hover {
  background: rgba(0, 0, 0, 0.05);
  color: #434343;
}

/* 聊天内容区域 */
.chat-list-container {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
  background: rgba(245, 247, 250, 0.4);
}
.chat-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.chat-bubble-wrapper {
  display: flex;
  width: 100%;
}
.user-align {
  justify-content: flex-end;
}
.assistant-align {
  justify-content: flex-start;
}
.chat-bubble {
  max-width: 85%;
  padding: 10px 14px;
  border-radius: 12px;
  font-size: 14px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
}
.user-bubble {
  background: #1890ff;
  color: white;
  border-bottom-right-radius: 2px;
  box-shadow: 0 2px 8px rgba(24, 144, 255, 0.2);
}
.assistant-bubble {
  background: white;
  color: #1f1f1f;
  border-bottom-left-radius: 2px;
  border: 1px solid rgba(0, 0, 0, 0.05);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
}
.system-bubble {
  background: #e6f7ff;
  color: #1890ff;
  border: 1px dashed #91d5ff;
}

/* 思考中点点点动画 */
.thinking-bubble {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 12px 16px;
}
.thinking-bubble .dot {
  width: 6px;
  height: 6px;
  background-color: #8c8c8c;
  border-radius: 50%;
  display: inline-block;
  animation: bounce 1.4s infinite ease-in-out both;
}
.thinking-bubble .dot:nth-child(1) {
  animation-delay: -0.32s;
}
.thinking-bubble .dot:nth-child(2) {
  animation-delay: -0.16s;
}
@keyframes bounce {
  0%, 80%, 100% { transform: scale(0); }
  40% { transform: scale(1.0); }
}

/* 输入区域 */
.input-area {
  padding: 16px 20px 24px;
  border-top: 1px solid rgba(0, 0, 0, 0.08);
  background: white;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.input-area textarea {
  width: 100%;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 14px;
  line-height: 1.4;
  resize: none;
  outline: none;
  font-family: inherit;
  transition: border 0.2s;
}
.input-area textarea:focus {
  border-color: #1890ff;
}
.input-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.input-actions .tips {
  font-size: 12px;
  color: #bfbfbf;
}
.send-btn {
  background: #1890ff;
  color: white;
  border: none;
  padding: 8px 16px;
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
  transition: background 0.2s;
}
.send-btn:hover {
  background: #40a9ff;
}
.send-btn:disabled {
  background: #f5f5f5;
  color: #d9d9d9;
  cursor: not-allowed;
}
</style>
