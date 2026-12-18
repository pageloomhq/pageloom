// The thread `cleanInThread` runs images through: decoding stays out of the request's own thread,
// under a heap limit, and is stopped when it takes too long (adr/0143). Server only.
import { parentPort } from 'node:worker_threads';
import { AssetError, cleanImage } from './clean';

export type CleanReply =
  | { id: number; ok: true; image: Awaited<ReturnType<typeof cleanImage>> }
  | { id: number; ok: false; code: AssetError['code']; message: string };

parentPort?.on('message', async ({ id, bytes }: { id: number; bytes: Uint8Array }) => {
  try {
    const image = await cleanImage(bytes);
    const reply: CleanReply = { id, ok: true, image };
    parentPort?.postMessage(reply, [image.data.buffer, image.thumbnail.buffer] as ArrayBuffer[]);
  } catch (error) {
    const reply: CleanReply =
      error instanceof AssetError
        ? { id, ok: false, code: error.code, message: error.message }
        : { id, ok: false, code: 'image_corrupt', message: 'the image could not be read' };
    parentPort?.postMessage(reply);
  }
});
