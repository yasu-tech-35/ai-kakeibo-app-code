// src/services/aiService.js
// Cloud Functions v2（Gemini AI連携・サーバー集計関数）を呼び出すためのサービス（最終版）

import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";

/**
 * レシート画像を analyzeReceipt 関数へ送信し、カテゴリ単位のJSONを取得します（第7回）。
 */
export async function analyzeReceiptImage({ imageBase64, mimeType = "image/jpeg" }) {
  const callable = httpsCallable(functions, "analyzeReceipt", {
    timeout: 65000,
  });
  const result = await callable({ imageBase64, mimeType });
  return result.data;
}

/**
 * チャットメッセージを processChatInput 関数へ送信し、意図判定結果を取得します（第8回）。
 */
export async function sendChatMessage(message) {
  const callable = httpsCallable(functions, "processChatInput", {
    timeout: 35000,
  });
  const result = await callable({ message });
  return result.data;
}

/**
 * 資産スナップショットを手動で記録・更新します（第9回）。
 */
export async function requestSaveAssetSnapshot(yearMonth) {
  const callable = httpsCallable(functions, "saveAssetSnapshot", {
    timeout: 35000,
  });
  const result = await callable(yearMonth ? { yearMonth } : {});
  return result.data;
}

/**
 * 月次収支・AI診断レポートを取得／生成します（第10回）。
 *
 * @param {string} yearMonth - "YYYY-MM" 形式
 * @param {boolean} [forceRegenerate=false] - true のときキャッシュを無視して再診断
 */
export async function requestMonthlyReport(yearMonth, forceRegenerate = false) {
  const callable = httpsCallable(functions, "generateMonthlyReport", {
    timeout: 65000,
  });
  const result = await callable({ yearMonth, forceRegenerate });
  return result.data;
}

/**
 * 年次収支・AI診断レポートを取得／生成します（第10回）。
 *
 * @param {string} year - "YYYY" 形式
 * @param {boolean} [forceRegenerate=false] - true のときキャッシュを無視して再診断
 */
export async function requestYearlyReport(year, forceRegenerate = false) {
  const callable = httpsCallable(functions, "generateYearlyReport", {
    timeout: 65000,
  });
  const result = await callable({ year, forceRegenerate });
  return result.data;
}