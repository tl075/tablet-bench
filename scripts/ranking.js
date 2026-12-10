/**
 * 金・銀・銅の厳密順位計算エンジン
 *
 * - 2台以上の比較時にのみ順位（1=金, 2=銀, 3=銅）を付与
 * - 同率（タイ）は標準競技順位（例: 1, 1, 3）
 * - 比較対象の有効値がすべて同じ場合はノイズ防止のためメダル非表示
 */

/**
 * 数値配列に対して各インデックスの順位 (1 | 2 | 3 | null) を返す
 * @param {Array<number | null | undefined>} values
 * @param {'higher' | 'lower' | 'none'} direction
 * @returns {Array<1 | 2 | 3 | null>}
 */
export function computeRanks(values, direction = 'higher') {
  const result = values.map(() => null);
  if (direction === 'none' || values.length < 2) {
    return result;
  }

  const validEntries = values
    .map((v, idx) => ({ value: typeof v === 'number' && Number.isFinite(v) ? v : null, idx }))
    .filter((item) => item.value !== null);

  if (validEntries.length < 2) {
    return result;
  }

  // すべて同値なら勝敗がないため順位を付けない
  const uniqueValues = new Set(validEntries.map((item) => item.value));
  if (uniqueValues.size <= 1) {
    return result;
  }

  const sorted = [...validEntries].sort((a, b) =>
    direction === 'higher' ? b.value - a.value : a.value - b.value
  );

  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i].value !== sorted[i - 1].value) {
      currentRank = i + 1;
    }
    if (currentRank <= 3) {
      result[sorted[i].idx] = currentRank;
    }
  }

  return result;
}

/**
 * 項目ごとに値に差があるかどうか判定（「差がある項目のみ」フィルタ用）
 * @param {Array<string | number | boolean | null | undefined>} values
 * @returns {boolean}
 */
export function hasDifference(values) {
  if (values.length <= 1) return true;
  const normalized = values.map((v) => (v === null || v === undefined ? '' : String(v).trim()));
  return new Set(normalized).size > 1;
}
