import type { VisionType, VisionTypeInfo } from '../types';

export type Matrix3x3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * Machado, Oliveira & Fernandes (2009)
 * "A Physiologically-based Model for Simulation of Color Vision Deficiency"
 * リニアRGB空間における完全二色覚（severity = 1.0）の 3x3 変換行列。
 * 各行の和が 1.0 になるため、無彩色（白・灰・黒）が正確に保存される。
 */
const IDENTITY_MATRIX: Matrix3x3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const DICHROMACY_MATRICES: Record<Exclude<VisionType, 'normal'>, Matrix3x3> = {
  // 1型 (P型 / Protanopia: L錐体欠損)
  protan: [
    0.152286, 1.052583, -0.204868,
    0.114503, 0.786281, 0.099216,
    -0.003882, -0.048116, 1.051998,
  ],
  // 2型 (D型 / Deuteranopia: M錐体欠損)
  deutan: [
    0.367322, 0.860646, -0.227968,
    0.280085, 0.672501, 0.047413,
    -0.01182, 0.04294, 0.968881,
  ],
  // 3型 (T型 / Tritanopia: S錐体欠損)
  tritan: [
    1.255528, -0.076749, -0.178779,
    -0.078411, 0.930809, 0.147602,
    0.004733, 0.691367, 0.3039,
  ],
};

// 高速 sRGB <-> Linear RGB 変換テーブル (LUT)
const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const LINEAR_LUT_SIZE = 4096;
const LINEAR_TO_SRGB = new Uint8Array(LINEAR_LUT_SIZE + 1);
for (let i = 0; i <= LINEAR_LUT_SIZE; i++) {
  const l = i / LINEAR_LUT_SIZE;
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
}

export function clampIntensity(intensity: number): number {
  if (!Number.isFinite(intensity)) return 100;
  return Math.max(0, Math.min(100, Math.round(intensity)));
}

/**
 * 指定された色覚タイプと強度 (0〜100) に応じたリニアRGB 3x3 変換行列を返す。
 */
export function getSimulationMatrix(vision: VisionType, intensityPercent: number): Matrix3x3 {
  const s = clampIntensity(intensityPercent) / 100;
  if (vision === 'normal' || s <= 0) {
    return IDENTITY_MATRIX;
  }
  const target = DICHROMACY_MATRICES[vision];
  if (s >= 1) {
    return target;
  }
  const inv = 1 - s;
  return [
    inv + s * target[0], s * target[1], s * target[2],
    s * target[3], inv + s * target[4], s * target[5],
    s * target[6], s * target[7], inv + s * target[8],
  ];
}

/**
 * 単一の sRGB カラー (0〜255) を色覚シミュレーション変換する。
 */
export function simulateRgb(
  r: number,
  g: number,
  b: number,
  vision: VisionType,
  intensityPercent: number,
): [number, number, number] {
  const s = clampIntensity(intensityPercent);
  if (vision === 'normal' || s === 0) {
    return [r, g, b];
  }
  const m = getSimulationMatrix(vision, s);
  const lr = SRGB_TO_LINEAR[Math.max(0, Math.min(255, Math.round(r)))];
  const lg = SRGB_TO_LINEAR[Math.max(0, Math.min(255, Math.round(g)))];
  const lb = SRGB_TO_LINEAR[Math.max(0, Math.min(255, Math.round(b)))];

  const outR = m[0] * lr + m[1] * lg + m[2] * lb;
  const outG = m[3] * lr + m[4] * lg + m[5] * lb;
  const outB = m[6] * lr + m[7] * lg + m[8] * lb;

  const idxR = outR <= 0 ? 0 : outR >= 1 ? LINEAR_LUT_SIZE : (outR * LINEAR_LUT_SIZE + 0.5) | 0;
  const idxG = outG <= 0 ? 0 : outG >= 1 ? LINEAR_LUT_SIZE : (outG * LINEAR_LUT_SIZE + 0.5) | 0;
  const idxB = outB <= 0 ? 0 : outB >= 1 ? LINEAR_LUT_SIZE : (outB * LINEAR_LUT_SIZE + 0.5) | 0;

  return [LINEAR_TO_SRGB[idxR], LINEAR_TO_SRGB[idxG], LINEAR_TO_SRGB[idxB]];
}

/**
 * HEX カラー文字列 (#RRGGBB) を色覚シミュレーション後の HEX に変換する。
 */
export function simulateHexColor(
  hex: string,
  vision: VisionType,
  intensityPercent = 100,
): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const [sr, sg, sb] = simulateRgb(r, g, b, vision, intensityPercent);
  return (
    '#' +
    sr.toString(16).padStart(2, '0') +
    sg.toString(16).padStart(2, '0') +
    sb.toString(16).padStart(2, '0')
  ).toUpperCase();
}

/**
 * ピクセル配列 (RGBA Uint8ClampedArray) にインプレースまたは出力先バッファへ色覚フィルターを適用する。
 */
