import {
  createModels,
  createProvider,
  type AssistantMessageEventStream as PiAssistantMessageEventStream,
  type Model as PiModel,
  type ProviderAuth as PiProviderAuth,
} from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import type { Api } from '@shared/types/chat';
import type { Model } from '../types';
import {
  createAssistantMessageEventStream,
  type AssistantMessageEventStream,
} from '../utils/event-stream';
import { createFailedMessage, createFailedStream, type StreamFn } from '../stream-fn';
import { toAppAssistantMessageEvent, toPiContext, toPiModel, toPiStreamOptions } from './convert';

const API_FACTORIES = {
  'openai-completions': openAICompletionsApi,
} as const;

function isSupportedApi(api: string): api is keyof typeof API_FACTORIES {
  return Object.prototype.hasOwnProperty.call(API_FACTORIES, api);
}

function stringifyError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 提供给 pi-ai 的 provider 认证，只读取构造快照时对应配置的 API key。 */
function toPiProviderAuth(
  providerId: string,
  resolveApiKey: (providerId: string) => string | undefined
): PiProviderAuth {
  return {
    apiKey: {
      name: `${providerId} API key`,
      resolve: async () => {
        const apiKey = resolveApiKey(providerId);
        return apiKey ? { auth: { apiKey } } : undefined;
      },
    },
  };
}

/** 模型运行时内部使用的 pi-ai 调用入口，对外仍只暴露应用自己的 StreamFn。 */
export interface PiModelBackend {
  stream: StreamFn;
}

/**
 * 根据一份模型配置快照创建 pi-ai provider 集合。
 *
 * 只有已接入的协议会进入 pi-ai 集合；不支持的协议保留应用原有的错误事件流。API key 由调用方按
 * provider 注入，builder 不会访问配置或凭据存储。
 */
export function createPiModelBackend(
  models: readonly Model<Api>[],
  resolveApiKey: (providerId: string) => string | undefined
): PiModelBackend {
  const grouped = new Map<string, Model<Api>[]>();
  for (const model of models) {
    if (!isSupportedApi(model.api)) continue;
    const group = grouped.get(model.provider) ?? [];
    group.push(model);
    grouped.set(model.provider, group);
  }

  const piModels = createModels();
  const openAiCompletions = openAICompletionsApi();
  for (const [providerId, providerModels] of grouped) {
    const provider = createProvider({
      id: providerId,
      name: providerId,
      baseUrl: providerModels[0].baseUrl,
      auth: toPiProviderAuth(providerId, resolveApiKey),
      models: providerModels.map(toPiModel),
      api: { 'openai-completions': openAiCompletions },
    });
    piModels.setProvider(provider);
  }

  return {
    stream(model, context, options) {
      if (!isSupportedApi(model.api)) {
        return createFailedStream(model, `不支持的 api 协议 "${model.api}"`);
      }

      let piModel: PiModel<Api> | undefined;
      try {
        piModel = piModels.getModel(model.provider, model.id);
      } catch (error) {
        return createFailedStream(model, stringifyError(error));
      }
      if (!piModel) {
        return createFailedStream(model, `模型 "${model.provider}/${model.id}" 不在当前配置中`);
      }

      const apiKey = resolveApiKey(model.provider);
      if (!apiKey) {
        return createFailedStream(model, `provider "${model.provider}" 未配置 apiKey`);
      }

      let piEvents: PiAssistantMessageEventStream;
      try {
        piEvents = piModels.streamSimple(piModel, toPiContext(context), {
          ...toPiStreamOptions(options),
          apiKey,
        });
      } catch (error) {
        const reason = options?.signal?.aborted ? 'aborted' : 'error';
        return createFailedStream(model, stringifyError(error), reason);
      }

      const stream = createAssistantMessageEventStream();
      void pumpPiEvents(piEvents, stream, model, options?.signal);
      return stream;
    },
  };
}

/** 把 pi-ai 事件流持续推进到应用事件流；只有映射成终止事件后才算 stream 已结束。 */
async function pumpPiEvents(
  piEvents: PiAssistantMessageEventStream,
  stream: AssistantMessageEventStream,
  model: Model<Api>,
  signal: AbortSignal | undefined
): Promise<void> {
  let terminal = false;
  try {
    for await (const piEvent of piEvents) {
      const event = toAppAssistantMessageEvent(piEvent);
      stream.push(event);
      if (event.type === 'done' || event.type === 'error') {
        terminal = true;
        break;
      }
    }
    if (!terminal) throw new Error('模型事件流在结束事件前关闭');
  } catch (error) {
    if (terminal) return;
    const reason = signal?.aborted ? 'aborted' : 'error';
    stream.push({
      type: 'error',
      reason,
      error: createFailedMessage(model, stringifyError(error), reason),
    });
  }
}
