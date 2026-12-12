import type { MP4BoxBuffer, ISOFile } from 'mp4box';
import type { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { buildStreamDownloadUrl } from '../lib/downloader';

/**
 * Demuxes the native AAC audio track out of an MP4 stream (no re-encoding)
 * and saves it as a standalone .m4a file.
 */
export async function extractM4aFromMp4Stream(
  mp4FetchUrl: string,
  filename: string,
  onProgress?: (status: string) => void
): Promise<void> {
  onProgress?.('Fetching video stream...');

  // Route through the same-origin stream proxy to avoid CORS errors,
  // unless the URL already points at the dl.orixinlabs.com stream endpoint.
  const fetchUrl =
    mp4FetchUrl.startsWith('/api/stream') ||
    mp4FetchUrl.startsWith('https://dl.orixinlabs.com/stream') ||
    mp4FetchUrl.startsWith('http://dl.orixinlabs.com/stream')
      ? mp4FetchUrl
      : buildStreamDownloadUrl(mp4FetchUrl, 'graborix_audio_source', 'mp4');

  const res = await fetch(fetchUrl, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Could not fetch the video stream to extract audio (HTTP ${res.status}). Please try again.`);
  }
  const buffer = await res.arrayBuffer();

  onProgress?.('Demuxing audio track...');

  const { createFile } = await import('mp4box');
  const { Muxer: MuxerCtor, ArrayBufferTarget: ArrayBufferTargetCtor } = await import('mp4-muxer');

  const m4aBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const file: ISOFile = createFile();
    let settled = false;
    let muxer: Muxer<ArrayBufferTarget> | null = null;
    let ready = false;
    const state = {
      get muxer() { return muxer; },
      set muxer(v) { muxer = v; },
      get ready() { return ready; },
      set ready(v) { ready = v; },
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error('Audio extraction failed'));
    };

    file.onError = fail;

    file.onReady = (info) => {
      try {
        const audioTrack = info.audioTracks[0];
        if (!audioTrack) {
          fail(
            new Error(
              'This video has no audio track to extract (it may be a muted video or GIF). Try another post with sound.'
            )
          );
          return;
        }

        const codec = (audioTrack.codec || '').toLowerCase();
        if (codec.includes('opus')) {
          fail(new Error('This audio track is Opus, which cannot be muxed into M4A. Only AAC audio is supported.'));
          return;
        }
        if (!codec.includes('mp4a') && !codec.includes('aac')) {
          fail(new Error(`Unsupported audio codec (${audioTrack.codec || 'unknown'}) — only AAC audio can be saved as M4A.`));
          return;
        }

        const sampleRate = audioTrack.audio?.sample_rate || 44100;
        const numberOfChannels = audioTrack.audio?.channel_count || 2;
        const timescale = audioTrack.timescale || sampleRate;

        onProgress?.('Muxing M4A...');

        state.muxer = new MuxerCtor({
          target: new ArrayBufferTargetCtor(),
          audio: { codec: 'aac', sampleRate, numberOfChannels },
          fastStart: 'in-memory',
          firstTimestampBehavior: 'offset',
        });

        const activeMuxer = state.muxer;
        file.onSamples = (_id, _user, samples) => {
          for (const sample of samples) {
            if (!sample.data) continue;
            activeMuxer.addAudioChunkRaw(
              sample.data,
              'key',
              sample.cts / timescale,
              sample.duration / timescale
            );
          }
        };

        file.setExtractionOptions(audioTrack.id, null, { nbSamples: 1000 });
        file.start();
        state.ready = true;
      } catch (err) {
        fail(err);
      }
    };

    const mp4Buffer = buffer as MP4BoxBuffer;
    mp4Buffer.fileStart = 0;
    file.appendBuffer(mp4Buffer);
    file.flush();

    if (settled) return;
    if (!state.ready || !state.muxer) {
      fail(new Error('Could not read this video file. It may be incomplete or in an unsupported format.'));
      return;
    }

    state.muxer.finalize();
    settled = true;
    resolve(state.muxer.target.buffer);
  });

  const blob = new Blob([m4aBuffer], { type: 'audio/mp4' });
  const base = (filename || 'graborix_audio').replace(/\.[^.]+$/, '');
  const m4aName = `${base}.m4a`;

  onProgress?.('Saving M4A...');

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = m4aName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
