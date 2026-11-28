import { describe, expect, it } from 'vitest';
import {
  applyVisionFilterToPixels,
  clampIntensity,
  getSimulationMatrix,
  simulateHexColor,
  simulateRgb,
} from './colorVision';

describe('colorVision simulation engine', () => {
  it('通常視覚および強度0%では入力RGBを完全に保持する', () => {
    expect(simulateRgb(220, 45, 90, 'normal', 100)).toEqual([220, 45, 90]);
    expect(simulateRgb(220, 45, 90, 'protan', 0)).toEqual([220, 45, 90]);
    expect(simulateRgb(220, 45, 90, 'deutan', 0)).toEqual([220, 45, 90]);
    expect(simulateRgb(220, 45, 90, 'tritan', 0)).toEqual([220, 45, 90]);
  });

  it('すべての色覚タイプ・強度で無彩色（黒・灰・白）を保存する', () => {
    const types = ['protan', 'deutan', 'tritan'] as const;
    const levels = [0, 128, 255];
    for (const type of types) {
      for (const level of levels) {
        const [r, g, b] = simulateRgb(level, level, level, type, 100);
        expect(Math.abs(r - level)).toBeLessThanOrEqual(1);
        expect(Math.abs(g - level)).toBeLessThanOrEqual(1);
        expect(Math.abs(b - level)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('各変換行列の行和が常に 1.0 に近い（白色点保存）', () => {
    const types = ['protan', 'deutan', 'tritan'] as const;
    for (const type of types) {
      for (const intensity of [25, 50, 75, 100]) {
        const m = getSimulationMatrix(type, intensity);
        expect(m[0] + m[1] + m[2]).toBeCloseTo(1, 5);
        expect(m[3] + m[4] + m[5]).toBeCloseTo(1, 5);
        expect(m[6] + m[7] + m[8]).toBeCloseTo(1, 5);
      }
    }
  });

  it('1型・2型で赤と緑の色差が大きく縮小する', () => {
    const redP = simulateRgb(220, 40, 40, 'protan', 100);
    const greenP = simulateRgb(40, 180, 40, 'protan', 100);
    // 変換前は R-G 差が非常に大きい（+180 vs -140）が、1型変換後はどちらも R≈G（黄系）に近づく
    expect(Math.abs(redP[0] - redP[1])).toBeLessThan(35);
    expect(Math.abs(greenP[0] - greenP[1])).toBeLessThan(35);

    const redD = simulateRgb(220, 40, 40, 'deutan', 100);
    const greenD = simulateRgb(40, 180, 40, 'deutan', 100);
    expect(Math.abs(redD[0] - redD[1])).toBeLessThan(45);
    expect(Math.abs(greenD[0] - greenD[1])).toBeLessThan(45);
  });

  it('ピクセルバッファ変換がアルファチャンネルを保持する', () => {
    const src = new Uint8ClampedArray([255, 0, 0, 200, 0, 255, 0, 128]);
    const dst = new Uint8ClampedArray(src.length);
    applyVisionFilterToPixels(src, dst, 'protan', 100);

    expect(dst[3]).toBe(200);
    expect(dst[7]).toBe(128);
    expect(dst[0]).not.toBe(255);
  });

  it('HEX変換と強度クランプが正しく動作する', () => {
    expect(clampIntensity(-20)).toBe(0);
    expect(clampIntensity(150)).toBe(100);
    expect(clampIntensity(Number.NaN)).toBe(100);
    expect(simulateHexColor('#FFFFFF', 'tritan', 100)).toBe('#FFFFFF');
    expect(simulateHexColor('#D93025', 'protan', 100)).toMatch(/^#[0-9A-F]{6}$/);
  });
});
