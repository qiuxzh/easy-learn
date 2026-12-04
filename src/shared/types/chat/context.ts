import type { ResourceFormat, ResourceKind } from '@shared/types/library';

/**
 * 上下文消息：由子系统在每轮模型请求前注入，不来自用户输入。
 *
 * 投影成 user 消息并包成 `<system-reminder><name>…</name></system-reminder>`；
 * `details` 只给界面用，不参与模型投影。
 */
export interface ContextMessage {
  role: 'context';
  /** 包裹标签与界面分类，由产出方用代码常量定义。 */
  name: string;
  /** 给模型看的正文，不含包裹标签。 */
  content: string;
  /** 只给界面用的结构化载荷。 */
  details?: ContextDetails;
  timestamp: number; // Unix timestamp in milliseconds
}

/** 上下文消息的界面载荷；新增上下文类型时在这里并入联合。 */
export type ContextDetails = ResourceBindingDetails;

/** 一轮绑定的资料清单。 */
export interface ResourceBindingDetails {
  kind: 'resource_binding';
  resources: ResourceBindingItem[];
}

/** 绑定的一项：文件或文件夹。 */
export interface ResourceBindingItem {
  id: string;
  name: string;
  kind: ResourceKind;
  format: ResourceFormat | null;
  /** 从顶层到自身的名称路径，用 / 连接。 */
  path: string;
  /** 文件夹的第一层文件，最多 20 条；文件为 undefined。 */
  children?: ResourceBindingChild[];
  /** 文件夹第一层文件超出 `children` 的数量。 */
  moreChildren?: number;
}

/** 文件夹第一层里的一个文件。 */
export interface ResourceBindingChild {
  id: string;
  name: string;
  format: ResourceFormat | null;
}
