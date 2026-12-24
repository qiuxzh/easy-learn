/** 附件内容的协议路由名。 */
export const APP_ATTACHMENT_ROUTE = 'attachment-resource';

/** 资料库源文件的协议路由名。 */
export const APP_RESOURCE_ROUTE = 'resource';

/** 构造附件内容的 app:// 地址。 */
export function toAttachmentUrl(attachmentId: string): string {
  return `app://${APP_ATTACHMENT_ROUTE}/${encodeURIComponent(attachmentId)}`;
}

/** 构造资料库源文件的 app:// 地址。 */
export function toResourceUrl(resourceId: string): string {
  return `app://${APP_RESOURCE_ROUTE}/${encodeURIComponent(resourceId)}`;
}
