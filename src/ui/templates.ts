import { VISION_CHIPS, VISION_TYPE_DETAILS } from '../engine/colorVision';

const EXPAND_SVG = `
  <svg class="expand-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M9 9L4 4M4 4h4.5M4 4v4.5"/>
    <path d="M15 9l5-5M20 4h-4.5M20 4v4.5"/>
    <path d="M9 15l-5 5M4 20h4.5M4 20v-4.5"/>
    <path d="M15 15l5 5M20 20h-4.5M20 20v-4.5"/>
  </svg>
`;

const COLLAPSE_SVG = `
  <svg class="expand-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 4l5 5M9 9H4.5M9 9V4.5"/>
    <path d="M20 4l-5 5M15 9h4.5M15 9V4.5"/>
    <path d="M4 20l5-5M9 15H4.5M9 15v4.5"/>
    <path d="M20 20l-5-5M15 15h4.5M15 15v4.5"/>
  </svg>
`;

function renderVisionChips(groupId: string, selectedId: string): string {
  return VISION_CHIPS.map(
    (chip) => `
      <md-filter-chip
        data-chip-group="${groupId}"
        data-vision="${chip.id}"
        label="${chip.label}"
        ${chip.id === selectedId ? 'selected' : ''}
      ></md-filter-chip>
    `,
  ).join('');
}

function renderExpressiveSlider(
  id: string,
  label: string,
  valueId: string,
  ariaLabel: string,
): string {
  return `
    <div class="slider-block">
      <div class="slider-header">
        <span class="slider-label">${label}</span>
        <span class="slider-value" id="${valueId}">100%</span>
      </div>
      <div class="m3e-slider is-at-max" id="${id}-wrap" style="--slider-ratio: 1">
        <div class="m3e-slider__track-active" aria-hidden="true"></div>
        <div class="m3e-slider__track-inactive" aria-hidden="true"></div>
        <div class="m3e-slider__stop-dot" aria-hidden="true"></div>
        <div class="m3e-slider__handle" aria-hidden="true"></div>
        <input
          type="range"
          id="${id}"
          class="m3e-slider__input"
          min="0"
          max="100"
          step="1"
          value="100"
          aria-label="${ariaLabel}"
        />
      </div>
    </div>
  `;
}

