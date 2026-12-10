import { computeRanks, hasDifference } from './ranking.js';
import {
  escapeHtml,
  formatAnTuTu,
  formatDiff,
  formatNumber,
  formatRam,
  formatUpdatedAt,
  formatYen,
  getBestNewOffer,
  sourceStatusLabel,
} from './format.js';

const MAX_SELECT = 5;
const STORAGE_KEY = 'tablet-bench-selected-v1';

const state = {
  tablets: [],
  tabletsById: new Map(),
  presets: [],
  defaultSelectedIds: [],
  prices: {},
  priceMeta: null,
  selectedIds: [],
  activeBrand: 'ALL',
  activeSeries: 'ALL',
  sortBy: 'newest',
  searchQuery: '',
  screenPreference: 'larger', // 'larger' | 'smaller' | 'none'
  diffOnly: false,
  pickerOpen: true,
};

let toastTimer = null;

// DOM Refs
const el = {
  priceUpdatedLabel: document.getElementById('price-updated-label'),
  shareUrlBtn: document.getElementById('share-url-btn'),
  slotCounter: document.getElementById('slot-counter'),
  selectedSlots: document.getElementById('selected-slots'),
  togglePickerBtn: document.getElementById('toggle-picker-btn'),
  togglePickerLabel: document.getElementById('toggle-picker-label'),
  pickerBody: document.getElementById('picker-body'),
  presetList: document.getElementById('preset-list'),
  brandTabs: document.getElementById('brand-tabs'),
  seriesBar: document.getElementById('series-bar'),
  sortSelect: document.getElementById('sort-select'),
  tabletSearch: document.getElementById('tablet-search'),
  tabletGrid: document.getElementById('tablet-grid'),
  resetDefaultBtn: document.getElementById('reset-default-btn'),
  clearAllBtn: document.getElementById('clear-all-btn'),
  screenPrefSegmented: document.getElementById('screen-pref-segmented'),
  diffOnlyToggle: document.getElementById('diff-only-toggle'),
  comparisonContainer: document.getElementById('comparison-container'),
  toast: document.getElementById('toast'),
};

async function init() {
  try {
    const [tabletsRes, pricesRes] = await Promise.all([
      fetch('./data/tablets.json', { cache: 'no-cache' }),
      fetch('./data/prices.json', { cache: 'no-cache' }),
    ]);

    if (!tabletsRes.ok || !pricesRes.ok) {
      throw new Error('データファイルの読み込みに失敗しました');
    }

    const tabletsData = await tabletsRes.json();
    const pricesData = await pricesRes.json();

    state.tablets = tabletsData.tablets || [];
    state.tabletsById = new Map(state.tablets.map((t) => [t.id, t]));
    state.presets = tabletsData.presets || [];
    state.defaultSelectedIds = tabletsData.defaultSelectedIds || [];
    state.prices = pricesData.items || {};
    state.priceMeta = pricesData;

    // 初期選択の復元（URLパラメータ > localStorage > デフォルト）
    state.selectedIds = resolveInitialSelection();

    el.priceUpdatedLabel.textContent = formatUpdatedAt(pricesData.updatedAt);

    bindEvents();
    renderAll();
  } catch (err) {
    console.error(err);
    el.comparisonContainer.innerHTML = `
      <div class="empty-state">
        <h3>データの読み込みに失敗しました</h3>
        <p>ローカル環境で確認する場合は <code>python3 -m http.server</code> などのHTTPサーバー経由で開いてください。</p>
      </div>
    `;
  }
}

function resolveInitialSelection() {
  const params = new URLSearchParams(window.location.search);
  const urlIds = params.get('ids');
  if (urlIds) {
    const parsed = urlIds
      .split(',')
      .map((s) => s.trim())
      .filter((id) => state.tabletsById.has(id));
    const unique = [...new Set(parsed)].slice(0, MAX_SELECT);
    if (unique.length > 0) return unique;
  }

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(saved)) {
      const valid = [...new Set(saved.filter((id) => state.tabletsById.has(id)))].slice(0, MAX_SELECT);
      if (valid.length > 0) return valid;
    }
  } catch {
    // ignore storage error
  }

  return state.defaultSelectedIds.filter((id) => state.tabletsById.has(id)).slice(0, MAX_SELECT);
}

