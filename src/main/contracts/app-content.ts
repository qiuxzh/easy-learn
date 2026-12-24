/** 协议请求命中的内容及其响应元数据。 */
export interface AppContent {
  body: Uint8Array | ReadableStream<Uint8Array>;
  contentType: string;
  size?: number;
}

/** 按地址中的 ID 取得内容；没有对应内容时返回 undefined。 */
export type AppContentLoader = (
  id: string
) => AppContent | undefined | Promise<AppContent | undefined>;

/** 协议路由名到内容来源的映射。 */
export type AppContentLoaders = Readonly<Record<string, AppContentLoader>>;
