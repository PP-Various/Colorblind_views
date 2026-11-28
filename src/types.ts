export type TabId = 'camera' | 'image' | 'compare' | 'info';

export type VisionType = 'normal' | 'protan' | 'deutan' | 'tritan';

export type CompareSource = 'camera' | 'image';

export type ThemeMode = 'light' | 'dark';
export type ContrastMode = 'standard' | 'high';

export type ThemeOverride = ThemeMode | null;
export type ContrastOverride = ContrastMode | null;

export interface AppSettings {
  themeOverride: ThemeOverride;
  contrastOverride: ContrastOverride;
  cameraVision: VisionType;
  cameraIntensity: number;
  imageVision: VisionType;
  imageIntensity: number;
  compareSource: CompareSource;
  compareIntensity: number;
  facingMode: 'environment' | 'user';
}

export interface StoredImageRecord {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  createdAt: number;
  blob: Blob;
}

export interface VisionTypeInfo {
  id: Exclude<VisionType, 'normal'>;
  shortLabel: string;
  title: string;
  subtitle: string;
  compareLabel: string;
  compareAlign: 'left' | 'center';
  description: string;
  confusionPairs: Array<{ label: string; colorA: string; colorB: string }>;
  designTips: string[];
  prevalence: string;
}
