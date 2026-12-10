/**
 * 数値・通貨・日付・ストア情報のフォーマッタ
 */

const yenFormatter = new Intl.NumberFormat('ja-JP');
const intFormatter = new Intl.NumberFormat('ja-JP');

export function formatYen(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return '—';
  }
  return `¥${yenFormatter.format(Math.round(amount))}`;
}

export function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return intFormatter.format(value);
}

export function formatAnTuTu(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return '—';
  if (score < 10000) {
    return `約${intFormatter.format(score)}点`;
  }
  const man = score >= 100000 ? Math.round(score / 10000) : (score / 10000).toFixed(1);
  return `約${man}万点`;
}

export function formatRam(ramGb) {
  if (typeof ramGb !== 'number' || !Number.isFinite(ramGb)) return '—';
  if (ramGb < 1) {
    return `${Math.round(ramGb * 1024)} MB`;
  }
  return `${ramGb} GB`;
}

export function formatUpdatedAt(isoString) {
  if (!isoString) return '更新日時不明';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `価格更新: ${y}/${m}/${day} ${hh}:${mm}`;
}

export function formatDiff(diff) {
  if (typeof diff !== 'number' || !Number.isFinite(diff) || diff === 0) return null;
  const sign = diff > 0 ? '+' : '-';
  return {
    text: `${sign}¥${yenFormatter.format(Math.abs(Math.round(diff)))}`,
    direction: diff < 0 ? 'down' : 'up',
  };
}

export function sourceStatusLabel(status) {
  switch (status) {
    case 'live':
    case 'api':
      return { text: '自動取得', isLive: true };
    case 'official':
      return { text: '公式価格', isLive: false };
    case 'discontinued':
      return { text: '販売終了', isLive: false };
    case 'search':
      return { text: '検索リンク', isLive: false };
    default:
      return { text: '参考相場', isLive: false };
  }
}

/**
 * 新品（公式・Amazon・楽天）の中で最安のオファーを抽出
 */
export function getBestNewOffer(priceEntry) {
  if (!priceEntry) return null;
  const candidates = [
    { key: 'official', label: '公式ストア', ...(priceEntry.official || {}) },
    { key: 'amazon', label: 'Amazon', ...(priceEntry.amazon || {}) },
    { key: 'rakuten', label: '楽天市場', ...(priceEntry.rakuten || {}) },
  ].filter((c) => typeof c.price === 'number' && Number.isFinite(c.price) && c.price > 0);

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.price - b.price);
  return candidates[0];
}

/**
 * HTMLエスケープ
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
