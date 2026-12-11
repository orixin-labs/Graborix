export interface AudioExtractionProgress {
  stage: 'fetching' | 'decoding' | 'encoding' | 'complete' | 'error';
  progress: number;
  message?: string;
}

export interface AudioExtractionResult {
  blob: Blob;
  format: 'wav' | 'm4a';
  filename: string;
}

function createWavHeader(
  sampleRate: number,
  numChannels: number,
  bitsPerSample: number,
  dataLength: number
): ArrayBuffer {
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * numChannels * bitsPerSample) / 8, true);
  view.setUint16(32, (numChannels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  return buffer;
}

async function decodeAudioToPcm(
  audioContext: AudioContext,
  arrayBuffer: ArrayBuffer
): Promise<{ channelData: Float32Array[]; sampleRate: number }> {
  const audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0));
  const channelData: Float32Array[] = [];
  for (let i = 0; i < audioBuffer.numberOfChannels; i++) {
    channelData.push(audioBuffer.getChannelData(i));
  }
  return { channelData, sampleRate: audioBuffer.sampleRate };
}

function interleaveChannels(channelData: Float32Array[]): Float32Array {
  if (channelData.length === 1) return channelData[0];

  const length = channelData[0].length;
  const interleaved = new Float32Array(length * channelData.length);
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < channelData.length; ch++) {
      interleaved[i * channelData.length + ch] = channelData[ch][i];
    }
  }
  return interleaved;
}

function floatTo16BitPCM(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return output;
}

export async function extractAudioFromVideo(
  videoUrl: string,
  filename: string,
  onProgress?: (progress: AudioExtractionProgress) => void
): Promise<AudioExtractionResult> {
  const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();

  try {
    onProgress?.({ stage: 'fetching', progress: 0.1, message: 'Fetching video...' });

    const response = await fetch(videoUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch video: ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    onProgress?.({ stage: 'decoding', progress: 0.3, message: 'Decoding audio...' });

    const { channelData, sampleRate } = await decodeAudioToPcm(audioContext, arrayBuffer);
    onProgress?.({ stage: 'encoding', progress: 0.6, message: 'Encoding WAV...' });

    const interleaved = interleaveChannels(channelData);
    const pcm16 = floatTo16BitPCM(interleaved);
    const wavHeader = createWavHeader(sampleRate, channelData.length, 16, pcm16.byteLength);

    const pcm16Array = new Uint8Array(pcm16.buffer as ArrayBuffer);
    const wavBlob = new Blob([wavHeader, pcm16Array], { type: 'audio/wav' });

    onProgress?.({ stage: 'complete', progress: 1, message: 'Audio ready' });

    return {
      blob: wavBlob,
      format: 'wav',
      filename: filename.replace(/\.[^.]+$/, '') + '.wav',
    };
  } catch (error) {
    onProgress?.({
      stage: 'error',
      progress: 0,
      message: error instanceof Error ? error.message : 'Audio extraction failed',
    });
    throw error;
  } finally {
    await audioContext.close();
  }
}

export async function extractAudioFromVideoM4A(
  videoUrl: string,
  filename: string,
  onProgress?: (progress: AudioExtractionProgress) => void
): Promise<AudioExtractionResult> {
  try {
    onProgress?.({ stage: 'fetching', progress: 0.1, message: 'Fetching audio stream...' });

    const response = await fetch(videoUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch audio: ${response.status}`);
    }

    const blob = await response.blob();
    const isM4A = blob.type.includes('mp4') || blob.type.includes('m4a') || blob.type.includes('aac');

    onProgress?.({ stage: 'complete', progress: 1, message: 'Audio ready' });

    return {
      blob,
      format: isM4A ? 'm4a' : 'wav',
      filename: filename.replace(/\.[^.]+$/, '') + (isM4A ? '.m4a' : '.wav'),
    };
  } catch (error) {
    onProgress?.({
      stage: 'error',
      progress: 0,
      message: error instanceof Error ? error.message : 'Audio extraction failed',
    });
    throw error;
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}