import { protocol } from 'electron';
import { log } from '@main/logging';
import type { AppContentLoaders } from '@main/contracts/app-content';
import { createAppRequestHandler } from './app-protocol-handler';

/**
 * 声明 app:// 是支持 fetch 与流的标准安全协议，必须在 app.ready 之前调用。
 */
export function registerAppProtocolPrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'app',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

/**
 * 安装 app:// 请求处理入口，必须在 app.ready 之后调用。
 *
 * @param loaders 协议路由名到内容来源的映射
 */
export function registerAppProtocol(loaders: AppContentLoaders): void {
  protocol.handle('app', createAppRequestHandler(loaders));
  log.info('[app://] custom protocol registered');
}
