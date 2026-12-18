import type { ProcessingStage, ProductState } from '@shared/types/processing-status';

/** 一条资料阶段产物状态的持久化记录。 */
export interface ResourceProcessingStatusRecord {
  resourceId: string;
  stage: ProcessingStage;
  productState: ProductState;
  /** 最近一次形成完整产物的时间，Unix 毫秒；没有完整产物时为 null。 */
  completedAt: number | null;
  /** 生成当前完整向量时使用的模型指纹；仅 embedding 阶段有值。 */
  modelFingerprint: string | null;
  /** 状态投影最后一次写入的时间，Unix 毫秒。 */
  updatedAt: number;
}

/** `resource_processing_status` 表的持久化接口。 */
export interface ResourceProcessingStatusRepo {
  /** 读取一份资料的全部阶段状态。 */
  listByResource(resourceId: string): ResourceProcessingStatusRecord[];

  /** 读取一份资料某个阶段的状态。 */
  get(resourceId: string, stage: ProcessingStage): ResourceProcessingStatusRecord | undefined;

  /** 写入或覆盖一份资料的阶段状态。 */
  upsert(record: ResourceProcessingStatusRecord): void;

  /** 删除一份资料的某个阶段状态；资料删除时由外键级联处理。 */
  deleteStage(resourceId: string, stage: ProcessingStage): void;
}
