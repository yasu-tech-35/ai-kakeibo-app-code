// src/utils/dateUtil.js
// 日付や年月の変換を日本時間（JST）基準で安全に行うユーティリティです。

/**
 * 現在の年月を "YYYY-MM" 形式で返します（例: "2026-12"）。
 */
export function getCurrentYearMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/**
 * 今日の日付を "YYYY-MM-DD" 形式で返します（例: "2026-12-31"）。
 */
export function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Firestoreの Timestamp または Date を "YYYY-MM-DD" 形式の文字列に変換します。
 * input[type="date"] の初期値や一覧表示で使います。
 */
export function formatDateToInput(value) {
  if (!value) return getTodayDateString();
  // FirestoreのTimestamp型には toDate() メソッドがあります
  const dateObj = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  if (Number.isNaN(dateObj.getTime())) return getTodayDateString();

  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * "YYYY-MM-DD" 形式の文字列から "YYYY-MM" を切り出します。
 */
export function toYearMonth(dateString) {
  if (!dateString || dateString.length < 7) return getCurrentYearMonth();
  return dateString.slice(0, 7);
}

/**
 * "YYYY-MM-DD" 形式の文字列をローカル時刻の Date オブジェクト（12:00:00）に変換します。
 * 00:00:00 にするとタイムゾーンのズレで前日扱いになることがあるため、正午に設定するのが安全です。
 */
export function parseDateString(dateString) {
  const [y, m, d] = (dateString || getTodayDateString()).split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}