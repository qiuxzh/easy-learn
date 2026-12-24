import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { AssistantMessageEvent } from '@shared/types/chat';
import { ModelRuntime } from '../model-runtime';

const servers: http.Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

/** 启动一个本地 SSE 服务，记录请求并依次发出给定的 OpenAI Chat Completions 分片。 */
async function startSseServer(
  chunks: unknown[],
  options: { status?: number; body?: string } = {}
): Promise<{
  baseUrl: string;
  requests: { url: string; headers: http.IncomingHttpHeaders; body: unknown }[];
}> {
  const requests: { url: string; headers: http.IncomingHttpHeaders; body: unknown }[] = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      requests.push({ url: request.url ?? '', headers: request.headers, body: JSON.parse(body) });
      if (options.body !== undefined) {
        response.writeHead(options.status ?? 500, { 'content-type': 'application/json' });
        response.end(options.body);
        return;
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const chunk of chunks) response.write(`data: ${JSON.stringify(chunk)}\n\n`);
      response.end('data: [DONE]\n\n');
    });
  });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { baseUrl: `http://127.0.0.1:${port}/v1`, requests };
}

function sseChunks(parts: string[]): unknown[] {
  const chunk = (choices: unknown[], extra: Record<string, unknown> = {}) => ({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices,
    ...extra,
  });
  return [
    chunk([{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]),
    ...parts.map(part => chunk([{ index: 0, delta: { content: part }, finish_reason: null }])),
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]),
    chunk([], {
      usage: {
        prompt_tokens: 7,
        completion_tokens: 2,
        total_tokens: 9,
        prompt_tokens_details: { cached_tokens: 0 },
        completion_tokens_details: { reasoning_tokens: 0 },
      },
    }),
  ];
}

async function collect(stream: Awaited<ReturnType<ReturnType<ModelRuntime['createStreamFn']>>>) {
  const events: AssistantMessageEvent[] = [];
  for await (const event of stream) events.push(event);
  return { events, result: await stream.result() };
}

describe('pi-ai 模型运行时', () => {
  it('通过 pi-ai 发起真实流式请求并转换回应用事件，传入思考映射和认证', async () => {
    const server = await startSseServer(sseChunks(['你', '好']));
    const runtime = ModelRuntime.create(() => ({
      providers: {
        mock: {
          name: 'Mock',
          baseUrl: server.baseUrl,
          apiKey: 'sk-test',
          models: [
            {
              id: 'mock-model',
              reasoning: true,
              thinkingLevelMap: { max: 'high' },
            },
          ],
        },
      },
    }));
    const model = runtime.getModel('mock', 'mock-model');
    if (!model) throw new Error('模型未创建');

    const stream = await runtime.createStreamFn()(
      model,
      {
        systemPrompt: '你是测试助手',
        messages: [{ role: 'user', content: '你好', timestamp: 1 }],
      },
      { reasoning: 'max', maxTokens: 500, temperature: 0.2 }
    );
    const { events, result } = await collect(stream);

    expect(events.map(event => event.type)).toEqual([
      'start',
      'text_start',
      'text_delta',
      'text_delta',
      'text_end',
      'done',
    ]);
    expect(result).toMatchObject({
      role: 'assistant',
      content: [{ type: 'text', text: '你好' }],
      usage: { input: 7, output: 2, cacheRead: 0, totalTokens: 9 },
      stopReason: 'stop',
    });
    expect(events[0]).toMatchObject({ type: 'start', partial: { content: [] } });

    expect(server.requests).toHaveLength(1);
    const [request] = server.requests;
    expect(request.url).toBe('/v1/chat/completions');
    expect(request.headers.authorization).toBe('Bearer sk-test');
    expect(request.body).toMatchObject({
      model: 'mock-model',
      messages: [
        { role: 'system', content: '你是测试助手' },
        { role: 'user', content: '你好' },
      ],
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: 500,
      temperature: 0.2,
      reasoning_effort: 'high',
    });
  });

  it('pi-ai 返回请求错误时，应用事件流仍以 error 收尾', async () => {
    const server = await startSseServer([], {
      status: 401,
      body: JSON.stringify({ error: { message: 'invalid api key', type: 'authentication_error' } }),
    });
    const runtime = ModelRuntime.create(() => ({
      providers: {
        mock: {
          baseUrl: server.baseUrl,
          apiKey: 'sk-wrong',
          models: [{ id: 'mock-model' }],
        },
      },
    }));
    const model = runtime.getModel('mock', 'mock-model');
    if (!model) throw new Error('模型未创建');

    const { events, result } = await collect(
      await runtime.createStreamFn()(model, {
        messages: [{ role: 'user', content: '你好', timestamp: 1 }],
      })
    );

    expect(events.at(-1)).toMatchObject({ type: 'error', reason: 'error' });
    expect(result.stopReason).toBe('error');
    expect(result.errorMessage).toContain('invalid api key');
  });
});