function persistSelection() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.selectedIds));
  } catch {
    // ignore
  }
  const url = new URL(window.location.href);
  if (state.selectedIds.length > 0) {
    url.searchParams.set('ids', state.selectedIds.join(','));
  } else {
    url.searchParams.delete('ids');
  }
  window.history.replaceState({}, '', url);
}

function showToast(message) {
  if (!el.toast) return;
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2400);
}

function pulseCounter() {
  el.slotCounter.classList.remove('is-pop');
  void el.slotCounter.offsetWidth;
  el.slotCounter.classList.add('is-pop');
  setTimeout(() => el.slotCounter.classList.remove('is-pop'), 220);
}

function toggleTablet(id) {
  const idx = state.selectedIds.indexOf(id);
  if (idx >= 0) {
    state.selectedIds.splice(idx, 1);
  } else {
    if (state.selectedIds.length >= MAX_SELECT) {
      showToast(`同時に比較できるのは最大${MAX_SELECT}台までです。どれか1台外してから追加してください。`);
      return;
    }
    state.selectedIds.push(id);
  }
  persistSelection();
  pulseCounter();
  renderAll();
}

function moveTablet(id, delta) {
  const idx = state.selectedIds.indexOf(id);
  const nextIdx = idx + delta;
  if (idx < 0 || nextIdx < 0 || nextIdx >= state.selectedIds.length) return;
  const copy = [...state.selectedIds];
  [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
  state.selectedIds = copy;
  persistSelection();
  renderAll();
}

function applyPreset(presetId) {
  const preset = state.presets.find((p) => p.id === presetId);
  if (!preset) return;
  state.selectedIds = preset.ids.filter((id) => state.tabletsById.has(id)).slice(0, MAX_SELECT);
  persistSelection();
  pulseCounter();
  renderAll();
  showToast(`「${preset.label}」を読み込みました`);
}

function bindEvents() {
  el.togglePickerBtn.addEventListener('click', () => {
    state.pickerOpen = !state.pickerOpen;
    el.pickerBody.classList.toggle('is-collapsed', !state.pickerOpen);
    el.togglePickerBtn.setAttribute('aria-expanded', String(state.pickerOpen));
    el.togglePickerLabel.textContent = state.pickerOpen ? '一覧を折りたたむ' : 'タブレット一覧を開く';
  });

  el.resetDefaultBtn.addEventListener('click', () => {
    state.selectedIds = [...state.defaultSelectedIds];
    persistSelection();
    pulseCounter();
    renderAll();
    showToast('おすすめ3台に戻しました');
  });

  el.clearAllBtn.addEventListener('click', () => {
    state.selectedIds = [];
    persistSelection();
    pulseCounter();
    renderAll();
  });

  el.tabletSearch.addEventListener('input', (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderTabletGrid();
  });

  el.sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderTabletGrid();
  });

  el.screenPrefSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.screenPreference = btn.dataset.pref;
    el.screenPrefSegmented.querySelectorAll('.seg-btn').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    renderComparisonTable();
  });

  el.diffOnlyToggle.addEventListener('change', (e) => {
    state.diffOnly = e.target.checked;
    renderComparisonTable();
  });

  el.shareUrlBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('現在の比較URLをコピーしました');
    } catch {
      showToast('URLをアドレスバーからコピーしてください');
    }
  });

  // 委譲イベント（スロット削除 / プリセット / ブランドタブ / タブレット選択 / 比較表ヘッダー操作）
  el.selectedSlots.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-id]');
    if (rm) toggleTablet(rm.dataset.removeId);
  });

  el.presetList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset-id]');
    if (btn) applyPreset(btn.dataset.presetId);
  });

  el.brandTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-brand]');
    if (!tab) return;
    state.activeBrand = tab.dataset.brand;
    state.activeSeries = 'ALL';
    renderBrandTabs();
    renderSeriesBar();
    renderTabletGrid();
  });

  el.seriesBar.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-series]');
    if (!pill) return;
    state.activeSeries = pill.dataset.series;
    renderSeriesBar();
    renderTabletGrid();
  });

  el.tabletGrid.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tablet-id]');
    if (!chip) return;
    toggleTablet(chip.dataset.tabletId);
  });

  el.comparisonContainer.addEventListener('click', (e) => {
    const moveLeft = e.target.closest('[data-move-left]');
    if (moveLeft) {
      moveTablet(moveLeft.dataset.moveLeft, -1);
      return;
    }
    const moveRight = e.target.closest('[data-move-right]');
    if (moveRight) {
      moveTablet(moveRight.dataset.moveRight, 1);
      return;
    }
    const remove = e.target.closest('[data-head-remove]');
    if (remove) {
      toggleTablet(remove.dataset.headRemove);
      return;
    }
    const restore = e.target.closest('[data-restore-default]');
    if (restore) {
      state.selectedIds = [...state.defaultSelectedIds];
      persistSelection();
      renderAll();
    }
  });
}

