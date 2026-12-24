import { Type } from 'typebox';
import type { ImageAttachmentAdapter } from '@main/service/image-attachment-adapter';
import { defineSessionTool, SessionTool } from '../agent-definition';

const readAttachmentImageSchema = Type.Object({
  attachmentId: Type.String({ description: '要查看的图片附件 id' }),
});

/** 按附件 id 查看图片，为工具结果登记一条引用同一内容的新附件 */
export function createReadAttachmentImageTool(options: {
  /** 图片附件适配层，用于登记新的图片引用 */
  imageAttachments: ImageAttachmentAdapter;
}): SessionTool<typeof readAttachmentImageSchema, undefined> {
  return defineSessionTool({
    name: 'read_attachment_image',
    description:
      '按附件 id 读取之前出现过的图片，把图片本身交给模型查看。附件 id 见消息中标注的 attachmentId。',
    promptSnippet: '根据attachmentId查看图片内容',
    parameters: readAttachmentImageSchema,
    async execute(_toolCallId, params, signal) {
      if (signal?.aborted) {
        throw new Error('操作已取消');
      }

      const stored = await options.imageAttachments.copyAttachment(params.attachmentId);
      return {
        content: [
          { type: 'text' as const, text: `成功读取图片：${stored.attachmentId}` },
          { type: 'image' as const, attachmentId: stored.attachmentId },
        ],
        details: undefined,
      };
    },
  });
}
