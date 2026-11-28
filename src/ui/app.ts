import type { MdDialog } from '@material/web/dialog/dialog.js';
import type { MdFilterChip } from '@material/web/chips/filter-chip.js';
import type { MdSwitch } from '@material/web/switch/switch.js';

import { CameraController, type CameraState } from '../engine/camera';
import {
  VISION_TYPE_DETAILS,
  applyVisionFilterToCanvas,
  drawSourceToCanvas,
  getVisionLabel,
  renderComparisonCanvases,
  simulateHexColor,
} from '../engine/colorVision';
import {
  downloadCanvasAsPng,
  exportComparisonSheet,
  exportFilteredImage,
  loadImageFromBlob,
  validateImageFile,
} from '../engine/imageUtils';
import {
  clearAllImageRecords,
  deleteImageRecord,
  listImageRecords,
  saveImageRecord,
} from '../storage/imageDb';
import {
  applyThemeToDocument,
  loadSettings,
  resolveEffectiveContrast,
  resolveEffectiveTheme,
  saveSettings,
} from '../storage/settings';
import type { AppSettings, CompareSource, StoredImageRecord, TabId, VisionType } from '../types';
import { renderAppShell } from './templates';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const VALID_TABS: readonly TabId[] = ['camera', 'image', 'compare', 'info'];
const LONG_PRESS_DURATION_MS = 1000;
const LONG_PRESS_MOVE_THRESHOLD_PX = 14;

export class ColorblindViewsApp {
  private root: HTMLElement;
  private settings: AppSettings;
  private activeTab: TabId = 'camera';

  // Camera state
  private camera: CameraController;
  private cameraPaused = false;
  private cameraHoldOriginal = false;
  private frozenFrameCanvas: HTMLCanvasElement;
  private hasFrozenFrame = false;
  private renderLoopId: number | null = null;

  // Image state (persisted in IndexedDB)
  private storedImages: StoredImageRecord[] = [];
  private activeImageId: string | null = null;
  private loadedImage: HTMLImageElement | null = null;
  private imageFitMode: 'cover' | 'contain' = 'cover';
  private imageHoldOriginal = false;
  private historyThumbUrls: string[] = [];

  // Fullscreen preview state ('camera' | 'image' | null)
  private fullscreenMode: 'camera' | 'image' | null = null;

  // Compare rendering scratchpad
  private compareSourceCanvas: HTMLCanvasElement;
  private compareScratch: Partial<Record<Exclude<VisionType, 'normal'>, ImageData>> = {};
  private compareZoomVision: VisionType | null = null;

  // Theme media queries
  private darkMql = window.matchMedia('(prefers-color-scheme: dark)');
  private contrastMql = window.matchMedia('(prefers-contrast: more)');

  // Detail & confirm dialog state
  private currentDetailVision: Exclude<VisionType, 'normal'> | null = null;
  private confirmCallback: (() => Promise<void> | void) | null = null;

  // Snackbar timer
  private snackbarTimer: number | null = null;

  // PWA install prompt
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