function renderAll() {
  renderCounterAndSlots();
  renderPresets();
  renderBrandTabs();
  renderSeriesBar();
  renderTabletGrid();
  renderComparisonTable();
}

function renderCounterAndSlots() {
  const count = state.selectedIds.length;
  el.slotCounter.textContent = `${count} / ${MAX_SELECT}台 選択中`;
  el.slotCounter.classList.toggle('is-full', count >= MAX_SELECT);

  const slotsHtml = [];
  for (let i = 0; i < MAX_SELECT; i++) {
    const id = state.selectedIds[i];
    const tablet = id ? state.tabletsById.get(id) : null;
    if (tablet) {
      slotsHtml.push(`
        <div class="slot-pill">
          <div class="slot-pill-main">
            <span class="slot-num">${i + 1}</span>
            <span class="slot-name" title="${escapeHtml(tablet.name)}">${escapeHtml(tablet.shortName)}</span>
          </div>
          <button type="button" class="slot-remove" data-remove-id="${escapeHtml(tablet.id)}" aria-label="${escapeHtml(tablet.name)}を比較から外す">×</button>
        </div>
      `);
    } else {
      slotsHtml.push(`
        <div class="slot-pill is-empty">
          <div class="slot-pill-main">
            <span class="slot-num">${i + 1}</span>
            <span class="slot-name">空き枠</span>
          </div>
        </div>
      `);
    }
  }
  el.selectedSlots.innerHTML = slotsHtml.join('');
}

function renderPresets() {
  el.presetList.innerHTML = state.presets
    .map(
      (p) => `
      <button type="button" class="preset-btn" data-preset-id="${escapeHtml(p.id)}" title="${escapeHtml(p.description)}">
        ${escapeHtml(p.label)}
      </button>
    `
    )
    .join('');
}

function renderBrandTabs() {
  const counts = new Map();
  for (const t of state.tablets) {
    counts.set(t.brand, (counts.get(t.brand) || 0) + 1);
  }
  const brands = ['ALL', ...counts.keys()];

  el.brandTabs.innerHTML = brands
    .map((brand) => {
      const label = brand === 'ALL' ? 'すべて' : brand;
      const count = brand === 'ALL' ? state.tablets.length : counts.get(brand);
      const active = state.activeBrand === brand;
      return `
        <button type="button" role="tab" aria-selected="${active}" class="brand-tab ${active ? 'is-active' : ''}" data-brand="${escapeHtml(brand)}">
          ${escapeHtml(label)}<span class="brand-count">${count}</span>
        </button>
      `;
    })
    .join('');
}

function renderSeriesBar() {
  const scopeTablets =
    state.activeBrand === 'ALL'
      ? state.tablets
      : state.tablets.filter((t) => t.brand === state.activeBrand);

  const seriesCounts = new Map();
  for (const t of scopeTablets) {
    seriesCounts.set(t.series, (seriesCounts.get(t.series) || 0) + 1);
  }

  // 「すべて」タブ時は代表的な主要シリーズを表示し、メーカー選択時はそのメーカーの全シリーズを表示
  const featuredSeries = ['iPad', 'iPad mini', 'iPad Air', 'iPad Pro', 'Xiaomi Pad', 'Redmi Pad', 'Galaxy Tab S', 'Surface Pro'];
  const seriesKeys =
    state.activeBrand === 'ALL'
      ? featuredSeries.filter((s) => seriesCounts.has(s))
      : [...seriesCounts.keys()];

  const pillsHtml = [
    `<button type="button" class="series-pill ${state.activeSeries === 'ALL' ? 'is-active' : ''}" data-series="ALL">全シリーズ<span class="brand-count">${scopeTablets.length}</span></button>`,
    ...seriesKeys.map(
      (s) => `
      <button type="button" class="series-pill ${state.activeSeries === s ? 'is-active' : ''}" data-series="${escapeHtml(s)}">
        ${escapeHtml(s)}<span class="brand-count">${seriesCounts.get(s)}</span>
      </button>
    `
    ),
  ];

  el.seriesBar.innerHTML = pillsHtml.join('');
}

