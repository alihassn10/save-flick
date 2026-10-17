import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

/** Merging is CPU-light (stream copy) but holds two upstream connections, so cap it. */
const MAX_CONCURRENT = Number(process.env.MAX_MERGES ?? 4);
const TIMEOUT_MS = 10 * 60 * 1000;
let running = 0;

export class MergeBusyError extends Error {}

/**
 * Joins a video-only and an audio-only stream into one MP4 without re-encoding.
 * Output is fragmented MP4 so it can be streamed to the visitor as ffmpeg writes it.
 */
export function mergeStreams(videoUrl: string, audioUrl: string, userAgent: string, signal: AbortSignal): ReadableStream<Uint8Array> {
  if (!ffmpegPath) throw new Error('ffmpeg binary is not available on this platform');
  if (running >= MAX_CONCURRENT) throw new MergeBusyError();
  running++;

  const proc = spawn(
    ffmpegPath,
    [
      '-hide_banner',
      '-loglevel', 'error',
      '-user_agent', userAgent,
      '-i', videoUrl,
      '-user_agent', userAgent,
      '-i', audioUrl,
      '-map', '0:v:0',
      '-map', '1:a:0',
      '-c', 'copy',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      '-f', 'mp4',
      'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    running--;
    clearTimeout(timer);
    if (proc.exitCode === null) proc.kill('SIGKILL');
  };
  const timer = setTimeout(finish, TIMEOUT_MS);
  signal.addEventListener('abort', finish, { once: true });

  let stderr = '';
  proc.stderr.on('data', (d: Buffer) => {
    stderr = (stderr + d.toString()).slice(-2000);
  });

  return new ReadableStream<Uint8Array>({
    start(controller) {
      proc.stdout.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
      proc.on('close', (code) => {
        finish();
        if (code === 0) controller.close();
        else controller.error(new Error(`ffmpeg exited with ${code}: ${stderr}`));
      });
      proc.on('error', (err) => {
        finish();
        controller.error(err);
      });
    },
    cancel: finish,
  });
}
