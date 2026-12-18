import React from 'react';
import ReactDOM from 'react-dom/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ensureChatStreamControllerInitialized } from '@/stores/chat-stream-controller';
import { ensureProcessingStatusStreamInitialized } from '@/stores/processing-status-store';
import { useConfigStore } from '@/stores/config-store';
import { App } from './App';
import './index.css';

// 会话事件必须常驻监听：会话在后台运行时前端仍要收下事件，不能等到打开会话才开始听
ensureChatStreamControllerInitialized();
// 资料处理状态常驻监听：后台处理完成后，资料库列表和详情要保持最新
ensureProcessingStatusStreamInitialized();

// 配置中心常驻，初始化后订阅后端配置变更
void useConfigStore.getState().initialize();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </React.StrictMode>
);
