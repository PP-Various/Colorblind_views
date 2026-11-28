import type { VisionType } from '../types';
import { applyVisionFilterToPixels, drawSourceToCanvas, getVisionLabel } from './colorVision';

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25MB

export function validateImageFile(file: File): string | null {
  if (!file.type.startsWith('image/')) {
    return '画像ファイル（PNG・JPEG・WebP など）を選択してください。';
  }
  if (file.size === 0) {
    return '空のファイルは読み込めません。';
  }
  if (file.size > MAX_FILE_BYTES) {
    return 'ファイルサイズが大きすぎます（25MB 以下の画像を選択してください）。';
  }
  return null;
}

export function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('画像のデコードに失敗しました。別の画像をお試しください。'));
    };
    img.src = url;
  });
}

export function downloadCanvasAsPng(canvas: HTMLCanvasElement, filename: string): void {
  const safeName = filename.endsWith('.png') ? filename : `${filename}.png`;
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

/**
 * 読み込んだ元画像をフル解像度（長辺最大 2048px）でフィルター適用し、PNG ダウンロードする。
 */
export function exportFilteredImage(
  source: HTMLImageElement | HTMLCanvasElement,
  vision: VisionType,
  intensity: number,
  baseName: string,
): void {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (!srcW || !srcH) return;

  const maxSide = 2048;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.drawImage(source, 0, 0, w, h);
  if (vision !== 'normal' && intensity > 0) {
    const data = ctx.getImageData(0, 0, w, h);
    applyVisionFilterToPixels(data.data, data.data, vision, intensity);
    ctx.putImageData(data, 0, 0);
  }

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const suffix = vision === 'normal' ? 'normal' : `${vision}-${intensity}pct`;
  downloadCanvasAsPng(out, `${baseName}_${suffix}_${stamp}.png`);
}

/**
 * 4画面（通常・1型・2型・3型）を1枚の比較シート PNG として書き出す。
 */
export function exportComparisonSheet(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  intensity: number,
  mirrorHorizontal: boolean,
): void {
  const cellW = 760;
  const cellH = 300;
  const pad = 24;
  const gap = 16;
  const headerH = 64;
  const totalW = cellW + pad * 2;
  const totalH = headerH + cellH * 4 + gap * 3 + pad * 2;

  const sheet = document.createElement('canvas');
  sheet.width = totalW;
  sheet.height = totalH;
  const ctx = sheet.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.fillStyle = '#0D1515';
  ctx.fillRect(0, 0, totalW, totalH);

  ctx.fillStyle = '#DCE4E4';
  ctx.font = '600 26px "Inter", "Noto Sans JP", sans-serif';
  ctx.fillText(`Colorblind views — 4視覚比較（強度 ${intensity}%）`, pad, pad + 34);

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = cellW;
  srcCanvas.height = cellH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return;

  const ok = drawSourceToCanvas(srcCtx, source, cellW, cellH, {
    fit: 'cover',
    mirrorHorizontal,
  });
  if (!ok) return;

  const baseData = srcCtx.getImageData(0, 0, cellW, cellH);
  const rows: Array<{ vision: VisionType; title: string }> = [
    { vision: 'normal', title: '通常視覚（元の色合い）' },
    { vision: 'protan', title: `${getVisionLabel('protan')}（赤の識別が難しい）` },
    { vision: 'deutan', title: `${getVisionLabel('deutan')}（緑の識別が難しい）` },
    { vision: 'tritan', title: `${getVisionLabel('tritan')}（青黄の識別が難しい）` },
  ];

  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = cellW;
  tmpCanvas.height = cellH;
  const tmpCtx = tmpCanvas.getContext('2d');
  if (!tmpCtx) return;

  rows.forEach((row, index) => {
    const y = headerH + pad + index * (cellH + gap);
    const outData = tmpCtx.createImageData(cellW, cellH);
    applyVisionFilterToPixels(baseData.data, outData.data, row.vision, intensity);
    tmpCtx.putImageData(outData, 0, 0);

    ctx.save();
    roundRect(ctx, pad, y, cellW, cellH, 20);
    ctx.clip();
    ctx.drawImage(tmpCanvas, pad, y);

    const scrim = ctx.createLinearGradient(0, y, 0, y + 84);
    scrim.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    scrim.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = scrim;
    ctx.fillRect(pad, y, cellW, 84);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 22px "Inter", "Noto Sans JP", sans-serif';
    ctx.fillText(row.title, pad + 20, y + 38);
    ctx.restore();
  });

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadCanvasAsPng(sheet, `colorblind-compare_${intensity}pct_${stamp}.png`);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