export function renderAppShell(): string {
  const visionListItems = VISION_TYPE_DETAILS.map(
    (info) => `
      <md-list-item
        class="expressive-list-item"
        type="button"
        data-vision-detail="${info.id}"
      >
        <div slot="start" class="list-leading-circle" aria-hidden="true">
          <md-icon>visibility</md-icon>
        </div>
        <div slot="headline">${info.title}</div>
        <div slot="supporting-text">${info.subtitle}</div>
        <md-icon slot="end" aria-hidden="true">chevron_right</md-icon>
      </md-list-item>
    `,
  ).join('');

  return `
    <div class="app-shell">
      <div class="screens-host">
        <!-- ===================== 1. カメラ体験画面 ===================== -->
        <section
          class="screen is-active"
          id="screen-camera"
          data-screen="camera"
          aria-label="カメラで体験"
        >
          <header class="top-app-bar" data-topbar="camera">
            <h1 class="top-app-bar__title">カメラで体験</h1>
            <div class="top-app-bar__actions">
              <md-icon-button
                id="btn-camera-save"
                aria-label="現在のフレームを画像保存"
                title="現在のフレームを保存"
                hidden
              >
                <md-icon>download</md-icon>
              </md-icon-button>
              <md-icon-button
                id="btn-camera-switch"
                aria-label="前面カメラと背面カメラを切り替え"
                title="カメラを切り替え"
              >
                <md-icon>cameraswitch</md-icon>
              </md-icon-button>
            </div>
          </header>

          <main class="screen-body screen-body--camera" data-scroll-container="camera">
            <div class="preview-box preview-box--camera" id="camera-preview-box">
              <canvas
                id="camera-canvas"
                class="preview-canvas"
                aria-label="色覚フィルター適用済みのカメラ映像"
                hidden
              ></canvas>

              <div class="preview-placeholder" id="camera-placeholder">
                <div class="preview-placeholder__icon-wrap">
                  <span class="ms-icon preview-placeholder__icon" id="camera-placeholder-icon">photo_camera</span>
                </div>
                <p class="preview-placeholder__title" id="camera-placeholder-title">カメラを準備しています</p>
                <p class="preview-placeholder__desc" id="camera-placeholder-desc">
                  カメラ映像はブラウザ内のみで色変換され、外部へ送信されません。
                </p>
                <md-filled-tonal-button
                  id="btn-camera-retry"
                  class="preview-placeholder__action"
                >
                  <md-icon slot="icon">photo_camera</md-icon>
                  カメラを起動
                </md-filled-tonal-button>
              </div>

              <button
                type="button"
                class="preview-expand-btn"
                id="btn-camera-expand"
                aria-label="カメラ映像を画面いっぱいに拡大"
                title="画面いっぱいに拡大"
                hidden
              >
                <md-ripple></md-ripple>
                ${EXPAND_SVG}
              </button>
            </div>

            <div class="controls-stack">
              <div class="chip-row" role="group" aria-label="カメラの色覚フィルター選択">
                ${renderVisionChips('camera', 'protan')}
              </div>

              ${renderExpressiveSlider(
                'camera-intensity-slider',
                'フィルター強度',
                'camera-intensity-value',
                'カメラの色覚フィルター強度',
              )}

              <div class="connected-button-group" role="group" aria-label="カメラ操作">
                <md-filled-tonal-button
                  id="btn-camera-pause"
                  class="btn-medium connected-btn-start btn-pause-toggle"
                  aria-pressed="false"
                >
                  <md-icon slot="icon" id="btn-camera-pause-icon">pause</md-icon>
                  <span id="btn-camera-pause-label">一時停止</span>
                </md-filled-tonal-button>

                <md-filled-button
                  id="btn-camera-to-compare"
                  class="btn-medium connected-btn-end"
                >
                  <md-icon slot="icon">grid_view</md-icon>
                  並べて比較
                </md-filled-button>
              </div>
            </div>
          </main>
        </section>

        <!-- ===================== 2. 画像で体験画面 ===================== -->
        <section
          class="screen"
          id="screen-image"
          data-screen="image"
          aria-label="画像で体験"
        >
          <header class="top-app-bar" data-topbar="image">
            <h1 class="top-app-bar__title">画像で体験</h1>
            <div class="top-app-bar__actions">
              <md-icon-button
                id="btn-image-history"
                aria-label="最近開いた画像の履歴を表示"
                title="画像履歴"
                hidden
              >
                <md-icon>history</md-icon>
              </md-icon-button>
              <md-icon-button
                id="btn-image-fit"
                aria-label="表示モードを切り替え"
                title="全体表示／拡大表示を切り替え"
                hidden
              >
                <md-icon id="btn-image-fit-icon">fit_screen</md-icon>
              </md-icon-button>
              <md-icon-button
                id="btn-image-save"
                aria-label="フィルター適用後の画像を保存"
                title="画像を保存"
                hidden
              >
                <md-icon>download</md-icon>
              </md-icon-button>
              <md-icon-button
                id="btn-image-delete"
                aria-label="選択中の画像を削除"
                title="画像を削除"
                hidden
              >
                <md-icon>delete</md-icon>
              </md-icon-button>
            </div>
          </header>

          <main class="screen-body screen-body--image" data-scroll-container="image">
            <div class="preview-box preview-box--image" id="image-preview-box">
              <canvas
                id="image-canvas"
                class="preview-canvas"
                aria-label="色覚フィルター適用済みの画像"
                hidden
              ></canvas>

              <div class="preview-placeholder" id="image-placeholder">
                <div class="preview-placeholder__icon-wrap">
                  <span class="ms-icon preview-placeholder__icon">add_photo_alternate</span>
                </div>
                <p class="preview-placeholder__title">画像が選ばれていません</p>
                <p class="preview-placeholder__desc">
                  端末内の写真を選ぶと、ブラウザ内だけで色覚シミュレーションを表示します。
                </p>
              </div>

              <button
                type="button"
                class="preview-expand-btn"
                id="btn-image-expand"
                aria-label="画像を画面いっぱいに拡大"
                title="画面いっぱいに拡大"
                hidden
              >
                <md-ripple></md-ripple>
                ${EXPAND_SVG}
              </button>
            </div>

            <div class="controls-stack">
              <div class="chip-row" role="group" aria-label="画像の色覚フィルター選択">
                ${renderVisionChips('image', 'protan')}
              </div>

              ${renderExpressiveSlider(
                'image-intensity-slider',
                'フィルター強度',
                'image-intensity-value',
                '画像の色覚フィルター強度',
              )}

              <input
                type="file"
                id="image-file-input"
                accept="image/*"
                hidden
              />
              <md-filled-button
                id="btn-pick-image"
                class="btn-medium btn-full-width"
              >
                <md-icon slot="icon">upload_file</md-icon>
                端末から画像を選ぶ
              </md-filled-button>
            </div>
          </main>
        </section>

        <!-- ===================== 3. 並べて比較画面 ===================== -->
        <section
          class="screen"
          id="screen-compare"
          data-screen="compare"
          aria-label="並べて比較"
        >
          <header class="top-app-bar" data-topbar="compare">
            <h1 class="top-app-bar__title">並べて比較</h1>
            <div class="top-app-bar__actions">
              <md-icon-button
                id="btn-compare-camera-switch"
                aria-label="前面カメラと背面カメラを切り替え"
                title="カメラを切り替え"
              >
                <md-icon>cameraswitch</md-icon>
              </md-icon-button>
              <md-icon-button
                id="btn-compare-export"
                aria-label="4画面比較画像をPNGとして保存"
                title="比較画像を保存"
              >
                <md-icon>download</md-icon>
              </md-icon-button>
            </div>
          </header>

          <main class="screen-body" data-scroll-container="compare">
            <div class="compare-source-banner" id="compare-empty-banner" hidden>
              <span class="compare-source-banner__text" id="compare-empty-text">
                比較する画像がまだ選ばれていません。
              </span>
              <md-filled-tonal-button id="btn-compare-action">
                画像を選ぶ
              </md-filled-tonal-button>
            </div>

            <div class="compare-grid">
              <button
                type="button"
                class="compare-card"
                data-compare-zoom="normal"
                aria-label="通常視覚（元の色合い）を拡大表示"
              >
                <md-ripple></md-ripple>
                <canvas id="compare-canvas-normal" class="compare-card__canvas"></canvas>
                <div class="compare-card__scrim" aria-hidden="true"></div>
                <p class="compare-card__label">通常視覚（元の色合い）</p>
                <div class="compare-card__empty" data-compare-empty>映像・画像待機中</div>
              </button>

              <button
                type="button"
                class="compare-card"
                data-compare-zoom="protan"
                aria-label="1型 (P型)を拡大表示"
              >
                <md-ripple></md-ripple>
                <canvas id="compare-canvas-protan" class="compare-card__canvas"></canvas>
                <div class="compare-card__scrim" aria-hidden="true"></div>
                <p class="compare-card__label">1型 (P型)（赤の識別が難しい）</p>
                <div class="compare-card__empty" data-compare-empty>映像・画像待機中</div>
              </button>

              <button
                type="button"
                class="compare-card"
                data-compare-zoom="deutan"
                aria-label="2型 (D型)を拡大表示"
              >
                <md-ripple></md-ripple>
                <canvas id="compare-canvas-deutan" class="compare-card__canvas"></canvas>
                <div class="compare-card__scrim" aria-hidden="true"></div>
                <p class="compare-card__label">2型 (D型)（緑の識別が難しい）</p>
                <div class="compare-card__empty" data-compare-empty>映像・画像待機中</div>
              </button>

              <button
                type="button"
                class="compare-card"
                data-compare-zoom="tritan"
                aria-label="3型 (T型)を拡大表示"
              >
                <md-ripple></md-ripple>
                <canvas id="compare-canvas-tritan" class="compare-card__canvas"></canvas>
                <div class="compare-card__scrim" aria-hidden="true"></div>
                <p class="compare-card__label">3型 (T型)（青黄の識別が難しい）</p>
                <div class="compare-card__empty" data-compare-empty>映像・画像待機中</div>
              </button>
            </div>

            <div class="chip-row chip-row--centered" role="group" aria-label="比較する表示ソース">
              <md-filter-chip
                id="chip-compare-camera"
                data-compare-source="camera"
                label="カメラ映像を表示"
                selected
              ></md-filter-chip>
              <md-filter-chip
                id="chip-compare-image"
                data-compare-source="image"
                label="選んだ画像を表示"
              ></md-filter-chip>
            </div>

            ${renderExpressiveSlider(
              'compare-intensity-slider',
              '一括強度',
              'compare-intensity-value',
              '比較フィルターの一括強度',
            )}
          </main>
        </section>

        <!-- ===================== 4. 解説と安全画面 ===================== -->
        <section
          class="screen"
          id="screen-info"
          data-screen="info"
          aria-label="色覚とプライバシー"
        >
          <header class="top-app-bar" data-topbar="info">
            <h1 class="top-app-bar__title">色覚とプライバシー</h1>
          </header>

          <main class="screen-body" data-scroll-container="info">
            <article class="privacy-card">
              <div class="privacy-card__header">
                <span class="ms-icon filled" aria-hidden="true">verified_user</span>
                <h2 class="privacy-card__title">端末内処理で通信なし</h2>
              </div>
              <p class="privacy-card__body">
                カメラ映像や読み込んだ画像はすべてブラウザ内で処理され、外部サーバーへ送信・保存されません。
              </p>
            </article>

            <md-list class="expressive-list" aria-label="色覚タイプの解説">
              ${visionListItems}
            </md-list>

            <md-divider class="section-divider" inset></md-divider>

            <h2 class="section-heading">詳細設定</h2>

            <div class="settings-group">
              <div class="setting-row">
                <div class="setting-row__info">
                  <label class="setting-row__label" for="switch-dark-mode">ダークモード</label>
                  <span class="setting-row__sub" id="dark-mode-status">ライトモード</span>
                </div>
                <md-switch
                  id="switch-dark-mode"
                  aria-label="ダークモード"
                ></md-switch>
              </div>

              <div class="setting-row">
                <div class="setting-row__info">
                  <label class="setting-row__label" for="switch-high-contrast">高コントラスト</label>
                  <span class="setting-row__sub" id="high-contrast-status">標準コントラスト</span>
                </div>
                <md-switch
                  id="switch-high-contrast"
                  aria-label="高コントラスト"
                ></md-switch>
              </div>
            </div>

            <div class="settings-utility-actions">
              <md-outlined-button id="btn-clear-storage" hidden>
                <md-icon slot="icon">delete_sweep</md-icon>
                保存した画像を消去
              </md-outlined-button>
            </div>

            <div class="pwa-install-card" id="pwa-install-card" hidden>
              <div>
                <p class="pwa-install-card__title">ホーム画面に追加</p>
                <p class="pwa-install-card__body">オフラインでもアプリのように素早く起動できます。</p>
              </div>
              <md-filled-button id="btn-pwa-install">インストール</md-filled-button>
            </div>
          </main>
        </section>
      </div>

      <!-- ===================== ナビゲーションバー ===================== -->
      <nav class="nav-bar" aria-label="メインナビゲーション">
        <button
          type="button"
          class="nav-item is-selected"
          data-nav-tab="camera"
          aria-current="page"
        >
          <md-ripple></md-ripple>
          <span class="nav-item__indicator">
            <span class="ms-icon nav-item__icon" data-nav-icon="camera">photo_camera</span>
          </span>
          <span class="nav-item__label">カメラ</span>
        </button>

        <button
          type="button"
          class="nav-item"
          data-nav-tab="image"
        >
          <md-ripple></md-ripple>
          <span class="nav-item__indicator">
            <span class="ms-icon nav-item__icon" data-nav-icon="image">image</span>
          </span>
          <span class="nav-item__label">画像</span>
        </button>

        <button
          type="button"
          class="nav-item"
          data-nav-tab="compare"
        >
          <md-ripple></md-ripple>
          <span class="nav-item__indicator">
            <span class="ms-icon nav-item__icon" data-nav-icon="compare">grid_view</span>
          </span>
          <span class="nav-item__label">比較</span>
        </button>

        <button
          type="button"
          class="nav-item"
          data-nav-tab="info"
        >
          <md-ripple></md-ripple>
          <span class="nav-item__indicator">
            <span class="ms-icon nav-item__icon" data-nav-icon="info">info</span>
          </span>
          <span class="nav-item__label">解説</span>
        </button>
      </nav>

      <!-- ===================== 全画面拡大プレビュー ===================== -->
      <div
        class="fullscreen-overlay"
        id="fullscreen-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="拡大プレビュー"
        aria-hidden="true"
      >
        <canvas id="fullscreen-canvas" class="fullscreen-overlay__canvas"></canvas>
        <button
          type="button"
          class="preview-expand-btn fullscreen-overlay__collapse"
          id="btn-fullscreen-collapse"
          aria-label="元の表示サイズに戻す"
          title="元のサイズに戻す"
        >
          <md-ripple></md-ripple>
          ${COLLAPSE_SVG}
        </button>
      </div>

      <!-- ===================== スナックバー ===================== -->
      <div class="snackbar" id="app-snackbar" role="status" aria-live="polite">
        <span id="app-snackbar-text"></span>
      </div>

      <!-- ===================== ダイアログ群 ===================== -->
      <md-dialog id="image-history-dialog">
        <div slot="headline">最近開いた画像</div>
        <div slot="content" class="dialog-content">
          <div class="history-dialog-list" id="image-history-list"></div>
        </div>
        <div slot="actions">
          <md-text-button id="btn-history-close">閉じる</md-text-button>
        </div>
      </md-dialog>

      <md-dialog id="vision-detail-dialog">
        <div slot="headline" id="vision-detail-headline"></div>
        <div slot="content" class="dialog-content" id="vision-detail-body"></div>
        <div slot="actions">
          <md-text-button id="btn-vision-detail-close">閉じる</md-text-button>
          <md-filled-button id="btn-vision-detail-try">カメラで体験</md-filled-button>
        </div>
      </md-dialog>

      <md-dialog id="compare-zoom-dialog">
        <div slot="headline" id="compare-zoom-headline"></div>
        <div slot="content" class="dialog-content">
          <div class="zoom-canvas-wrap">
            <canvas id="compare-zoom-canvas" class="zoom-canvas"></canvas>
          </div>
          <p class="dialog-paragraph" id="compare-zoom-caption"></p>
        </div>
        <div slot="actions">
          <md-text-button id="btn-compare-zoom-close">閉じる</md-text-button>
          <md-filled-tonal-button id="btn-compare-zoom-save">
            <md-icon slot="icon">download</md-icon>
            保存
          </md-filled-tonal-button>
        </div>
      </md-dialog>

      <md-dialog id="confirm-dialog">
        <div slot="headline" id="confirm-dialog-headline">確認</div>
        <div slot="content" class="dialog-content">
          <p class="dialog-paragraph" id="confirm-dialog-message"></p>
        </div>
        <div slot="actions">
          <md-text-button id="btn-confirm-cancel">キャンセル</md-text-button>
          <md-filled-button id="btn-confirm-ok">削除する</md-filled-button>
        </div>
      </md-dialog>
    </div>
  `;
}
