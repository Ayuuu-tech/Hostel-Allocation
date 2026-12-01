import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { imageSize } from 'image-size';

const TYPES = [
  { ext: 'jpg', mime: 'image/jpeg', test: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', mime: 'image/png', test: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', mime: 'image/webp', test: (b: Buffer) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
] as const;

export interface CheckedImage {
  ext: string;
  mime: string;
  width: number;
  height: number;
}

/**
 * Accepts only real JPEG/PNG/WebP images, identified by their bytes (never the file name or
 * the browser-supplied type). For 360° tours, also requires an equirectangular (≈2:1) panorama.
 */
export function checkImage(file: { buffer: Buffer; size: number } | undefined, opts: { maxMb: number; panorama?: boolean }): CheckedImage {
  if (!file?.buffer?.length) throw new BadRequestException('Choose an image file to upload');
  if (file.size > opts.maxMb * 1024 * 1024) throw new PayloadTooLargeException(`Images must be ${opts.maxMb} MB or smaller`);
  const type = TYPES.find((t) => t.test(file.buffer));
  if (!type) throw new BadRequestException('Only JPEG, PNG or WebP images are allowed');

  let width = 0;
  let height = 0;
  try {
    ({ width = 0, height = 0 } = imageSize(file.buffer));
  } catch {
    throw new BadRequestException('This image file is damaged or unreadable');
  }
  if (!width || !height) throw new BadRequestException('This image file is damaged or unreadable');

  if (opts.panorama) {
    const ratio = width / height;
    if (ratio < 1.9 || ratio > 2.1) {
      throw new BadRequestException(
        `A 360° tour needs an equirectangular panorama about twice as wide as it is tall (e.g. 4096×2048). This image is ${width}×${height}.`,
      );
    }
    if (width < 2000) throw new BadRequestException(`360° photos should be at least 2000 px wide for a sharp view (this one is ${width} px)`);
  }
  return { ext: type.ext, mime: type.mime, width, height };
}
