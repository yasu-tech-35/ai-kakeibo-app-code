// functions/lib/geminiClient.js
// Cloud Functions 全体で共有する Gemini API・リージョン・Secret の定義ファイルです。

import { defineSecret } from "firebase-functions/params";
import { GoogleGenAI } from "@google/genai";

// Firestoreと同じ東京リージョン（asia-northeast1）に統一して通信を高速化します。
export const REGION = "asia-northeast1";

// Secret Manager に登録した GEMINI_API_KEY を参照するための定義です。
// 実際の値はこのファイルには書かれず、実行時にのみ安全に注入されます。
export const geminiApiKey = defineSecret("GEMINI_API_KEY");

// 標準で使用するGeminiモデル
// 低コストかつ高速な gemini-2.5-flash-lite を基本とします。
// レシートの文字が読み取りにくい場合などは環境変数 GEMINI_MODEL で切り替え可能です。
export const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";

/**
 * Gemini API クライアントを生成して返すヘルパー関数
 * ※必ず onCall / onSchedule のハンドラ実行中に呼び出してください。
 */
export function createGeminiClient() {
  return new GoogleGenAI({ apiKey: geminiApiKey.value(), httpOptions: { apiVersion: "v1beta" }, });
}

/**
 * 日本時間（Asia/Tokyo）基準で「今日の日付（YYYY-MM-DD）」を返します。
 * Cloud Functions のサーバー時計は UTC（世界標準時）のため、タイムゾーンの明示が必須です。
 */
export function getTodayJst() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}