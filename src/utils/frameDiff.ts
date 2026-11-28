const DIFF_WIDTH = 64;
const DIFF_HEIGHT = 48;

export function extractDownsampledGray(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  scratchCanvas: HTMLCanvasElement
): Uint8Array | null {
  const ctx = scratchCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  scratchCanvas.width = DIFF_WIDTH;
  scratchCanvas.height = DIFF_HEIGHT;

  if (source instanceof HTMLVideoElement) {
    if (source.readyState < 2 || source.videoWidth === 0) return null;
  } else if (source instanceof HTMLImageElement) {
    if (!source.complete || source.naturalWidth === 0) return null;
  }

  ctx.drawImage(source, 0, 0, DIFF_WIDTH, DIFF_HEIGHT);
  const { data } = ctx.getImageData(0, 0, DIFF_WIDTH, DIFF_HEIGHT);
  const gray = new Uint8Array(DIFF_WIDTH * DIFF_HEIGHT);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    // Perceived luminance
    gray[p] = Math.round(
      data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
    );
  }
  return gray;
}

/**
 * Returns percentage [0..100] of normalized scene luminance difference.
 */
export function computeFrameDelta(
  prev: Uint8Array | null,
  curr: Uint8Array
): number {
  if (!prev || prev.length !== curr.length) return 100;
  let totalDiff = 0;
  let changedPixels = 0;
  for (let i = 0; i < curr.length; i++) {
    const diff = Math.abs(curr[i] - prev[i]);
    totalDiff += diff;
    if (diff > 18) changedPixels++;
  }
  const meanDiff = totalDiff / curr.length; // 0..255
  const changedRatio = (changedPixels / curr.length) * 100;
  // Weighted blend of global shift and local motion
  return Math.min(100, Math.round((meanDiff / 255) * 120 + changedRatio * 0.55));
}

export function captureJpegBase64(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  maxWidth = 960,
  quality = 0.82
): string | null {
  let srcW = 0;
  let srcH = 0;

  if (source instanceof HTMLVideoElement) {
    if (source.readyState < 2 || source.videoWidth === 0) return null;
    srcW = source.videoWidth;
    srcH = source.videoHeight;
  } else if (source instanceof HTMLImageElement) {
    if (!source.complete || source.naturalWidth === 0) return null;
    srcW = source.naturalWidth;
    srcH = source.naturalHeight;
  } else {
    srcW = source.width;
    srcH = source.height;
  }

  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(source, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : null;
}
