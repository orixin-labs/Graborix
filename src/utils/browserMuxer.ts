import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';

let ffmpeg: FFmpeg | null = null;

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

  if (onProgress) onProgress('Downloading 1080p/4K streams...');

  const [videoRes, audioRes] = await Promise.all([
    fetch(videoUrl, { redirect: 'follow' }),
    fetch(audioUrl, { redirect: 'follow' }),
  ]);

  if (!videoRes.ok) {
    throw new Error(`Failed to fetch video stream (${videoRes.status})`);
  }
  if (!audioRes.ok) {
    throw new Error(`Failed to fetch audio stream (${audioRes.status})`);
  }

  const [videoBuf, audioBuf] = await Promise.all([
    videoRes.arrayBuffer(),
    audioRes.arrayBuffer(),
  ]);

  const videoData = new Uint8Array(videoBuf);
  const audioData = new Uint8Array(audioBuf);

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
