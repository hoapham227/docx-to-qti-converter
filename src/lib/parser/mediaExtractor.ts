import path from 'node:path';
import type { ConversionWarning, MediaAsset } from '@/types/quiz';

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/x-emf': 'emf',
  'image/x-wmf': 'wmf',
};

/**
 * Collects embedded images discovered by Mammoth into normalized `MediaAsset`
 * records placed under `media/` in the QTI archive.
 */
export class MediaCollector {
  private readonly assets: MediaAsset[] = [];
  private readonly warnings: ConversionWarning[] = [];
  private counter = 0;

  registerImage(
    base64: string,
    mimeType: string,
    altText?: string,
  ): MediaAsset {
    this.counter += 1;
    const normalizedMime = mimeType.toLowerCase().trim() || 'image/png';
    const ext = MIME_TO_EXT[normalizedMime] ?? 'bin';
    const id = `media_${this.counter}`;
    const filename = `image_${String(this.counter).padStart(3, '0')}.${ext}`;
    const zipPath = path.posix.join('media', filename);
    const buffer = Buffer.from(base64, 'base64');

    if (ext === 'emf' || ext === 'wmf' || ext === 'bin') {
      this.warnings.push({
        code: 'UNSUPPORTED_MEDIA_FORMAT',
        severity: 'warning',
        location: zipPath,
        message: `Embedded image ${filename} (${normalizedMime}) may not display in Canvas or modern browsers.`,
        suggestion: 'Replace EMF/WMF graphics with PNG or JPEG images in Word.',
      });
    }

    const asset: MediaAsset = {
      id,
      filename,
      zipPath,
      mimeType: normalizedMime,
      byteLength: buffer.byteLength,
      dataBase64: base64,
      ...(altText ? { altText } : {}),
    };

    this.assets.push(asset);
    return asset;
  }

  getAssets(): MediaAsset[] {
    return [...this.assets];
  }

  getWarnings(): ConversionWarning[] {
    return [...this.warnings];
  }
}
