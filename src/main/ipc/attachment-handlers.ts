import { IpcChannel } from '@shared/ipc-channels';
import type { AttachmentStoreRequest } from '@shared/api/attachment-api';
import type { ImageAttachmentAdapter } from '@main/service/image-attachment-adapter';
import { pickImages } from './dialogs';
import { registerDirectHandler } from './register-handler';

/**
 * 注册附件通道。
 *
 * 返回体直接是图片引用数组，渲染层按原样使用，因此不套成功信封。
 *
 * @param imageAttachments 装配根持有的图片附件适配层
 */
export function registerAttachmentHandlers(imageAttachments: ImageAttachmentAdapter): void {
  registerDirectHandler(IpcChannel.Attachment_Store, async (request: AttachmentStoreRequest) => {
    const images = request.images?.length ? request.images : await pickImages();
    if (!images) return [];
    return imageAttachments.storeImages(images);
  });
}
