// functions/index.js
// Cloud Functions v2 のエントリーポイント（最終版）

import { initializeApp } from "firebase-admin/app";

// Admin SDK を初期化
initializeApp();

// 第6回：レシートOCR解析関数
export { analyzeReceipt } from "./handlers/analyzeReceipt.js";

// 第8回：チャット意図判定関数
export { processChatInput } from "./handlers/processChatInput.js";

// 第9回：月末資産スナップショット（手動・定期実行）
export {
  saveAssetSnapshot,
  scheduledAssetSnapshot,
} from "./handlers/saveAssetSnapshot.js";

// 第10回：月次・年次AI診断レポート関数
export { generateMonthlyReport } from "./handlers/generateMonthlyReport.js";
export { generateYearlyReport } from "./handlers/generateYearlyReport.js";