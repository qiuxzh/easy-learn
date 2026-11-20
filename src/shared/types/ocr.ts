/** OCR 领域的共享类型：页块与资料的识别状态。 */

/** 识别模型在界面上的展示名。 */
export const OCR_MODEL_LABEL = 'PaddleOCR-VL-1.6';

/**
 * 文字块类型（闭集）。
 *
 * 引擎标签一律映射到这里；映射不到的兜底成 text，不透传引擎词汇。
 * 页眉、页脚、页码在映射时被丢弃，所以不在这张表里。
 */
export type OcrTextBlockType =
  | 'text' // 正文段落
  | 'title' // 标题
  | 'caption' // 题注
  | 'table' // 表格，内容是 HTML
  | 'formula' // 公式
  | 'aside'; // 边注与脚注

/**
 * 页内矩形：[x1, y1, x2, y2]。
 *
 * 是识别引擎使用的页面像素坐标，不是渲染画布坐标。
 */
export type OcrRect = [number, number, number, number];

/** 一页里的一个块。图片块只记附件 id，不存文件路径。 */
export type OcrPageBlock =
  | { type: OcrTextBlockType; text: string; bbox: OcrRect | null }
  | { type: 'image'; attachmentId: string; bbox: OcrRect | null };

/** 资料库 OCR 的域状态；任务状态统一从 task-store 读取。 */
export interface ResourceOcrStateDTO {
  /** 是否提供识别入口：PDF 恒为 true，其它格式 false。 */
  applicable: boolean;
  hasTextLayer: boolean | null;
  pageCount: number | null;
  donePages: number;
  chunkCount: number;
}

export interface OcrGetStateInput {
  resourceId: string;
}

export interface OcrGetStatesInput {
  resourceIds: string[];
}

export interface OcrStartInput {
  resourceId: string;
  /** 清掉旧页块与分片，从头识别。 */
  restart?: boolean;
}

export interface OcrStartResult {
  taskId: string;
}