export function applyVisionFilterToPixels(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  vision: VisionType,
  intensityPercent: number,
): void {
  const s = clampIntensity(intensityPercent);
  if (vision === 'normal' || s === 0) {
    if (src !== dst) {
      dst.set(src);
    }
    return;
  }

  const m = getSimulationMatrix(vision, s);
  const m0 = m[0], m1 = m[1], m2 = m[2];
  const m3 = m[3], m4 = m[4], m5 = m[5];
  const m6 = m[6], m7 = m[7], m8 = m[8];
  const len = src.length;
  const toLinear = SRGB_TO_LINEAR;
  const toSrgb = LINEAR_TO_SRGB;
  const scale = LINEAR_LUT_SIZE;

  for (let i = 0; i < len; i += 4) {
    const lr = toLinear[src[i]];
    const lg = toLinear[src[i + 1]];
    const lb = toLinear[src[i + 2]];

    const nr = m0 * lr + m1 * lg + m2 * lb;
    const ng = m3 * lr + m4 * lg + m5 * lb;
    const nb = m6 * lr + m7 * lg + m8 * lb;

    dst[i] = toSrgb[nr <= 0 ? 0 : nr >= 1 ? scale : (nr * scale + 0.5) | 0];
    dst[i + 1] = toSrgb[ng <= 0 ? 0 : ng >= 1 ? scale : (ng * scale + 0.5) | 0];
    dst[i + 2] = toSrgb[nb <= 0 ? 0 : nb >= 1 ? scale : (nb * scale + 0.5) | 0];
    dst[i + 3] = src[i + 3];
  }
}

/**
 * ソース画像/映像をアスペクト比保持の中央クロップ（または全体表示）で Canvas に描画する。
 */
export function drawSourceToCanvas(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  targetWidth: number,
  targetHeight: number,
  options: {
    fit?: 'cover' | 'contain';
    mirrorHorizontal?: boolean;
    backgroundFill?: string;
  } = {},
): boolean {
  const fit = options.fit ?? 'cover';
  const mirror = options.mirrorHorizontal ?? false;

  const srcWidth =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcHeight =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcWidth || !srcHeight || !targetWidth || !targetHeight) {
    return false;
  }

  ctx.save();
  if (options.backgroundFill) {
    ctx.fillStyle = options.backgroundFill;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else {
    ctx.clearRect(0, 0, targetWidth, targetHeight);
  }

  if (mirror) {
    ctx.translate(targetWidth, 0);
    ctx.scale(-1, 1);
  }

  const srcAspect = srcWidth / srcHeight;
  const dstAspect = targetWidth / targetHeight;

  if (fit === 'cover') {
    let sx = 0;
    let sy = 0;
    let sw = srcWidth;
    let sh = srcHeight;

    if (srcAspect > dstAspect) {
      sw = srcHeight * dstAspect;
      sx = (srcWidth - sw) / 2;
    } else {
      sh = srcWidth / dstAspect;
      sy = (srcHeight - sh) / 2;
    }
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
  } else {
    let dx = 0;
    let dy = 0;
    let dw = targetWidth;
    let dh = targetHeight;

    if (srcAspect > dstAspect) {
      dh = targetWidth / srcAspect;
      dy = (targetHeight - dh) / 2;
    } else {
      dw = targetHeight * srcAspect;
      dx = (targetWidth - dw) / 2;
    }
    ctx.drawImage(source, 0, 0, srcWidth, srcHeight, dx, dy, dw, dh);
  }

  ctx.restore();
  return true;
}

/**
 * Canvas 上の描画内容へ色覚フィルターを適用する。
 */
export function applyVisionFilterToCanvas(
  ctx: CanvasRenderingContext2D,
  vision: VisionType,
  intensityPercent: number,
): void {
  const s = clampIntensity(intensityPercent);
  if (vision === 'normal' || s === 0) return;

  const { width, height } = ctx.canvas;
  if (!width || !height) return;

  const imageData = ctx.getImageData(0, 0, width, height);
  applyVisionFilterToPixels(imageData.data, imageData.data, vision, s);
  ctx.putImageData(imageData, 0, 0);
}

/**
 * 4面比較用のソース ImageData から、各色覚タイプの Canvas を一括更新する。
 */
export function renderComparisonCanvases(
  sourceData: ImageData,
  targets: Record<VisionType, CanvasRenderingContext2D | null>,
  intensityPercent: number,
  scratchBuffers?: Partial<Record<Exclude<VisionType, 'normal'>, ImageData>>,
): void {
  const { width, height } = sourceData;
  const normalCtx = targets.normal;
  if (normalCtx) {
    if (normalCtx.canvas.width !== width || normalCtx.canvas.height !== height) {
      normalCtx.canvas.width = width;
      normalCtx.canvas.height = height;
    }
    normalCtx.putImageData(sourceData, 0, 0);
  }

  const types: Array<Exclude<VisionType, 'normal'>> = ['protan', 'deutan', 'tritan'];
  for (const type of types) {
    const ctx = targets[type];
    if (!ctx) continue;
    if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
      ctx.canvas.width = width;
      ctx.canvas.height = height;
    }
    let out = scratchBuffers?.[type];
    if (!out || out.width !== width || out.height !== height) {
      out = ctx.createImageData(width, height);
      if (scratchBuffers) {
        scratchBuffers[type] = out;
      }
    }
    applyVisionFilterToPixels(sourceData.data, out.data, type, intensityPercent);
    ctx.putImageData(out, 0, 0);
  }
}

