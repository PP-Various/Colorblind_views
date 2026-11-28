import { describe, expect, it } from 'vitest';
import { resolveEffectiveContrast, resolveEffectiveTheme } from './settings';

describe('theme & contrast resolution', () => {
  it('未設定（null）のときは OS の設定に従う', () => {
    expect(resolveEffectiveTheme(null, false)).toBe('light');
    expect(resolveEffectiveTheme(null, true)).toBe('dark');
    expect(resolveEffectiveContrast(null, false)).toBe('standard');
    expect(resolveEffectiveContrast(null, true)).toBe('high');
  });

  it('アプリ側で明示設定した場合は OS 設定より優先される', () => {
    expect(resolveEffectiveTheme('dark', false)).toBe('dark');
    expect(resolveEffectiveTheme('light', true)).toBe('light');
    expect(resolveEffectiveContrast('high', false)).toBe('high');
    expect(resolveEffectiveContrast('standard', true)).toBe('standard');
  });
});
