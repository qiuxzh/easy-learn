import { describe, expect, it } from 'vitest';
import type { AgentMessage } from '@shared/types/chat';
import { createConvertToLlm } from '../convert-to-llm';

const messageWithImage: AgentMessage = {
  role: 'user',
  content: [{ type: 'image', attachmentId: 'img-1' }],
  timestamp: 1,
};

describe('createConvertToLlm', () => {
  it('每次投影都按当前模型读取图片能力', async () => {
    let supportsImage = false;
    const convert = createConvertToLlm({
      supportsImage: () => supportsImage,
      readAttachment: () => ({ data: 'aGVsbG8=', mimeType: 'image/png' }),
    });

    const textOnly = await convert([messageWithImage]);
    expect(textOnly[0]).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: '(image omitted: current model does not support images)' }],
    });

    supportsImage = true;
    const vision = await convert([messageWithImage]);
    expect(vision[0]).toMatchObject({
      role: 'user',
      content: [
        {
          type: 'image',
          attachmentId: 'img-1',
          data: 'aGVsbG8=',
          mimeType: 'image/png',
        },
      ],
    });
  });
});
