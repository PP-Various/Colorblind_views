import type {
  AppSettings,
  ContrastMode,
  ContrastOverride,
  ThemeMode,
  ThemeOverride,
} from '../types';

const STORAGE_KEY = 'colorblind-views-settings';

export const DEFAULT_SETTINGS: AppSettings = {
  themeOverride: null,
  contrastOverride: null,
  cameraVision: 'protan',
  cameraIntensity: 100,
  imageVision: 'protan',
  imageIntensity: 100,
  compareSource: 'camera',
  compareIntensity: 100,
  facingMode: 'environment',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      themeOverride:
        parsed.themeOverride === 'dark' || parsed.themeOverride === 'light'
          ? parsed.themeOverride
          : null,
      contrastOverride:
        parsed.contrastOverride === 'high' || parsed.contrastOverride === 'standard'
          ? parsed.contrastOverride
          : null,
      cameraVision: isValidVision(parsed.cameraVision)
        ? parsed.cameraVision
        : DEFAULT_SETTINGS.cameraVision,
      cameraIntensity: sanitizePercent(parsed.cameraIntensity, DEFAULT_SETTINGS.cameraIntensity),
      imageVision: isValidVision(parsed.imageVision)
        ? parsed.imageVision
        : DEFAULT_SETTINGS.imageVision,
      imageIntensity: sanitizePercent(parsed.imageIntensity, DEFAULT_SETTINGS.imageIntensity),
      compareSource:
        parsed.compareSource === 'image' || parsed.compareSource === 'camera'
          ? parsed.compareSource
          : DEFAULT_SETTINGS.compareSource,
      compareIntensity: sanitizePercent(parsed.compareIntensity, DEFAULT_SETTINGS.compareIntensity),
      facingMode:
        parsed.facingMode === 'user' || parsed.facingMode === 'environment'
          ? parsed.facingMode
          : DEFAULT_SETTINGS.facingMode,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota / private browsing errors
  }
}

export function resolveEffectiveTheme(
  override: ThemeOverride,
  systemPrefersDark: boolean,
): ThemeMode {
  if (override === 'dark' || override === 'light') {
    return override;
  }
  return systemPrefersDark ? 'dark' : 'light';
}

export function resolveEffectiveContrast(
  override: ContrastOverride,
  systemPrefersHighContrast: boolean,
): ContrastMode {
  if (override === 'high' || override === 'standard') {
    return override;
  }
  return systemPrefersHighContrast ? 'high' : 'standard';
}

export function applyThemeToDocument(theme: ThemeMode, contrast: ContrastMode): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.contrast = contrast;

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const surfaceColor =
      theme === 'dark' ? '#0D1515' : contrast === 'high' ? '#F2FBFB' : '#F4FBFB';
    metaTheme.setAttribute('content', surfaceColor);
  }
}

function isValidVision(v: unknown): v is AppSettings['cameraVision'] {
  return v === 'normal' || v === 'protan' || v === 'deutan' || v === 'tritan';
}

function sanitizePercent(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(100, Math.round(v)));
}
