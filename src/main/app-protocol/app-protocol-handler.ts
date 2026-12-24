import { log } from '@main/logging';
import type { AppContent, AppContentLoaders } from '@main/contracts/app-content';

function notFound(): Response {
  return new Response('Not Found', { status: 404 });
}

function toResponse(content: AppContent): Response {
  const headers: Record<string, string> = { 'Content-Type': content.contentType };
  if (content.size !== undefined) headers['Content-Length'] = String(content.size);
  const body = content.body instanceof Uint8Array ? new Uint8Array(content.body) : content.body;
  return new Response(body, { status: 200, headers });
}

/**
 * 创建 app:// 请求处理器：解析地址、选择内容来源并把结果包装为响应。
 *
 * @param loaders 协议路由名到内容来源的映射
 * @returns 可直接交给 protocol.handle 的请求处理器
 */
export function createAppRequestHandler(
  loaders: AppContentLoaders
): (request: Request) => Promise<Response> {
  return async request => {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    const loader = Object.hasOwn(loaders, url.hostname) ? loaders[url.hostname] : undefined;
    if (!loader) return notFound();

    let id: string;
    try {
      id = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    if (!id || id.includes('/')) return new Response('Bad Request', { status: 400 });

    try {
      const content = await loader(id);
      return content ? toResponse(content) : notFound();
    } catch (error) {
      log.error(`[app://] content request error: ${request.url}`, error);
      return new Response('Internal Server Error', { status: 500 });
    }
  };
}
