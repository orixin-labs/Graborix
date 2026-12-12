export function buildStreamDownloadUrl(
  videoUrl: string,
  filename: string,
  format: 'mp4' | 'm4a' | 'mp3' = 'mp4'
): string {
  if (videoUrl.startsWith('https://dl.orixinlabs.com/stream') || videoUrl.startsWith('http://dl.orixinlabs.com/stream')) {
    return videoUrl;
  }
  const params = new URLSearchParams({
    url: videoUrl,
    filename: filename || 'graborix_media',
    ext: format === 'm4a' ? 'm4a' : 'mp4',
  });

  return `/api/stream?${params.toString()}`;
}

export function triggerStreamDownload(
  videoUrl: string,
  filename: string,
  format: 'mp4' | 'm4a' | 'mp3' = 'mp4'
): void {
  const streamEndpoint = buildStreamDownloadUrl(videoUrl, filename, format);

  const anchor = document.createElement('a');
  anchor.href = streamEndpoint;
  anchor.rel = 'noopener';
  if (videoUrl.startsWith('https://dl.orixinlabs.com/stream') || videoUrl.startsWith('http://dl.orixinlabs.com/stream')) {
    anchor.setAttribute('download', `${filename || 'graborix_media'}.${format === 'm4a' ? 'm4a' : 'mp4'}`);
  }
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export async function readClipboardText(): Promise<string> {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    throw new Error('Clipboard access is not supported in this browser.');
  }
  return navigator.clipboard.readText();
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export {
  extractAudioFromVideo,
  extractAudioFromVideoM4A,
  downloadBlob,
  type AudioExtractionProgress,
  type AudioExtractionResult,
} from './audioExtractor';