  // History navigation guard
  private isHandlingPopstate = false;

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
    this.frozenFrameCanvas = document.createElement('canvas');
    this.compareSourceCanvas = document.createElement('canvas');
    this.camera = new CameraController(this.settings.facingMode, (state) => {
      this.handleCameraStateChange(state);
    });
  }

  async mount(): Promise<void> {
    this.root.innerHTML = renderAppShell();
    this.applyCurrentTheme();
    this.bindThemeListeners();
    this.bindScrollElevation();
    this.bindNavigation();
    this.bindCameraControls();
    this.bindImageControls();
    this.bindCompareControls();
    this.bindInfoControls();
    this.bindFullscreenOverlay();
    this.bindDialogs();
    this.bindPwaInstallPrompt();
    this.bindVisibilityLifecycle();

    this.syncControlsFromSettings();

    // 初期URLハッシュまたはデフォルトタブ設定
    const hashTab = this.parseTabFromHash();
    this.activeTab = hashTab;
    history.replaceState({ tab: this.activeTab }, '', `#${this.activeTab}`);
    this.updateActiveScreenUI(this.activeTab, false);

    // IndexedDB から保存済み画像を復元
    await this.hydrateStoredImages();

    // カメラまたは比較タブ（カメラソース）が初期画面ならカメラ開始
    if (this.shouldCameraRun()) {
      void this.camera.start(this.settings.facingMode);
    }
    this.startRenderLoop();
  }

  // ==========================================================================
  // Theme & Contrast Management (OS default + user override)
  // ==========================================================================
  private applyCurrentTheme(): void {
    const theme = resolveEffectiveTheme(this.settings.themeOverride, this.darkMql.matches);
    const contrast = resolveEffectiveContrast(
      this.settings.contrastOverride,
      this.contrastMql.matches,
    );
    applyThemeToDocument(theme, contrast);

    const darkSwitch = this.el<MdSwitch>('#switch-dark-mode');
    const contrastSwitch = this.el<MdSwitch>('#switch-high-contrast');
    const darkStatus = this.el<HTMLElement>('#dark-mode-status');
    const contrastStatus = this.el<HTMLElement>('#high-contrast-status');

    darkSwitch.selected = theme === 'dark';
    contrastSwitch.selected = contrast === 'high';

    darkStatus.textContent = theme === 'dark' ? 'ダークモード' : 'ライトモード';
    contrastStatus.textContent = contrast === 'high' ? '高コントラスト' : '標準コントラスト';
  }

  private bindThemeListeners(): void {
    const onSystemChange = () => this.applyCurrentTheme();
    this.darkMql.addEventListener('change', onSystemChange);
    this.contrastMql.addEventListener('change', onSystemChange);
  }

  private persistSettings(): void {
    saveSettings(this.settings);
  }

  // ==========================================================================
  // M3 Expressive Slider Helper
  // ==========================================================================
  private setExpressiveSliderValue(sliderId: string, valueId: string, percent: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const input = this.el<HTMLInputElement>(`#${sliderId}`);
    const wrap = this.el<HTMLElement>(`#${sliderId}-wrap`);
    const label = this.el<HTMLElement>(`#${valueId}`);

    input.value = String(clamped);
    wrap.style.setProperty('--slider-ratio', String(clamped / 100));
    wrap.classList.toggle('is-at-max', clamped >= 94);
    label.textContent = `${clamped}%`;
  }

  // ==========================================================================
  // 1-second Long-Press Helper (prevents flickering on taps)
  // ==========================================================================
  private bindLongPress(
    element: HTMLElement,
    canTrigger: () => boolean,
    onStart: () => void,
    onEnd: () => void,
  ): void {
    let timerId: number | null = null;
    let active = false;
    let startX = 0;
    let startY = 0;

    const cancelTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const finish = () => {
      cancelTimer();
      if (active) {
        active = false;
        onEnd();
      }
    };

    element.addEventListener('pointerdown', (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, md-filled-tonal-button, md-icon-button')) {
        return;
      }
      if (!canTrigger()) return;

      cancelTimer();
      startX = e.clientX;
      startY = e.clientY;

      timerId = window.setTimeout(() => {
        timerId = null;
        if (!canTrigger()) return;
        active = true;
        if (typeof navigator.vibrate === 'function') {
          navigator.vibrate(15);
        }
        onStart();
      }, LONG_PRESS_DURATION_MS);
    });

    element.addEventListener('pointermove', (e: PointerEvent) => {
      if (timerId === null) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_THRESHOLD_PX) {
        cancelTimer();
      }
    });

    element.addEventListener('pointerup', finish);
    element.addEventListener('pointerleave', finish);
    element.addEventListener('pointercancel', finish);
    element.addEventListener('contextmenu', (e) => {
      if (active || timerId !== null) {
        e.preventDefault();
      }
    });
  }

  // ==========================================================================
  // Navigation & History API (Back gesture reverses transition)
  // ==========================================================================
  private parseTabFromHash(): TabId {
    const raw = window.location.hash.replace('#', '') as TabId;
    return VALID_TABS.includes(raw) ? raw : 'camera';
  }

  private bindNavigation(): void {
    const navButtons = this.root.querySelectorAll<HTMLButtonElement>('[data-nav-tab]');
    navButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.navTab as TabId;
        if (target) {
          this.navigateTo(target);
        }
      });
    });

    window.addEventListener('popstate', (event) => {
      // 全画面拡大が開いていれば先に閉じる
      if (this.fullscreenMode !== null) {
        this.isHandlingPopstate = true;
        this.closeFullscreen(false);
        this.isHandlingPopstate = false;
        return;
      }

      // ダイアログが開いていれば先に閉じる
      const openDialog = this.getOpenDialog();
      if (openDialog) {
        this.isHandlingPopstate = true;
        openDialog.close();
        this.isHandlingPopstate = false;
        return;
      }

      const stateTab = (event.state as { tab?: TabId } | null)?.tab;
      const target = stateTab && VALID_TABS.includes(stateTab) ? stateTab : this.parseTabFromHash();
      if (target !== this.activeTab) {
        this.switchTabInternal(target, true);
      }
    });
  }

  private navigateTo(tab: TabId): void {
    if (tab === this.activeTab) return;
    history.pushState({ tab }, '', `#${tab}`);
    this.switchTabInternal(tab, false);
  }

  private switchTabInternal(tab: TabId, isReverse: boolean): void {
    this.activeTab = tab;
    this.updateActiveScreenUI(tab, isReverse);

    if (this.shouldCameraRun()) {
      const status = this.camera.getState().status;
      if (status === 'idle') {
        void this.camera.start(this.settings.facingMode);
      }
    } else if (tab === 'info') {
      this.camera.stop();
    }

    if (tab === 'image') {
      this.renderImageCanvas();
    } else if (tab === 'compare') {
      this.updateCompareBannerState();
      if (this.settings.compareSource === 'image') {
        this.renderCompareFromImage();
      }
    }
  }

  private updateActiveScreenUI(tab: TabId, isReverse: boolean): void {
    const screens = this.root.querySelectorAll<HTMLElement>('[data-screen]');
    screens.forEach((screen) => {
      const active = screen.dataset.screen === tab;
      screen.classList.toggle('is-reverse-enter', active && isReverse);
      screen.classList.toggle('is-active', active);
      screen.setAttribute('aria-hidden', active ? 'false' : 'true');
    });

    const navButtons = this.root.querySelectorAll<HTMLButtonElement>('[data-nav-tab]');
    navButtons.forEach((btn) => {
      const selected = btn.dataset.navTab === tab;
      btn.classList.toggle('is-selected', selected);
      if (selected) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    const compareIcon = this.el<HTMLElement>('[data-nav-icon="compare"]');
    compareIcon.textContent = tab === 'compare' ? 'view_cozy' : 'grid_view';
  }

  private bindScrollElevation(): void {
    const scrollers = this.root.querySelectorAll<HTMLElement>('[data-scroll-container]');
    scrollers.forEach((scroller) => {
      const name = scroller.dataset.scrollContainer;
      const topBar = this.root.querySelector<HTMLElement>(`[data-topbar="${name}"]`);
      if (!topBar) return;
      scroller.addEventListener(
        'scroll',
        () => {
          topBar.classList.toggle('is-scrolled', scroller.scrollTop > 4);
        },
        { passive: true },
      );
    });
  }

  // ==========================================================================
  // Controls Sync
  // ==========================================================================
  private syncControlsFromSettings(): void {
    this.setChipGroupSelected('camera', this.settings.cameraVision);
    this.setChipGroupSelected('image', this.settings.imageVision);

    this.setExpressiveSliderValue(
      'camera-intensity-slider',
      'camera-intensity-value',
      this.settings.cameraIntensity,
    );
    this.setExpressiveSliderValue(
      'image-intensity-slider',
      'image-intensity-value',
      this.settings.imageIntensity,
    );
    this.setExpressiveSliderValue(
      'compare-intensity-slider',
      'compare-intensity-value',
      this.settings.compareIntensity,
    );

    this.syncCompareSourceChips();
  }

  private setChipGroupSelected(group: 'camera' | 'image', vision: VisionType): void {
    const chips = this.root.querySelectorAll<MdFilterChip>(`[data-chip-group="${group}"]`);
    chips.forEach((chip) => {
      chip.selected = chip.dataset.vision === vision;
    });
  }

  // ==========================================================================
  // Fullscreen Expanded Preview (Camera & Image)
  // ==========================================================================
  private bindFullscreenOverlay(): void {
    const overlay = this.el<HTMLElement>('#fullscreen-overlay');
    const collapseBtn = this.el<HTMLElement>('#btn-fullscreen-collapse');

    collapseBtn.addEventListener('click', () => this.closeFullscreen(true));

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.fullscreenMode !== null) {
        this.closeFullscreen(true);
      }
    });

    // 全画面中も 1 秒長押しで通常視覚を一時確認可能
    this.bindLongPress(
      overlay,
      () => this.fullscreenMode !== null,
      () => {
        if (this.fullscreenMode === 'camera') {
          this.cameraHoldOriginal = true;
          if (this.cameraPaused && this.hasFrozenFrame) {
            this.renderFullscreenFrame();
          }
        } else if (this.fullscreenMode === 'image') {
          this.imageHoldOriginal = true;
          this.renderFullscreenFrame();
        }
      },
      () => {
        if (this.fullscreenMode === 'camera') {
          this.cameraHoldOriginal = false;
          if (this.cameraPaused && this.hasFrozenFrame) {
            this.renderFullscreenFrame();
          }
        } else if (this.fullscreenMode === 'image') {
          this.imageHoldOriginal = false;
          this.renderFullscreenFrame();
        }
      },
    );
  }

  private openFullscreen(mode: 'camera' | 'image'): void {
    if (mode === 'camera' && this.camera.getState().status !== 'active' && !this.hasFrozenFrame) {
      return;
    }
    if (mode === 'image' && !this.loadedImage) {
      return;
    }

    this.fullscreenMode = mode;
    const overlay = this.el<HTMLElement>('#fullscreen-overlay');
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    history.pushState({ tab: this.activeTab, fullscreen: true }, '', `#${this.activeTab}`);

    this.renderFullscreenFrame();
  }

  private closeFullscreen(syncHistory: boolean): void {
    if (this.fullscreenMode === null) return;
    this.fullscreenMode = null;
    this.cameraHoldOriginal = false;
    this.imageHoldOriginal = false;

    const overlay = this.el<HTMLElement>('#fullscreen-overlay');
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');

    if (syncHistory && !this.isHandlingPopstate && history.state?.fullscreen) {
      history.back();
    }

    if (this.activeTab === 'image' && this.loadedImage) {
      this.renderImageCanvas();
    } else if (this.activeTab === 'camera' && this.cameraPaused && this.hasFrozenFrame) {
      this.renderFrozenCameraFrame();
    }
  }

  private renderFullscreenFrame(): void {
    if (this.fullscreenMode === null) return;
    const overlay = this.el<HTMLElement>('#fullscreen-overlay');
    const canvas = this.el<HTMLCanvasElement>('#fullscreen-canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const maxSide = this.fullscreenMode === 'image' ? 1080 : 720;
    const { width, height } = this.computePreviewCanvasSize(overlay, maxSide);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    if (this.fullscreenMode === 'camera') {
      const source =
        this.cameraPaused && this.hasFrozenFrame
          ? this.frozenFrameCanvas
          : this.camera.isReady()
            ? this.camera.getVideoElement()
            : null;
      if (!source) return;

      const mirror =
        source instanceof HTMLVideoElement && this.camera.getState().facingMode === 'user';
      drawSourceToCanvas(ctx, source, width, height, { fit: 'cover', mirrorHorizontal: mirror });
      if (!this.cameraHoldOriginal) {
        applyVisionFilterToCanvas(ctx, this.settings.cameraVision, this.settings.cameraIntensity);
      }
    } else if (this.fullscreenMode === 'image' && this.loadedImage) {
      const bgColor = getComputedStyle(document.documentElement)
        .getPropertyValue('--md-sys-color-surface')
        .trim();
      drawSourceToCanvas(ctx, this.loadedImage, width, height, {
        fit: this.imageFitMode,
        backgroundFill: bgColor,
      });
      if (!this.imageHoldOriginal) {
        applyVisionFilterToCanvas(ctx, this.settings.imageVision, this.settings.imageIntensity);
      }
    }
  }

  // ==========================================================================
  // 1. Camera Experience Screen
  // ==========================================================================
  private bindCameraControls(): void {
    this.el('#btn-camera-switch').addEventListener('click', async () => {
      const newFacing = await this.camera.toggleFacingMode();
      this.settings.facingMode = newFacing;
      this.persistSettings();
      if (this.cameraPaused) {
        this.setCameraPaused(false);
      }
      this.showSnackbar(
        newFacing === 'user' ? '前面カメラに切り替えました' : '背面カメラに切り替えました',
      );
    });

    this.el('#btn-camera-retry').addEventListener('click', () => {
      void this.camera.start(this.settings.facingMode);
    });

    this.el('#btn-camera-expand').addEventListener('click', (e) => {
      e.stopPropagation();
      this.openFullscreen('camera');
    });

    // Vision chips (single selection enforced)
    const chips = this.root.querySelectorAll<MdFilterChip>('[data-chip-group="camera"]');
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const vision = chip.dataset.vision as VisionType;
        this.settings.cameraVision = vision;
        this.setChipGroupSelected('camera', vision);
        this.persistSettings();
        if (this.cameraPaused && this.hasFrozenFrame) {
          this.renderFrozenCameraFrame();
        }
      });
    });

    // Intensity slider (M3 Expressive)
    const slider = this.el<HTMLInputElement>('#camera-intensity-slider');
    const onSliderChange = () => {
      const val = Math.round(Number(slider.value));
      this.settings.cameraIntensity = val;
      this.setExpressiveSliderValue('camera-intensity-slider', 'camera-intensity-value', val);
      this.persistSettings();
      if (this.cameraPaused && this.hasFrozenFrame) {
        this.renderFrozenCameraFrame();
      }
    };
    slider.addEventListener('input', onSliderChange);
    slider.addEventListener('change', onSliderChange);

    // Pause / Resume toggle button
    this.el('#btn-camera-pause').addEventListener('click', () => {
      if (this.camera.getState().status !== 'active' && !this.hasFrozenFrame) {
        this.showSnackbar('カメラが起動していません。起動してからお試しください。', true);
        return;
      }
      this.setCameraPaused(!this.cameraPaused);
    });

    // Go to Compare screen (with camera source active)
    this.el('#btn-camera-to-compare').addEventListener('click', () => {
      this.setCompareSource('camera');
      this.navigateTo('compare');
    });

    // Save current filtered camera frame (from Top App Bar)
    this.el('#btn-camera-save').addEventListener('click', () => {
      const canvas = this.el<HTMLCanvasElement>('#camera-canvas');
      if (canvas.hidden || !canvas.width) return;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const suffix =
        this.settings.cameraVision === 'normal'
          ? 'normal'
          : `${this.settings.cameraVision}-${this.settings.cameraIntensity}pct`;
      downloadCanvasAsPng(canvas, `colorblind-camera_${suffix}_${stamp}.png`);
      this.showSnackbar('現在のカメラ画面を保存しました');
    });

    // 1秒以上長押しで一時的に通常視覚を表示（タップでは切り替わらない）
    this.bindLongPress(
      this.el('#camera-preview-box'),
      () => this.camera.getState().status === 'active' || this.hasFrozenFrame,
      () => {
        this.cameraHoldOriginal = true;
        if (this.cameraPaused && this.hasFrozenFrame) {
          this.renderFrozenCameraFrame();
        }
      },
      () => {
        this.cameraHoldOriginal = false;
        if (this.cameraPaused && this.hasFrozenFrame) {
          this.renderFrozenCameraFrame();
        }
      },
    );
  }

  private setCameraPaused(paused: boolean): void {
    if (paused && this.camera.isReady()) {
      const video = this.camera.getVideoElement();
      const targetW = Math.min(video.videoWidth, 720);
      const targetH = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * targetW));
      this.frozenFrameCanvas.width = targetW;
      this.frozenFrameCanvas.height = targetH;
      const fCtx = this.frozenFrameCanvas.getContext('2d');
      if (fCtx) {
        drawSourceToCanvas(fCtx, video, targetW, targetH, {
          fit: 'cover',
          mirrorHorizontal: this.camera.getState().facingMode === 'user',
        });
        this.hasFrozenFrame = true;
      }
    }

    this.cameraPaused = paused;
    const pauseBtn = this.el<HTMLElement>('#btn-camera-pause');
    const icon = this.el<HTMLElement>('#btn-camera-pause-icon');
    const label = this.el<HTMLElement>('#btn-camera-pause-label');

    pauseBtn.classList.toggle('is-paused', paused);
    pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
    icon.textContent = paused ? 'play_arrow' : 'pause';
    label.textContent = paused ? '再開' : '一時停止';

    if (paused && this.hasFrozenFrame) {
      this.renderFrozenCameraFrame();
    }
  }

  private handleCameraStateChange(state: CameraState): void {
    const canvas = this.el<HTMLCanvasElement>('#camera-canvas');
    const placeholder = this.el<HTMLElement>('#camera-placeholder');
    const icon = this.el<HTMLElement>('#camera-placeholder-icon');
    const title = this.el<HTMLElement>('#camera-placeholder-title');
    const desc = this.el<HTMLElement>('#camera-placeholder-desc');
    const retryBtn = this.el<HTMLElement>('#btn-camera-retry');
    const expandBtn = this.el<HTMLElement>('#btn-camera-expand');
    const saveBtn = this.el<HTMLElement>('#btn-camera-save');

    const showLive = state.status === 'active' || (this.cameraPaused && this.hasFrozenFrame);
    canvas.hidden = !showLive;
    placeholder.hidden = showLive;
    expandBtn.hidden = !showLive;
    saveBtn.hidden = !showLive;

    if (!showLive) {
      if (state.status === 'starting') {
        icon.textContent = 'photo_camera';
        title.textContent = 'カメラを起動中…';
        desc.textContent = 'ブラウザの許可ダイアログが表示されたら「許可」を選んでください。';
        retryBtn.hidden = true;
      } else if (state.status === 'denied') {
        icon.textContent = 'no_photography';
        title.textContent = 'カメラ権限が必要です';
        desc.textContent = state.errorMessage;
        retryBtn.hidden = false;
      } else if (state.status === 'not-found' || state.status === 'unsupported') {
        icon.textContent = 'videocam_off';
        title.textContent = 'カメラを利用できません';
        desc.textContent = state.errorMessage;
        retryBtn.hidden = state.status === 'unsupported';
      } else if (state.status === 'error') {
        icon.textContent = 'error';
        title.textContent = 'カメラの起動に失敗しました';
        desc.textContent = state.errorMessage;
        retryBtn.hidden = false;
      } else {
        icon.textContent = 'photo_camera';
        title.textContent = 'カメラ待機中';
        desc.textContent = 'カメラを起動するとリアルタイムで色覚シミュレーションを体験できます。';
        retryBtn.hidden = false;
      }
    }

    this.updateCompareBannerState();
  }

  private renderFrozenCameraFrame(): void {
    const canvas = this.el<HTMLCanvasElement>('#camera-canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || !this.hasFrozenFrame) return;

    const { width, height } = this.computePreviewCanvasSize(
      this.el('#camera-preview-box'),
      640,
    );
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    drawSourceToCanvas(ctx, this.frozenFrameCanvas, width, height, { fit: 'cover' });
    if (!this.cameraHoldOriginal) {
      applyVisionFilterToCanvas(ctx, this.settings.cameraVision, this.settings.cameraIntensity);
    }
  }

  // ==========================================================================
  // 2. Image Experience Screen (with IndexedDB persistence & History Dialog)
  // ==========================================================================
  private bindImageControls(): void {
    const fileInput = this.el<HTMLInputElement>('#image-file-input');
    const pickBtn = this.el<HTMLElement>('#btn-pick-image');
    const previewBox = this.el<HTMLElement>('#image-preview-box');

    const openFilePicker = () => {
      fileInput.value = '';
      fileInput.click();
    };

    pickBtn.addEventListener('click', openFilePicker);
    previewBox.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (!this.loadedImage) {
        openFilePicker();
      }
    });

    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) {
        void this.handleImageFileSelected(file);
      }
    });

    // Drag & drop support
    previewBox.addEventListener('dragover', (e) => {
      e.preventDefault();
      previewBox.classList.add('is-dragover');
    });
    previewBox.addEventListener('dragleave', () => {
      previewBox.classList.remove('is-dragover');
    });
    previewBox.addEventListener('drop', (e) => {
      e.preventDefault();
      previewBox.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        void this.handleImageFileSelected(file);
      }
    });

    // Expand to fullscreen
    this.el('#btn-image-expand').addEventListener('click', (e) => {
      e.stopPropagation();
      this.openFullscreen('image');
    });

    // Open image history dialog (Top App Bar)
    this.el('#btn-image-history').addEventListener('click', () => {
      this.openImageHistoryDialog();
    });

    // Vision chips
    const chips = this.root.querySelectorAll<MdFilterChip>('[data-chip-group="image"]');
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const vision = chip.dataset.vision as VisionType;
        this.settings.imageVision = vision;
        this.setChipGroupSelected('image', vision);
        this.persistSettings();
        this.renderImageCanvas();
      });
    });

    // Intensity slider (M3 Expressive)
    const slider = this.el<HTMLInputElement>('#image-intensity-slider');
    const onSliderChange = () => {
      const val = Math.round(Number(slider.value));
      this.settings.imageIntensity = val;
      this.setExpressiveSliderValue('image-intensity-slider', 'image-intensity-value', val);
      this.persistSettings();
      this.renderImageCanvas();
    };
    slider.addEventListener('input', onSliderChange);
    slider.addEventListener('change', onSliderChange);

    // Cover / Contain fit toggle (Top App Bar)
    this.el('#btn-image-fit').addEventListener('click', () => {
      this.imageFitMode = this.imageFitMode === 'cover' ? 'contain' : 'cover';
      this.el('#btn-image-fit-icon').textContent =
        this.imageFitMode === 'cover' ? 'fit_screen' : 'crop_free';
      this.renderImageCanvas();
      this.showSnackbar(
        this.imageFitMode === 'contain' ? '画像全体を表示しています' : '画面いっぱいに表示しています',
      );
    });

    // Save filtered full-resolution image
    this.el('#btn-image-save').addEventListener('click', () => {
      if (!this.loadedImage) return;
      const rec = this.storedImages.find((r) => r.id === this.activeImageId);
      const baseName = rec ? rec.name.replace(/\.[^.]+$/, '') : 'colorblind-image';
      exportFilteredImage(
        this.loadedImage,
        this.settings.imageVision,
        this.settings.imageIntensity,
        baseName,
      );
      this.showSnackbar('フィルター適用済みの画像を保存しました');
    });

    // Delete active image (with confirmation dialog)
    this.el('#btn-image-delete').addEventListener('click', () => {
      if (!this.activeImageId) return;
      this.openConfirmDialog(
        '選択中の画像を削除',
        'この画像をブラウザ内の履歴から削除しますか？（端末本体の元ファイルは削除されません）',
        '削除する',
        async () => {
          if (!this.activeImageId) return;
          const idToRemove = this.activeImageId;
          await deleteImageRecord(idToRemove);
          await this.hydrateStoredImages();
          this.showSnackbar('画像を履歴から削除しました');
        },
      );
    });

    // 1秒以上長押しで一時的に元の色を表示（タップでは切り替わらない）
    this.bindLongPress(
      previewBox,
      () => Boolean(this.loadedImage),
      () => {
        this.imageHoldOriginal = true;
        this.renderImageCanvas();
      },
      () => {
        this.imageHoldOriginal = false;
        this.renderImageCanvas();
      },
    );
  }

  private async handleImageFileSelected(file: File): Promise<void> {
    const validationError = validateImageFile(file);
    if (validationError) {
      this.showSnackbar(validationError, true);
      return;
    }

    try {
      const img = await loadImageFromBlob(file);
      const record: StoredImageRecord = {
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name || 'image.png',
        mimeType: file.type,
        size: file.size,
        width: img.naturalWidth,
        height: img.naturalHeight,
        createdAt: Date.now(),
        blob: file,
      };

      try {
        await saveImageRecord(record);
      } catch {
        // IndexedDB が制限された環境でもメモリ上で体験を続行
      }

      this.loadedImage = img;
      this.activeImageId = record.id;
      await this.refreshStoredImageList(record);
      this.renderImageCanvas();
      this.updateCompareBannerState();
      if (this.settings.compareSource === 'image') {
        this.renderCompareFromImage();
      }
      this.showSnackbar(`「${record.name}」を読み込みました`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '画像の読み込み中にエラーが発生しました。';
      this.showSnackbar(message, true);
    }
  }

  private async hydrateStoredImages(): Promise<void> {
    try {
      this.storedImages = await listImageRecords();
    } catch {
      this.storedImages = [];
    }

    if (this.storedImages.length > 0) {
      const first = this.storedImages[0];
      try {
        this.loadedImage = await loadImageFromBlob(first.blob);
        this.activeImageId = first.id;
      } catch {
        this.loadedImage = null;
        this.activeImageId = null;
      }
    } else {
      this.loadedImage = null;
      this.activeImageId = null;
    }

    this.updateImageSectionVisibility();
    this.renderImageCanvas();
    this.updateCompareBannerState();
    if (this.settings.compareSource === 'image') {
      this.renderCompareFromImage();
    }
  }

  private async refreshStoredImageList(fallbackRecord?: StoredImageRecord): Promise<void> {
    try {
      this.storedImages = await listImageRecords();
    } catch {
      if (fallbackRecord) {
        this.storedImages = [fallbackRecord, ...this.storedImages];
      }
    }
    this.updateImageSectionVisibility();
  }

  private openImageHistoryDialog(): void {
    this.renderHistoryDialogItems();
    this.pushModalHistory();
    this.el<MdDialog>('#image-history-dialog').show();
  }

  private renderHistoryDialogItems(): void {
    const list = this.el<HTMLElement>('#image-history-list');
    for (const url of this.historyThumbUrls) {
      URL.revokeObjectURL(url);
    }
    this.historyThumbUrls = [];
    list.innerHTML = '';

    if (this.storedImages.length === 0) {
      list.innerHTML = '<p class="dialog-paragraph">保存されている画像履歴はありません。</p>';
      return;
    }

    for (const rec of this.storedImages) {
      const url = URL.createObjectURL(rec.blob);
      this.historyThumbUrls.push(url);

      const row = document.createElement('div');
      row.className = `history-dialog-item${rec.id === this.activeImageId ? ' is-selected' : ''}`;

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'history-dialog-item__select';

      const img = document.createElement('img');
      img.className = 'history-dialog-item__thumb';
      img.src = url;
      img.alt = rec.name;

      const meta = document.createElement('div');
      meta.className = 'history-dialog-item__meta';

      const nameEl = document.createElement('span');
      nameEl.className = 'history-dialog-item__name';
      nameEl.textContent = rec.name;

      const dimsEl = document.createElement('span');
      dimsEl.className = 'history-dialog-item__dims';
      dimsEl.textContent = `${rec.width} × ${rec.height}`;

      meta.append(nameEl, dimsEl);
      selectBtn.append(img, meta);

      selectBtn.addEventListener('click', async () => {
        try {
          this.loadedImage = await loadImageFromBlob(rec.blob);
          this.activeImageId = rec.id;
          this.updateImageSectionVisibility();
          this.renderImageCanvas();
          if (this.settings.compareSource === 'image') {
            this.renderCompareFromImage();
          }
          this.el<MdDialog>('#image-history-dialog').close();
        } catch {
          this.showSnackbar('履歴画像の読み込みに失敗しました', true);
        }
      });

      const delBtn = document.createElement('md-icon-button');
      delBtn.setAttribute('aria-label', `${rec.name} を履歴から削除`);
      delBtn.innerHTML = '<md-icon>delete_outline</md-icon>';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await deleteImageRecord(rec.id);
        await this.hydrateStoredImages();
        this.renderHistoryDialogItems();
        this.showSnackbar('履歴から削除しました');
      });

      row.append(selectBtn, delBtn);
      list.appendChild(row);
    }
  }

  private updateImageSectionVisibility(): void {
    const hasImg = Boolean(this.loadedImage);
    const hasHistory = this.storedImages.length > 0;
    this.el('#image-canvas').hidden = !hasImg;
    this.el('#image-placeholder').hidden = hasImg;
    this.el('#btn-image-expand').hidden = !hasImg;
    this.el('#btn-image-fit').hidden = !hasImg;
    this.el('#btn-image-save').hidden = !hasImg;
    this.el('#btn-image-delete').hidden = !hasImg;
    this.el('#btn-image-history').hidden = this.storedImages.length <= 1;
    this.el('#btn-clear-storage').hidden = !hasHistory;
  }

  private renderImageCanvas(): void {
    if (!this.loadedImage) return;
    const canvas = this.el<HTMLCanvasElement>('#image-canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const { width, height } = this.computePreviewCanvasSize(
      this.el('#image-preview-box'),
      760,
    );
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const bgColor =
      this.imageFitMode === 'contain'
        ? getComputedStyle(document.documentElement)
            .getPropertyValue('--md-sys-color-surface-container-highest')
            .trim()
        : undefined;

    drawSourceToCanvas(ctx, this.loadedImage, width, height, {
      fit: this.imageFitMode,
      backgroundFill: bgColor,
    });

    if (!this.imageHoldOriginal) {
      applyVisionFilterToCanvas(ctx, this.settings.imageVision, this.settings.imageIntensity);
    }
  }

  // ==========================================================================
  // 3. Side-by-Side Compare Screen
  // ==========================================================================
  private bindCompareControls(): void {
    const camChip = this.el<MdFilterChip>('#chip-compare-camera');
    const imgChip = this.el<MdFilterChip>('#chip-compare-image');

    camChip.addEventListener('click', () => this.setCompareSource('camera'));
    imgChip.addEventListener('click', () => this.setCompareSource('image'));

    const slider = this.el<HTMLInputElement>('#compare-intensity-slider');
    const onSliderChange = () => {
      const val = Math.round(Number(slider.value));
      this.settings.compareIntensity = val;
      this.setExpressiveSliderValue('compare-intensity-slider', 'compare-intensity-value', val);
      this.persistSettings();
      if (this.settings.compareSource === 'image') {
        this.renderCompareFromImage();
      }
    };
    slider.addEventListener('input', onSliderChange);
    slider.addEventListener('change', onSliderChange);

    this.el('#btn-compare-camera-switch').addEventListener('click', async () => {
      const newFacing = await this.camera.toggleFacingMode();
      this.settings.facingMode = newFacing;
      this.persistSettings();
      this.showSnackbar(
        newFacing === 'user' ? '前面カメラに切り替えました' : '背面カメラに切り替えました',
      );
    });

    this.el('#btn-compare-export').addEventListener('click', () => {
      if (this.settings.compareSource === 'camera') {
        if (!this.camera.isReady()) {
          this.showSnackbar('カメラ映像が利用できないため保存できません', true);
          return;
        }
        exportComparisonSheet(
          this.camera.getVideoElement(),
          this.settings.compareIntensity,
          this.camera.getState().facingMode === 'user',
        );
        this.showSnackbar('4画面比較画像を保存しました');
      } else {
        if (!this.loadedImage) {
          this.showSnackbar('先に端末から画像を選んでください', true);
          return;
        }
        exportComparisonSheet(this.loadedImage, this.settings.compareIntensity, false);
        this.showSnackbar('4画面比較画像を保存しました');
      }
    });

    this.el('#btn-compare-action').addEventListener('click', () => {
      if (this.settings.compareSource === 'image') {
        this.el<HTMLInputElement>('#image-file-input').click();
      } else {
        void this.camera.start(this.settings.facingMode);
      }
    });

    const zoomCards = this.root.querySelectorAll<HTMLButtonElement>('[data-compare-zoom]');
    zoomCards.forEach((card) => {
      card.addEventListener('click', () => {
        const vision = card.dataset.compareZoom as VisionType;
        this.openCompareZoomDialog(vision);
      });
    });
  }

  private setCompareSource(source: CompareSource): void {
    this.settings.compareSource = source;
    this.syncCompareSourceChips();
    this.persistSettings();
    this.updateCompareBannerState();

    if (source === 'camera') {
      if (this.activeTab === 'compare' && this.camera.getState().status === 'idle') {
        void this.camera.start(this.settings.facingMode);
      }
    } else {
      this.renderCompareFromImage();
    }
  }

  private syncCompareSourceChips(): void {
    const isCam = this.settings.compareSource === 'camera';
    this.el<MdFilterChip>('#chip-compare-camera').selected = isCam;
    this.el<MdFilterChip>('#chip-compare-image').selected = !isCam;
    this.el('#btn-compare-camera-switch').hidden = !isCam;
  }

  private updateCompareBannerState(): void {
    const banner = this.el<HTMLElement>('#compare-empty-banner');
    const text = this.el<HTMLElement>('#compare-empty-text');
    const btn = this.el<HTMLElement>('#btn-compare-action');
    const emptyOverlays = this.root.querySelectorAll<HTMLElement>('[data-compare-empty]');

    if (this.settings.compareSource === 'image') {
      const hasImg = Boolean(this.loadedImage);
      banner.hidden = hasImg;
      if (!hasImg) {
        text.textContent = '端末から画像を選ぶと、4つの見え方を並べて確認できます。';
        btn.textContent = '画像を選ぶ';
      }
      emptyOverlays.forEach((el) => {
        el.hidden = hasImg;
        if (!hasImg) el.textContent = '画像未選択';
      });
      if (!hasImg) {
        this.clearCompareCanvases();
      }
    } else {
      const camState = this.camera.getState();
      const ready = camState.status === 'active';
      banner.hidden = ready || camState.status === 'starting';
      if (!ready && camState.status !== 'starting') {
        text.textContent =
          camState.errorMessage || 'カメラを起動すると4つの見え方をリアルタイム比較できます。';
        btn.textContent = 'カメラを起動';
      }
      emptyOverlays.forEach((el) => {
        el.hidden = ready;
        if (!ready) {
          el.textContent = camState.status === 'starting' ? 'カメラ起動中…' : 'カメラ待機中';
        }
      });
    }
  }

  private clearCompareCanvases(): void {
    for (const id of ['normal', 'protan', 'deutan', 'tritan'] as const) {
      const c = this.el<HTMLCanvasElement>(`#compare-canvas-${id}`);
      const ctx = c.getContext('2d');
      ctx?.clearRect(0, 0, c.width, c.height);
    }
  }

  private getCompareTargets(): Record<VisionType, CanvasRenderingContext2D | null> {
    return {
      normal: this.el<HTMLCanvasElement>('#compare-canvas-normal').getContext('2d'),
      protan: this.el<HTMLCanvasElement>('#compare-canvas-protan').getContext('2d'),
      deutan: this.el<HTMLCanvasElement>('#compare-canvas-deutan').getContext('2d'),
      tritan: this.el<HTMLCanvasElement>('#compare-canvas-tritan').getContext('2d'),
    };
  }

  private renderCompareFromImage(): void {
    if (!this.loadedImage) {
      this.clearCompareCanvases();
      return;
    }
    const w = 520;
    const h = 190;
    if (this.compareSourceCanvas.width !== w || this.compareSourceCanvas.height !== h) {
      this.compareSourceCanvas.width = w;
      this.compareSourceCanvas.height = h;
    }
    const sCtx = this.compareSourceCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return;

    const ok = drawSourceToCanvas(sCtx, this.loadedImage, w, h, { fit: 'cover' });
    if (!ok) return;

    const srcData = sCtx.getImageData(0, 0, w, h);
    renderComparisonCanvases(
      srcData,
      this.getCompareTargets(),
      this.settings.compareIntensity,
      this.compareScratch,
    );
  }

  // ==========================================================================
  // 4. Info & Privacy Screen
  // ==========================================================================
  private bindInfoControls(): void {
    const items = this.root.querySelectorAll<HTMLElement>('[data-vision-detail]');
    items.forEach((item) => {
      item.addEventListener('click', () => {
        const vision = item.dataset.visionDetail as Exclude<VisionType, 'normal'>;
        this.openVisionDetailDialog(vision);
      });
    });

    const darkSwitch = this.el<MdSwitch>('#switch-dark-mode');
    darkSwitch.addEventListener('change', () => {
      this.settings.themeOverride = darkSwitch.selected ? 'dark' : 'light';
      this.persistSettings();
      this.applyCurrentTheme();
    });

    const contrastSwitch = this.el<MdSwitch>('#switch-high-contrast');
    contrastSwitch.addEventListener('change', () => {
      this.settings.contrastOverride = contrastSwitch.selected ? 'high' : 'standard';
      this.persistSettings();
      this.applyCurrentTheme();
    });

    this.el('#btn-clear-storage').addEventListener('click', () => {
      this.openConfirmDialog(
        '保存した画像をすべて消去',
        `ブラウザ内に保存されている ${this.storedImages.length} 件の画像履歴をすべて消去しますか？`,
        'すべて消去',
        async () => {
          await clearAllImageRecords();
          await this.hydrateStoredImages();
          this.showSnackbar('保存データをすべて消去しました');
        },
      );
    });
  }

  // ==========================================================================
  // Dialogs (History, Vision Detail, Compare Zoom, Confirm)
  // ==========================================================================
  private bindDialogs(): void {
    const historyDialog = this.el<MdDialog>('#image-history-dialog');
    this.el('#btn-history-close').addEventListener('click', () => historyDialog.close());

    const detailDialog = this.el<MdDialog>('#vision-detail-dialog');
    this.el('#btn-vision-detail-close').addEventListener('click', () => detailDialog.close());
    this.el('#btn-vision-detail-try').addEventListener('click', () => {
      const targetVision = this.currentDetailVision;
      detailDialog.close();
      if (targetVision) {
        this.settings.cameraVision = targetVision;
        this.settings.imageVision = targetVision;
        this.syncControlsFromSettings();
        this.persistSettings();
        this.navigateTo('camera');
      }
    });

    const zoomDialog = this.el<MdDialog>('#compare-zoom-dialog');
    this.el('#btn-compare-zoom-close').addEventListener('click', () => zoomDialog.close());
    this.el('#btn-compare-zoom-save').addEventListener('click', () => {
      const canvas = this.el<HTMLCanvasElement>('#compare-zoom-canvas');
      if (!canvas.width || !this.compareZoomVision) return;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      downloadCanvasAsPng(
        canvas,
        `colorblind-${this.compareZoomVision}_${this.settings.compareIntensity}pct_${stamp}.png`,
      );
      this.showSnackbar('拡大画像を保存しました');
    });

    const confirmDialog = this.el<MdDialog>('#confirm-dialog');
    this.el('#btn-confirm-cancel').addEventListener('click', () => {
      this.confirmCallback = null;
      confirmDialog.close();
    });
    this.el('#btn-confirm-ok').addEventListener('click', async () => {
      const cb = this.confirmCallback;
      this.confirmCallback = null;
      confirmDialog.close();
      if (cb) {
        try {
          await cb();
        } catch {
          this.showSnackbar('操作を完了できませんでした', true);
        }
      }
    });

    for (const id of [
      '#image-history-dialog',
      '#vision-detail-dialog',
      '#compare-zoom-dialog',
      '#confirm-dialog',
    ]) {
      const dialog = this.el<MdDialog>(id);
      dialog.addEventListener('closed', () => {
        if (!this.isHandlingPopstate && history.state?.modal) {
          history.back();
        }
      });
    }
  }

  private getOpenDialog(): MdDialog | null {
    for (const id of [
      '#image-history-dialog',
      '#vision-detail-dialog',
      '#compare-zoom-dialog',
      '#confirm-dialog',
    ]) {
      const d = this.el<MdDialog>(id);
      if (d.open) return d;
    }
    return null;
  }

  private pushModalHistory(): void {
    history.pushState({ tab: this.activeTab, modal: true }, '', `#${this.activeTab}`);
  }

  private openVisionDetailDialog(vision: Exclude<VisionType, 'normal'>): void {
    const info = VISION_TYPE_DETAILS.find((v) => v.id === vision);
    if (!info) return;
    this.currentDetailVision = vision;

    const dialog = this.el<MdDialog>('#vision-detail-dialog');
    this.el('#vision-detail-headline').textContent = info.title;

    const swatchesHtml = info.confusionPairs
      .map((pair) => {
        const simA = simulateHexColor(pair.colorA, vision, 100);
        const simB = simulateHexColor(pair.colorB, vision, 100);
        return `
          <div class="swatch-row">
            <span class="swatch-row__name">${pair.label}</span>
            <div class="swatch-pair">
              <span class="swatch-pair__caption">通常</span>
              <div class="swatch-dots">
                <span class="swatch-dot" style="background-color: ${pair.colorA}" title="${pair.colorA}"></span>
                <span class="swatch-dot" style="background-color: ${pair.colorB}" title="${pair.colorB}"></span>
              </div>
            </div>
            <div class="swatch-pair">
              <span class="swatch-pair__caption">${info.shortLabel}</span>
              <div class="swatch-dots">
                <span class="swatch-dot" style="background-color: ${simA}" title="${simA}"></span>
                <span class="swatch-dot" style="background-color: ${simB}" title="${simB}"></span>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    const tipsHtml = info.designTips.map((tip) => `<li>${tip}</li>`).join('');

    this.el('#vision-detail-body').innerHTML = `
      <p class="dialog-paragraph">${info.description}</p>
      <p class="dialog-prevalence">${info.prevalence}</p>
      <h3 class="dialog-subhead">混同しやすい色の見え方（100%シミュレーション）</h3>
      <div class="swatch-list">${swatchesHtml}</div>
      <h3 class="dialog-subhead">色使いの配慮ポイント</h3>
      <ul class="tips-list">${tipsHtml}</ul>
    `;

    this.pushModalHistory();
    dialog.show();
  }

  private openCompareZoomDialog(vision: VisionType): void {
    const sourceCanvas = this.el<HTMLCanvasElement>(`#compare-canvas-${vision}`);
    if (!sourceCanvas.width || !sourceCanvas.height) {
      this.showSnackbar('比較する映像または画像を読み込んでからタップしてください');
      return;
    }

    this.compareZoomVision = vision;
    const zoomCanvas = this.el<HTMLCanvasElement>('#compare-zoom-canvas');
    zoomCanvas.width = sourceCanvas.width;
    zoomCanvas.height = sourceCanvas.height;
    const zCtx = zoomCanvas.getContext('2d');
    zCtx?.drawImage(sourceCanvas, 0, 0);

    const headline =
      vision === 'normal'
        ? '通常視覚（元の色合い）'
        : `${getVisionLabel(vision)} · 強度 ${this.settings.compareIntensity}%`;

    this.el('#compare-zoom-headline').textContent = headline;
    this.el('#compare-zoom-caption').textContent =
      vision === 'normal'
        ? 'フィルターを適用していない元の色合いです。'
        : 'Machado (2009) 生理学的色覚モデルに基づきブラウザ内で変換しています。';

    this.pushModalHistory();
    this.el<MdDialog>('#compare-zoom-dialog').show();
  }

  private openConfirmDialog(
    headline: string,
    message: string,
    okLabel: string,
    onConfirm: () => Promise<void> | void,
  ): void {
    this.confirmCallback = onConfirm;
    this.el('#confirm-dialog-headline').textContent = headline;
    this.el('#confirm-dialog-message').textContent = message;
    this.el('#btn-confirm-ok').textContent = okLabel;
    this.pushModalHistory();
    this.el<MdDialog>('#confirm-dialog').show();
  }

  // ==========================================================================
  // Real-time Render Loop (Camera, Fullscreen & Compare Live Feed)
  // ==========================================================================
  private shouldCameraRun(): boolean {
    if (document.hidden) return false;
    return (
      this.activeTab === 'camera' ||
      this.fullscreenMode === 'camera' ||
      (this.activeTab === 'compare' && this.settings.compareSource === 'camera')
    );
  }

  private bindVisibilityLifecycle(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.camera.stop();
      } else if (this.shouldCameraRun()) {
        void this.camera.start(this.settings.facingMode);
      }
    });

    window.addEventListener('resize', () => {
      if (this.fullscreenMode !== null) {
        this.renderFullscreenFrame();
      } else if (this.activeTab === 'image' && this.loadedImage) {
        this.renderImageCanvas();
      } else if (this.activeTab === 'camera' && this.cameraPaused && this.hasFrozenFrame) {
        this.renderFrozenCameraFrame();
      }
    });
  }

  private startRenderLoop(): void {
    if (this.renderLoopId !== null) return;

    const tick = () => {
      this.renderLoopId = requestAnimationFrame(tick);

      if (document.hidden) return;

      if (this.fullscreenMode === 'camera' && !this.cameraPaused && this.camera.isReady()) {
        this.renderFullscreenFrame();
      } else if (this.activeTab === 'camera' && !this.cameraPaused && this.camera.isReady()) {
        this.renderLiveCameraFrame();
      } else if (
        this.activeTab === 'compare' &&
        this.settings.compareSource === 'camera' &&
        this.camera.isReady()
      ) {
        this.renderLiveCompareFrames();
      }
    };

    this.renderLoopId = requestAnimationFrame(tick);
  }

  private renderLiveCameraFrame(): void {
    const canvas = this.el<HTMLCanvasElement>('#camera-canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const { width, height } = this.computePreviewCanvasSize(
      this.el('#camera-preview-box'),
      540,
    );
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ok = drawSourceToCanvas(ctx, this.camera.getVideoElement(), width, height, {
      fit: 'cover',
      mirrorHorizontal: this.camera.getState().facingMode === 'user',
    });
    if (!ok) return;

    if (!this.cameraHoldOriginal) {
      applyVisionFilterToCanvas(ctx, this.settings.cameraVision, this.settings.cameraIntensity);
    }
  }

  private renderLiveCompareFrames(): void {
    const w = 360;
    const h = 132;
    if (this.compareSourceCanvas.width !== w || this.compareSourceCanvas.height !== h) {
      this.compareSourceCanvas.width = w;
      this.compareSourceCanvas.height = h;
    }
    const sCtx = this.compareSourceCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return;

    const ok = drawSourceToCanvas(sCtx, this.camera.getVideoElement(), w, h, {
      fit: 'cover',
      mirrorHorizontal: this.camera.getState().facingMode === 'user',
    });
    if (!ok) return;

    const srcData = sCtx.getImageData(0, 0, w, h);
    renderComparisonCanvases(
      srcData,
      this.getCompareTargets(),
      this.settings.compareIntensity,
      this.compareScratch,
    );
  }

  private computePreviewCanvasSize(
    container: HTMLElement,
    maxLongSide: number,
  ): { width: number; height: number } {
    const rect = container.getBoundingClientRect();
    const cssW = Math.max(240, Math.round(rect.width || 380));
    const cssH = Math.max(200, Math.round(rect.height || 380));
    const scale = Math.min(window.devicePixelRatio || 1, maxLongSide / Math.max(cssW, cssH));
    return {
      width: Math.max(160, Math.round(cssW * scale)),
      height: Math.max(160, Math.round(cssH * scale)),
    };
  }

  // ==========================================================================
  // PWA Install Prompt
  // ==========================================================================
  private bindPwaInstallPrompt(): void {
    const installCard = this.el<HTMLElement>('#pwa-install-card');
    const installBtn = this.el<HTMLElement>('#btn-pwa-install');

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e as BeforeInstallPromptEvent;
      installCard.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      installCard.hidden = true;
      this.showSnackbar('ホーム画面にインストールされました');
    });

    installBtn.addEventListener('click', async () => {
      if (!this.deferredInstallPrompt) return;
      await this.deferredInstallPrompt.prompt();
      const result = await this.deferredInstallPrompt.userChoice;
      if (result.outcome === 'accepted') {
        installCard.hidden = true;
      }
      this.deferredInstallPrompt = null;
    });
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================
  private showSnackbar(message: string, isError = false): void {
    const bar = this.el<HTMLElement>('#app-snackbar');
    const text = this.el<HTMLElement>('#app-snackbar-text');
    text.textContent = message;
    bar.classList.toggle('is-error', isError);
    bar.classList.add('is-visible');

    if (this.snackbarTimer !== null) {
      window.clearTimeout(this.snackbarTimer);
    }
    this.snackbarTimer = window.setTimeout(() => {
      bar.classList.remove('is-visible');
      this.snackbarTimer = null;
    }, 3200);
  }

  private el<T extends Element = HTMLElement>(selector: string): T {
    const node = this.root.querySelector<T>(selector);
    if (!node) {
      throw new Error(`Expected element not found: ${selector}`);
    }
    return node;
  }
}
