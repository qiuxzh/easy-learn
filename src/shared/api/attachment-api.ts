/** 附件入库请求；images 省略时由主进程弹文件框让用户选择。 */
export interface AttachmentStoreRequest {
  /** 待落盘的图片字节。 */
  images?: { bytes: Uint8Array; mimeType: string }[];
}
