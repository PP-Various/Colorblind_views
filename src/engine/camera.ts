export type CameraStatus =
  | 'idle'
  | 'starting'
  | 'active'
  | 'denied'
  | 'not-found'
  | 'unsupported'
  | 'error';

export interface CameraState {
  status: CameraStatus;
  facingMode: 'environment' | 'user';
  errorMessage: string;
  hasMultipleCameras: boolean;
}

/**
 * ブラウザ内カメラストリームを管理するコントローラー。
 * 映像は MediaStream -> HTMLVideoElement のみで扱い、一切外部送信しない。
 */
export class CameraController {
  private video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private state: CameraState;
  private onStateChange: (state: CameraState) => void;
  private startSequence = 0;

  constructor(
    initialFacingMode: 'environment' | 'user',
    onStateChange: (state: CameraState) => void,
  ) {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('muted', '');

    this.state = {
      status: 'idle',
      facingMode: initialFacingMode,
      errorMessage: '',
      hasMultipleCameras: true,
    };
    this.onStateChange = onStateChange;
  }

  getVideoElement(): HTMLVideoElement {
    return this.video;
  }

  getState(): CameraState {
    return { ...this.state };
  }

  isReady(): boolean {
    return (
      this.state.status === 'active' &&
      this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      this.video.videoWidth > 0 &&
      this.video.videoHeight > 0
    );
  }

  private emit(partial: Partial<CameraState>): void {
    this.state = { ...this.state, ...partial };
    this.onStateChange({ ...this.state });
  }

  async start(facingMode?: 'environment' | 'user'): Promise<boolean> {
    const targetFacing = facingMode ?? this.state.facingMode;
    const seq = ++this.startSequence;

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      this.emit({
        status: 'unsupported',
        facingMode: targetFacing,
        errorMessage:
          'このブラウザまたは接続環境ではカメラが利用できません（HTTPS接続が必要です）。',
      });
      return false;
    }

    this.stopTracksOnly();
    this.emit({
      status: 'starting',
      facingMode: targetFacing,
      errorMessage: '',
    });

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
        });
      } catch (innerErr) {
        // facingMode 非対応端末向けフォールバック
        if (
          innerErr instanceof DOMException &&
          (innerErr.name === 'OverconstrainedError' || innerErr.name === 'ConstraintNotSatisfiedError')
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
        } else {
          throw innerErr;
        }
      }

      if (seq !== this.startSequence) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();

      if (seq !== this.startSequence) {
        this.stopTracksOnly();
        return false;
      }

      // 実際に取得できた facingMode があれば反映
      const trackSettings = stream.getVideoTracks()[0]?.getSettings?.();
      const actualFacing =
        trackSettings?.facingMode === 'user' || trackSettings?.facingMode === 'environment'
          ? trackSettings.facingMode
          : targetFacing;

      let hasMultipleCameras = true;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === 'videoinput');
        hasMultipleCameras = videoInputs.length !== 1;
      } catch {
        hasMultipleCameras = true;
      }

      this.emit({
        status: 'active',
        facingMode: actualFacing,
        errorMessage: '',
        hasMultipleCameras,
      });
      return true;
    } catch (err) {
      if (seq !== this.startSequence) return false;

      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          this.emit({
            status: 'denied',
            facingMode: targetFacing,
            errorMessage:
              'カメラの使用が許可されていません。ブラウザのサイト設定からカメラ権限を許可してから再試行してください。',
          });
          return false;
        }
        if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          this.emit({
            status: 'not-found',
            facingMode: targetFacing,
            errorMessage: '利用可能なカメラが見つかりませんでした。画像タブで端末内の写真をお試しください。',
          });
          return false;
        }
        if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
          this.emit({
            status: 'error',
            facingMode: targetFacing,
            errorMessage: 'カメラが他のアプリで使用中です。閉じてから再試行してください。',
          });
          return false;
        }
      }

      this.emit({
        status: 'error',
        facingMode: targetFacing,
        errorMessage: 'カメラを起動できませんでした。再試行してください。',
      });
      return false;
    }
  }

  async toggleFacingMode(): Promise<'environment' | 'user'> {
    const next: 'environment' | 'user' =
      this.state.facingMode === 'environment' ? 'user' : 'environment';
    await this.start(next);
    return this.state.facingMode;
  }

  private stopTracksOnly(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
  }

  stop(): void {
    this.startSequence++;
    this.stopTracksOnly();
    this.emit({
      status: 'idle',
      errorMessage: '',
    });
  }
}
