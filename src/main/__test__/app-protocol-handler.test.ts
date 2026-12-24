import { describe, expect, it } from 'vitest';
import {
  APP_ATTACHMENT_ROUTE,
  APP_RESOURCE_ROUTE,
  toAttachmentUrl,
  toResourceUrl,
} from '@shared/utils/app-url';
import type { AppContentLoaders } from '@main/contracts/app-content';
import { createAppRequestHandler } from '../app-protocol/app-protocol-handler';

function createHandler(overrides: Partial<AppContentLoaders> = {}) {
  return createAppRequestHandler({
    [APP_ATTACHMENT_ROUTE]: () => ({ body: Buffer.from('png'), contentType: 'image/png' }),
    [APP_RESOURCE_ROUTE]: () => undefined,
    ...overrides,
  });
}

describe('app:// 请求处理', () => {
  it('按路由把解码后的 ID 交给内容来源并返回字节与响应头', async () => {
    const received: string[] = [];
    const handler = createHandler({
      [APP_ATTACHMENT_ROUTE]: id => {
        received.push(id);
        return { body: Buffer.from([1, 2, 3]), contentType: 'image/png', size: 3 };
      },
    });

    const response = await handler(new Request(toAttachmentUrl('附件 id')));
    expect(received).toEqual(['附件 id']);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('Content-Length')).toBe('3');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('返回内容流，并由资料路由读取资料库来源', async () => {
    const handler = createHandler({
      [APP_RESOURCE_ROUTE]: () => ({
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([4, 5]));
            controller.close();
          },
        }),
        contentType: 'text/plain',
      }),
    });

    const response = await handler(new Request(toResourceUrl('resource-1')));
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/plain');
    expect(response.headers.has('Content-Length')).toBe(false);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([4, 5]));
  });

  it('未知路由与来源没有对应内容时返回 404', async () => {
    const handler = createHandler({ [APP_ATTACHMENT_ROUTE]: () => undefined });
    expect((await handler(new Request('app://unknown/id'))).status).toBe(404);
    expect((await handler(new Request(toAttachmentUrl('missing')))).status).toBe(404);
    expect((await handler(new Request(toResourceUrl('missing')))).status).toBe(404);
  });

  it('空 ID、多段路径和非法编码返回 400', async () => {
    let called = false;
    const handler = createHandler({
      [APP_ATTACHMENT_ROUTE]: () => {
        called = true;
        return undefined;
      },
    });

    expect((await handler(new Request(`app://${APP_ATTACHMENT_ROUTE}/`))).status).toBe(400);
    expect((await handler(new Request(`app://${APP_ATTACHMENT_ROUTE}/a/b`))).status).toBe(400);
    expect((await handler(new Request(`app://${APP_ATTACHMENT_ROUTE}/%E0%A4%A`))).status).toBe(400);
    expect(called).toBe(false);
  });

  it('内容来源抛错时返回 500', async () => {
    const handler = createHandler({
      [APP_RESOURCE_ROUTE]: async () => {
        throw new Error('disk failed');
      },
    });
    expect((await handler(new Request(toResourceUrl('broken')))).status).toBe(500);
  });
});
