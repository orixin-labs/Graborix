import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

let ffmpeg: FFmpeg | null = null;

async function fetchWithParallelChunks(url: string, chunks = 4): Promise<Uint8Array> {
  try {
    const headRes = await fetch(url, { method: 'HEAD', redirect: 'follow' });
    const acceptRanges = headRes.headers.get('Accept-Ranges');
    const contentLengthStr = headRes.headers.get('Content-Length');
    const totalSize = contentLengthStr ? parseInt(contentLengthStr, 10) : 0;

    if (!acceptRanges || acceptRanges.includes('none') || totalSize < 2 * 1024 * 1024) {
      const res = await fetch(url, { redirect: 'follow' });
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf);
    }

    const chunkSize = Math.ceil(totalSize / chunks);
    const rangePromises: Array<Promise<Uint8Array>> = [];

    for (let i = 0; i < chunks; i++) {
      const start = i * chunkSize;
      const end = i === chunks - 1 ? totalSize - 1 : (i + 1) * chunkSize - 1;
      if (start >= totalSize) break;

      rangePromises.push(
        fetch(url, {
          headers: { Range: `bytes=${start}-${end}` },
          redirect: 'follow',
        }).then(async (r) => {
          if (!r.ok && r.status !== 206) {
            throw new Error(`Range request failed with status ${r.status}`);
          }
          return new Uint8Array(await r.arrayBuffer());
        })
      );
    }

    const chunkResults = await Promise.all<Uint8Array>(rangePromises);
    const totalLength = chunkResults.reduce((acc, curr) => acc + curr.length, 0);
    const combined = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunkResults) {
      combined.set(chunk, offset);
      offset += chunk.length;
    }
    return combined;
  } catch {
    const res = await fetch(url, { redirect: 'follow' });
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }
}

export async function muxVideoAndAudioInBrowser(
  videoUrl: string,
  audioUrl: string,
  filename: string,
  onProgress?: (stage: string) => void
): Promise<void> {
  if (!ffmpeg) {
    ffmpeg = new FFmpeg();

    const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
    if (onProgress) onProgress('Loading FFmpeg core...');

    await ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
    });
  }

  if (onProgress) onProgress('Downloading 1080p/4K streams (parallel chunks)...');

  const [videoData, audioData] = await Promise.all([
    fetchWithParallelChunks(videoUrl, 4),
    fetchFile(audioUrl),
  ]);

  if (onProgress) onProgress('Merging video & audio in browser...');

  await ffmpeg.writeFile('video.mp4', videoData);
  await ffmpeg.writeFile('audio.m4a', audioData);

  await ffmpeg.exec([
    '-i',
    'video.mp4',
    '-i',
    'audio.m4a',
    '-c',
    'copy',
    '-movflags',
    '+faststart',
    'output.mp4',
  ]);

  const data = await ffmpeg.readFile('output.mp4');
  const blob = new Blob([data as any], { type: 'video/mp4' });

  try {
    await ffmpeg.deleteFile('video.mp4');
    await ffmpeg.deleteFile('audio.m4a');
    await ffmpeg.deleteFile('output.mp4');
  } catch {
    // ignore cleanup errors
  }

  if (onProgress) onProgress('Saving file...');

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.mp4') ? filename : `${filename}.mp4`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