export const VISION_CHIPS: ReadonlyArray<{ id: VisionType; label: string }> = [
  { id: 'normal', label: '通常' },
  { id: 'protan', label: '1型 (P型)' },
  { id: 'deutan', label: '2型 (D型)' },
  { id: 'tritan', label: '3型 (T型)' },
];

export const VISION_TYPE_DETAILS: ReadonlyArray<VisionTypeInfo> = [
  {
    id: 'protan',
    shortLabel: '1型 (P型)',
    title: '1型色覚 (P型・赤色弱)',
    subtitle: '赤と緑、茶色や黒と赤などの区別がつきにくい見え方です。',
    compareLabel: '1型 (P型)（赤の識別が難しい）',
    compareAlign: 'left',
    description:
      '長波長（赤色光）を感じる L 錐体の働きが弱いか欠けている色覚特性です。赤色が暗くくすんで見えやすく、赤と緑・茶色・黒などの区別が難しくなります。',
    confusionPairs: [
      { label: '赤 と 緑', colorA: '#D93025', colorB: '#1E8E3E' },
      { label: '赤 と 黒', colorA: '#C5221F', colorB: '#202124' },
      { label: 'ピンク と 水色', colorA: '#F48FB1', colorB: '#81D4FA' },
    ],
    designTips: [
      '赤文字の強調だけに頼らず、太字・下線・アイコンを併用する',
      '赤と緑のステータス表示には、形状やテキスト（「正常」「エラー」）を添える',
      '暗い背景上の赤は非常に暗く沈むため、オレンジ寄りの朱色や高明度色を選ぶ',
    ],
    prevalence: '日本人男性の約 1〜1.5%、女性の約 0.02% にみられます。',
  },
  {
    id: 'deutan',
    shortLabel: '2型 (D型)',
    title: '2型色覚 (D型・緑色弱)',
    subtitle: '緑と赤、オレンジと黄緑などの区別がつきにくい見え方です。',
    compareLabel: '2型 (D型)（緑の識別が難しい）',
    compareAlign: 'left',
    description:
      '中波長（緑色光）を感じる M 錐体の働きが弱いか欠けている色覚特性です。先天性色覚特性の中で最も多く、緑と赤、オレンジと黄緑、紫と青などが似た色味に見えます。',
    confusionPairs: [
      { label: '緑 と 赤', colorA: '#188038', colorB: '#D93025' },
      { label: 'オレンジ と 黄緑', colorA: '#F9AB00', colorB: '#9CCC65' },
      { label: '青 と 紫', colorA: '#1A73E8', colorB: '#8E24AA' },
    ],
    designTips: [
      'グラフや路線図は色分けだけでなく、破線・パターン・直接ラベルを組み合わせる',
      '緑と赤の代わりに、青とオレンジなど明度・色相の差が大きい配色を使う',
      '明度差（コントラスト比）をしっかり確保すると識別性が大きく向上する',
    ],
    prevalence: '日本人男性の約 3.5〜4%、女性の約 0.2% にみられ、最も多いタイプです。',
  },
  {
    id: 'tritan',
    shortLabel: '3型 (T型)',
    title: '3型色覚 (T型・青色弱)',
    subtitle: '青と緑、黄色と白やピンクなどの区別がつきにくい見え方です。',
    compareLabel: '3型 (T型)（青黄の識別が難しい）',
    compareAlign: 'left',
    description:
      '短波長（青色光）を感じる S 錐体の働きが弱いか欠けている色覚特性です。青と緑の境界が曖昧になり、黄色は白や淡いピンクに近い色味として感じられやすくなります。',
    confusionPairs: [
      { label: '青 と 緑', colorA: '#1E88E5', colorB: '#00897B' },
      { label: '黄色 と 淡いピンク', colorA: '#FDD835', colorB: '#F8BBD0' },
      { label: '紫 と 濃い赤', colorA: '#7B1FA2', colorB: '#B71C1C' },
    ],
    designTips: [
      '白背景に黄色の文字や線は見えにくいため、濃い縁取りや暗い色を使う',
      '青と緑を並べて分類する場合は、明度差をつけるかラベルを明記する',
      '加齢による水晶体の黄変でも青黄の識別が低下しやすいため、高コントラストが有効',
    ],
    prevalence: '先天性は非常にまれ（約 0.01% 以下）ですが、加齢や眼疾患で後天的に生じることがあります。',
  },
];

export function getVisionLabel(vision: VisionType): string {
  switch (vision) {
    case 'normal':
      return '通常視覚';
    case 'protan':
      return '1型 (P型)';
    case 'deutan':
      return '2型 (D型)';
    case 'tritan':
      return '3型 (T型)';
  }
}