function getEffectiveLowestPrice(tabletId) {
  const p = state.prices[tabletId];
  const bestNew = getBestNewOffer(p);
  if (bestNew) return bestNew.price;
  return p?.mercari?.price || p?.usedShop?.price || Number.MAX_SAFE_INTEGER;
}

function renderTabletGrid() {
  const query = state.searchQuery;
  const isFull = state.selectedIds.length >= MAX_SELECT;

  const filtered = state.tablets.filter((t) => {
    if (state.activeBrand !== 'ALL' && t.brand !== state.activeBrand) return false;
    if (state.activeSeries !== 'ALL' && t.series !== state.activeSeries) return false;
    if (!query) return true;
    const haystack = `${t.brand} ${t.series} ${t.name} ${t.releaseYear} ${t.chip} ${t.panelType} ${t.screenInch}インチ ${t.tagline} ${t.os}`.toLowerCase();
    return query.split(/\s+/).every((word) => haystack.includes(word));
  });

  filtered.sort((a, b) => {
    switch (state.sortBy) {
      case 'oldest':
        return a.releaseYear - b.releaseYear || a.name.localeCompare(b.name, 'ja');
      case 'price-asc':
        return getEffectiveLowestPrice(a.id) - getEffectiveLowestPrice(b.id);
      case 'perf-desc':
        return (b.antutu || 0) - (a.antutu || 0);
      case 'weight-asc':
        return (a.weightG || 9999) - (b.weightG || 9999);
      case 'newest':
      default:
        return b.releaseYear - a.releaseYear || (b.antutu || 0) - (a.antutu || 0);
    }
  });

  if (filtered.length === 0) {
    el.tabletGrid.innerHTML = `<div class="grid-empty">「${escapeHtml(state.searchQuery)}」に一致するタブレットが見つかりませんでした。</div>`;
    return;
  }

  el.tabletGrid.innerHTML = filtered
    .map((t) => {
      const selectedIdx = state.selectedIds.indexOf(t.id);
      const isSelected = selectedIdx >= 0;
      const limitDisabled = !isSelected && isFull;
      const priceEntry = state.prices[t.id];
      const bestNew = getBestNewOffer(priceEntry);
      const mercariPrice = priceEntry?.mercari?.price;

      return `
        <button
          type="button"
          class="tablet-chip ${isSelected ? 'is-selected' : ''} ${limitDisabled ? 'is-limit-disabled' : ''}"
          data-tablet-id="${escapeHtml(t.id)}"
          aria-pressed="${isSelected}"
          aria-disabled="${limitDisabled}"
        >
          <div class="chip-top">
            <span><span class="chip-brand">${escapeHtml(t.brand)}</span><span class="chip-year">${t.releaseYear}</span></span>
            <span class="chip-badge">${isSelected ? `✓ #${selectedIdx + 1}` : '+ 比較'}</span>
          </div>
          <div class="chip-name">${escapeHtml(t.name)}</div>
          <div class="chip-specs">${t.screenInch}" / ${escapeHtml(t.chip)} / ${t.weightG}g</div>
          <div class="chip-price-line">
            <span class="chip-price-new">${bestNew ? `新品 ${formatYen(bestNew.price)}` : '新品 終売'}</span>
            <span class="chip-price-used">中古 ${mercariPrice ? formatYen(mercariPrice) : '—'}</span>
          </div>
        </button>
      `;
    })
    .join('');
}

/**
 * 比較表の行定義を生成
 */
function buildComparisonSections(selectedTablets) {
  const maxAnTuTu = Math.max(...selectedTablets.map((t) => t.antutu || 0), 1);

  return [
    {
      id: 'performance',
      title: '1. 処理性能・メモリ・OS',
      isPrice: false,
      rows: [
        {
          id: 'chip',
          label: '搭載チップ (SoC)',
          hint: '処理能力の心臓部',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => t.chip,
          render: (t) => ({ primary: t.chip, secondary: `${t.releaseYear}年発売` }),
        },
        {
          id: 'antutu',
          label: '処理性能スコア',
          hint: 'AnTuTu目安・高いほど金',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.antutu,
          render: (t) => ({
            primary: formatAnTuTu(t.antutu),
            secondary: `実測目安 ${formatNumber(t.antutu)}`,
            barPercent: Math.max(8, Math.round((t.antutu / maxAnTuTu) * 100)),
          }),
        },
        {
          id: 'ram',
          label: 'メモリ (RAM)',
          hint: '多いほどマルチタスクに強い',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.ramGb,
          render: (t) => ({ primary: formatRam(t.ramGb) }),
        },
        {
          id: 'storage',
          label: '最小ストレージ',
          hint: '標準構成・多いほど金',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.storageMinGb,
          render: (t) => ({
            primary: `${t.storageMinGb} GB`,
            secondary: t.storageOptions,
          }),
        },
        {
          id: 'os',
          label: 'OS',
          hint: 'アプリ資産・操作体系',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => t.os,
          render: (t) => ({ primary: t.os }),
        },
      ],
    },
    {
      id: 'display',
      title: '2. ディスプレイ',
      isPrice: false,
      rows: [
        {
          id: 'screenInch',
          label: '画面サイズ',
          hint:
            state.screenPreference === 'larger'
              ? '大画面ほど金（上で切替可）'
              : state.screenPreference === 'smaller'
              ? 'コンパクトほど金（上で切替可）'
              : '順位判定オフ',
          rankDir:
            state.screenPreference === 'larger'
              ? 'higher'
              : state.screenPreference === 'smaller'
              ? 'lower'
              : 'none',
          isNumeric: true,
          getValue: (t) => t.screenInch,
          render: (t) => ({ primary: `${t.screenInch.toFixed(1)} インチ` }),
        },
        {
          id: 'ppi',
          label: '精細度 (PPI) / 解像度',
          hint: '文字のくっきり感・高いほど金',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.ppi,
          render: (t) => ({
            primary: `${t.ppi} ppi`,
            secondary: t.resolution,
          }),
        },
        {
          id: 'refreshHz',
          label: 'リフレッシュレート',
          hint: '滑らかさ・高いほど金',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.refreshHz,
          render: (t) => ({ primary: `${t.refreshHz} Hz` }),
        },
        {
          id: 'brightness',
          label: '最大輝度',
          hint: '屋外の見やすさ・高いほど金',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.brightnessNit,
          render: (t) => ({ primary: `${formatNumber(t.brightnessNit)} nit` }),
        },
        {
          id: 'panel',
          label: 'パネル種別',
          hint: '発色・黒の締まり',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => t.panelType,
          render: (t) => ({ primary: t.panelType }),
        },
      ],
    },
    {
      id: 'mobility',
      title: '3. 携帯性・バッテリー',
      isPrice: false,
      rows: [
        {
          id: 'weight',
          label: '本体重量',
          hint: '軽いほど金',
          rankDir: 'lower',
          isNumeric: true,
          getValue: (t) => t.weightG,
          render: (t) => ({ primary: `${formatNumber(t.weightG)} g` }),
        },
        {
          id: 'thickness',
          label: '薄さ',
          hint: '薄いほど金',
          rankDir: 'lower',
          isNumeric: true,
          getValue: (t) => t.thicknessMm,
          render: (t) => ({ primary: `${t.thicknessMm} mm` }),
        },
        {
          id: 'battery',
          label: 'バッテリー容量',
          hint: '大きいほど金',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.batteryMah,
          render: (t) => ({ primary: `${formatNumber(t.batteryMah)} mAh` }),
        },
        {
          id: 'charging',
          label: '急速充電出力',
          hint: '高いほど短時間で充電',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.chargingW,
          render: (t) => ({ primary: `${t.chargingW} W` }),
        },
      ],
    },
    {
      id: 'features',
      title: '4. 機能・ペン・拡張性',
      isPrice: false,
      rows: [
        {
          id: 'speakers',
          label: 'スピーカー数',
          hint: '多いほど迫力あり',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.speakers,
          render: (t) => ({
            primary: `${t.speakers} 基`,
            secondary: t.speakerNote,
          }),
        },
        {
          id: 'stylus',
          label: 'スタイラスペン',
          hint: '手書きノート・イラスト',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => t.stylus,
          render: (t) => ({ primary: t.stylus }),
        },
        {
          id: 'water',
          label: '防水・防塵',
          hint: 'お風呂・屋外利用',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => t.waterResistance,
          render: (t) => ({ primary: t.waterResistance }),
        },
        {
          id: 'biometrics',
          label: '生体認証',
          hint: 'ロック解除の快適さ',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => t.biometrics,
          render: (t) => ({ primary: t.biometrics }),
        },
        {
          id: 'microSd',
          label: 'microSD拡張',
          hint: '容量追加の可否',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => (t.microSd ? '対応' : '非対応'),
          render: (t) => ({ primary: t.microSd ? '対応' : '非対応' }),
        },
        {
          id: 'usb',
          label: 'USB端子・映像出力',
          hint: 'データ転送・外部モニター',
          rankDir: 'none',
          isNumeric: false,
          getValue: (t) => t.usb,
          render: (t) => ({ primary: t.usb }),
        },
        {
          id: 'camera',
          label: 'カメラ (背面 / 前面)',
          hint: '背面画素数が高いほど金',
          rankDir: 'higher',
          isNumeric: true,
          getValue: (t) => t.rearCameraMp,
          render: (t) => ({
            primary: `${t.rearCameraMp}MP / ${t.frontCameraMp}MP`,
          }),
        },
      ],
    },
    {
      id: 'prices',
      title: '5. 新品・中古の最新価格（クリックで元サイトへ移動）',
      isPrice: true,
      rows: [
        {
          id: 'best-new-price',
          label: '新品 最安価格',
          hint: '公式/Amazon/楽天の最安・安いほど金',
          rankDir: 'lower',
          isPriceRow: true,
          isBestPrice: true,
          getPriceOffer: (t) => getBestNewOffer(state.prices[t.id]),
        },
        {
          id: 'official-price',
          label: '新品：公式ストア',
          hint: 'メーカー直販・安いほど金',
          rankDir: 'lower',
          isPriceRow: true,
          storeName: '公式ストア',
          getPriceOffer: (t) => state.prices[t.id]?.official || null,
        },
        {
          id: 'amazon-price',
          label: '新品：Amazon',
          hint: 'Amazon実売・安いほど金',
          rankDir: 'lower',
          isPriceRow: true,
          storeName: 'Amazon',
          getPriceOffer: (t) => state.prices[t.id]?.amazon || null,
        },
        {
          id: 'rakuten-price',
          label: '新品：楽天市場',
          hint: '楽天市場最安目安・安いほど金',
          rankDir: 'lower',
          isPriceRow: true,
          storeName: '楽天市場',
          getPriceOffer: (t) => state.prices[t.id]?.rakuten || null,
        },
        {
          id: 'mercari-price',
          label: '中古：メルカリ相場',
          hint: '個人売買の中古目安・安いほど金',
          rankDir: 'lower',
          isPriceRow: true,
          storeName: 'メルカリ',
          getPriceOffer: (t) => state.prices[t.id]?.mercari || null,
        },
        {
          id: 'used-shop-price',
          label: '中古：専門店 (イオシス)',
          hint: '保証付き中古目安・安いほど金',
          rankDir: 'lower',
          isPriceRow: true,
          storeName: 'イオシス',
          getPriceOffer: (t) => state.prices[t.id]?.usedShop || null,
        },
      ],
    },
  ];
}

function renderRankBadge(rank) {
  if (!rank) return '';
  const labels = { 1: '1位', 2: '2位', 3: '3位' };
  return `
    <span class="rank-badge rank-badge-${rank}" aria-label="${labels[rank]}">
      <span class="rank-pip pip-${rank}" aria-hidden="true">${rank}</span>
      ${labels[rank]}
    </span>
  `;
}

function renderSilhouette(tablet) {
  // 8.3インチ〜14.6インチの実寸比率を視覚化（幅最大62px）
  const scale = tablet.screenInch / 14.6;
  const widthPx = Math.round(34 + scale * 30);
  const heightPx = Math.round(widthPx / (tablet.aspectRatio || 1.5));
  const isOled = /OLED|AMOLED|有機EL/i.test(tablet.panelType);

  return `
    <div class="silhouette-stage">
      <div class="tablet-silhouette ${isOled ? 'is-oled' : ''}" style="width:${widthPx}px;height:${heightPx}px;" title="画面サイズ ${tablet.screenInch}インチ">
        <span class="silhouette-inch">${tablet.screenInch}"</span>
      </div>
      <div class="silhouette-meta">
        <div>${tablet.weightG}g / ${tablet.thicknessMm}mm</div>
        <div>${isOled ? '有機EL' : '液晶'} ${tablet.refreshHz}Hz</div>
      </div>
    </div>
  `;
}

function renderComparisonTable() {
  const selected = state.selectedIds
    .map((id) => state.tabletsById.get(id))
    .filter(Boolean);

  if (selected.length === 0) {
    el.comparisonContainer.innerHTML = `
      <div class="empty-state">
        <h3>比較するタブレットがまだ選ばれていません</h3>
        <p>上のタブレット一覧から <strong>1〜5台</strong> を選ぶと、ここに横並びのスペック表と金・銀・銅ランキング、新品・中古価格リンクが表示されます。</p>
        <button type="button" class="btn btn-secondary btn-sm" data-restore-default>おすすめ3台で比較してみる</button>
      </div>
    `;
    return;
  }

  const sections = buildComparisonSections(selected);

  // 各行の順位を先行計算し、機種ごとの総合メダル数を集計
  const medalCounts = selected.map(() => ({ 1: 0, 2: 0, 3: 0 }));
  const computedSections = sections.map((sec) => {
    const computedRows = [];
    for (const row of sec.rows) {
      let rawValues;
      if (row.isPriceRow) {
        rawValues = selected.map((t) => {
          const offer = row.getPriceOffer(t);
          return offer && typeof offer.price === 'number' ? offer.price : null;
        });
      } else {
        rawValues = selected.map((t) => row.getValue(t));
      }

      if (state.diffOnly && !sec.isPrice && !hasDifference(rawValues)) {
        continue;
      }

      const ranks = computeRanks(rawValues, row.rankDir);
      ranks.forEach((r, idx) => {
        if (r && medalCounts[idx]) {
          medalCounts[idx][r] += 1;
        }
      });

      computedRows.push({ row, ranks });
    }
    return { ...sec, computedRows };
  });

  const colCount = selected.length + 1;

  // ヘッダー生成
  const theadHtml = `
    <thead>
      <tr>
        <th scope="col" class="corner-cell col-label">
          <div class="corner-title">SPEC &amp; PRICE</div>
          <p class="corner-sub">${selected.length}台を比較中${selected.length === 1 ? '（2台以上で金銀銅判定）' : ''}</p>
        </th>
        ${selected
          .map((t, idx) => {
            const m = medalCounts[idx];
            return `
              <th scope="col" class="tablet-head-cell">
                <div class="head-top-bar">
                  <span class="head-brand-tag">${escapeHtml(t.brand)}</span>
                  <div class="head-controls">
                    <button type="button" class="icon-mini-btn" data-move-left="${escapeHtml(t.id)}" ${idx === 0 ? 'disabled' : ''} aria-label="${escapeHtml(t.name)}を左へ移動" title="左へ移動">←</button>
                    <button type="button" class="icon-mini-btn" data-move-right="${escapeHtml(t.id)}" ${idx === selected.length - 1 ? 'disabled' : ''} aria-label="${escapeHtml(t.name)}を右へ移動" title="右へ移動">→</button>
                    <button type="button" class="icon-mini-btn remove-btn" data-head-remove="${escapeHtml(t.id)}" aria-label="${escapeHtml(t.name)}を比較から外す" title="比較から外す">×</button>
                  </div>
                </div>
                ${renderSilhouette(t)}
                <h3 class="head-model-name">${escapeHtml(t.name)}</h3>
                <p class="head-tagline">${escapeHtml(t.tagline)}</p>
                ${
                  selected.length >= 2
                    ? `
                  <div class="medal-tally" aria-label="獲得メダル数 金${m[1]} 銀${m[2]} 銅${m[3]}">
                    <span class="tally-chip tally-gold"><span class="rank-pip pip-1" aria-hidden="true">1</span>${m[1]}</span>
                    <span class="tally-chip tally-silver"><span class="rank-pip pip-2" aria-hidden="true">2</span>${m[2]}</span>
                    <span class="tally-chip tally-bronze"><span class="rank-pip pip-3" aria-hidden="true">3</span>${m[3]}</span>
                  </div>
                `
                    : ''
                }
              </th>
            `;
          })
          .join('')}
      </tr>
    </thead>
  `;

  // ボディ生成
  const tbodyParts = [];
  for (const sec of computedSections) {
    if (sec.computedRows.length === 0) continue;

    tbodyParts.push(`
      <tr class="section-row ${sec.isPrice ? 'is-price-section' : ''}">
        <td colspan="${colCount}">
          <span class="section-sticky-text">${escapeHtml(sec.title)}</span>
        </td>
      </tr>
    `);

    for (const { row, ranks } of sec.computedRows) {
      const cellsHtml = selected
        .map((t, idx) => {
          const rank = ranks[idx];
          const rankClass = rank ? `rank-${rank}` : '';

          if (row.isPriceRow) {
            const offer = row.getPriceOffer(t);
            const storeLabel = offer?.label || row.storeName || '';
            const safeUrl = offer?.url || t.officialUrl;

            if (!offer || !offer.price) {
              const isOfficial = row.id === 'official-price';
              const linkText = isOfficial
                ? '販売終了（仕様ページ ↗）'
                : row.isBestPrice
                ? '新品終売（中古を参照）'
                : `${storeLabel || 'ストア'}で探す ↗`;
              return `
                <td class="value-cell">
                  <div class="cell-text-stack">
                    ${
                      row.isBestPrice
                        ? `<span class="cell-secondary">${escapeHtml(linkText)}</span>`
                        : `<a class="price-search-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(linkText)}</a>`
                    }
                  </div>
                </td>
              `;
            }

            const statusInfo = sourceStatusLabel(offer.status);
            const diffInfo = formatDiff(offer.diff);

            return `
              <td class="value-cell is-numeric ${rankClass} ${row.isBestPrice ? 'price-row-best' : ''}">
                <div class="cell-inner">
                  <div class="cell-text-stack">
                    <a class="price-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(t.name)}の${escapeHtml(storeLabel)}ページを開く">
                      <span class="price-amount">${formatYen(offer.price)}</span>
                      <span class="ext-arrow" aria-hidden="true">↗</span>
                    </a>
                    <div class="price-meta-row">
                      ${row.isBestPrice && storeLabel ? `<span class="store-tag">${escapeHtml(storeLabel)}</span>` : ''}
                      <span class="source-tag ${statusInfo.isLive ? 'is-live' : ''}">${escapeHtml(statusInfo.text)}</span>
                      ${diffInfo ? `<span class="diff-pill diff-${diffInfo.direction}">${escapeHtml(diffInfo.text)}</span>` : ''}
                    </div>
                  </div>
                  ${renderRankBadge(rank)}
                </div>
              </td>
            `;
          }

          const rendered = row.render(t);
          return `
            <td class="value-cell ${row.isNumeric ? 'is-numeric' : ''} ${rankClass}">
              <div class="cell-inner">
                <div class="cell-text-stack">
                  <span class="cell-primary">${escapeHtml(rendered.primary)}</span>
                  ${rendered.secondary ? `<span class="cell-secondary">${escapeHtml(rendered.secondary)}</span>` : ''}
                </div>
                ${renderRankBadge(rank)}
              </div>
              ${
                typeof rendered.barPercent === 'number'
                  ? `<div class="mini-bar-track" aria-hidden="true"><div class="mini-bar-fill" style="width:${rendered.barPercent}%"></div></div>`
                  : ''
              }
            </td>
          `;
        })
        .join('');

      tbodyParts.push(`
        <tr>
          <th scope="row" class="label-cell">
            <span class="label-title">${escapeHtml(row.label)}</span>
            ${row.hint ? `<span class="label-hint">${escapeHtml(row.hint)}</span>` : ''}
          </th>
          ${cellsHtml}
        </tr>
      `);
    }
  }

  el.comparisonContainer.innerHTML = `
    <table class="compare-table" style="--col-count: ${selected.length}">
      <colgroup>
        <col class="col-label">
        ${selected.map(() => '<col>').join('')}
      </colgroup>
      ${theadHtml}
      <tbody>
        ${tbodyParts.join('')}
      </tbody>
    </table>
  `;
}

init();
