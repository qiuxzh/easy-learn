import React from 'react';
import ReactDOM from 'react-dom/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ensureChatStreamControllerInitialized } from '@/stores/chat-stream-controller';
import { ensureTaskStreamInitialized } from '@/stores/task-store';
import { useConfigStore } from '@/stores/config-store';
import { App } from './App';
import './index.css';

// 会话事件必须常驻监听：会话在后台运行时前端仍要收下事件，不能等到打开会话才开始听
ensureChatStreamControllerInitialized();
// 通用任务常驻监听：任务可能在任意页面发起，进度要一直可见
ensureTaskStreamInitialized();

// 配置中心常驻，初始化后订阅后端配置变更
void useConfigStore.getState().initialize();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </React.StrictMode>
);
