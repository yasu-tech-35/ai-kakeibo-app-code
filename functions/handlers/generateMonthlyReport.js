// functions/handlers/generateMonthlyReport.js
// 指定した年月（YYYY-MM）の取引データを集計し、Gemini API で診断コメントを生成して
// users/{uid}/monthly_reports/{YYYY-MM} にキャッシュ保存する Cloud Functions v2 関数です。

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { Type } from "@google/genai";
import { loadUserContext } from "../lib/contextLoader.js";
import {
  createGeminiClient,
  DEFAULT_MODEL,
  geminiApiKey,
  REGION,
} from "../lib/geminiClient.js";

/**
 * 1つ前の年月（"YYYY-MM"）を計算するヘルパー関数
 * 例: "2026-01" -> "2025-12"
 */
function getPreviousYearMonth(yearMonth) {
  const [y, m] = yearMonth.split("-").map(Number);
  const date = new Date(y, m - 2, 1);
  const prevY = date.getFullYear();
  const prevM = String(date.getMonth() + 1).padStart(2, "0");
  return `${prevY}-${prevM}`;
}

export const generateMonthlyReport = onCall(
  {
    region: REGION,
    secrets: [geminiApiKey],
    timeoutSeconds: 60,
    memory: "256MiB",
  },
  async (request) => {
    // 1. 認証チェック
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "ログインが必要です。");
    }

    // 2. パラメータ検証
    const { yearMonth, forceRegenerate = false } = request.data ?? {};
    if (typeof yearMonth !== "string" || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      throw new HttpsError(
        "invalid-argument",
        "yearMonth は YYYY-MM 形式で指定してください。"
      );
    }

    const db = getFirestore();
    const reportRef = db.doc(`users/${uid}/monthly_reports/${yearMonth}`);

    // 3. キャッシュ確認（forceRegenerate が false かつ保存済みなら即返却してコスト節約）
    if (!forceRegenerate) {
      const cachedSnap = await reportRef.get();
      if (cachedSnap.exists) {
        return { ...cachedSnap.data(), fromCache: true };
      }
    }

    const prevYearMonth = getPreviousYearMonth(yearMonth);

    // 4. 対象月・前月の取引、ユーザー設定、カテゴリ一覧を並列取得
    const [txSnap, prevTxSnap, userSnap, userContext] = await Promise.all([
      db
        .collection(`users/${uid}/transactions`)
        .where("yearMonth", "==", yearMonth)
        .get(),
      db
        .collection(`users/${uid}/transactions`)
        .where("yearMonth", "==", prevYearMonth)
        .get(),
      db.doc(`users/${uid}`).get(),
      loadUserContext(uid),
    ]);

    const monthlyBudget = Number(userSnap.data()?.monthlyBudget ?? 0);
    const { categories } = userContext;

    // 5. 対象月の収支・カテゴリ別集計（transfer＝振替は収支から除外）
    let totalIncome = 0;
    let totalExpense = 0;
    const categoryTotals = {};

    // 先に有効な支出カテゴリを予算付きで初期化
    for (const cat of categories) {
      if (cat.type === "expense") {
        categoryTotals[cat.id] = {
          name: cat.name,
          amount: 0,
          budget: Number(cat.budget ?? 0),
        };
      }
    }

    for (const docSnap of txSnap.docs) {
      const tx = docSnap.data();
      const amt = Number(tx.amount ?? 0);

      if (tx.type === "income") {
        totalIncome += amt;
      } else if (tx.type === "expense") {
        totalExpense += amt;
        const catKey = tx.categoryId || "uncategorized";
        if (!categoryTotals[catKey]) {
          categoryTotals[catKey] = {
            name: tx.categoryName || "未分類",
            amount: 0,
            budget: 0,
          };
        }
        categoryTotals[catKey].amount += amt;
      }
    }

    // 前月の支出合計（前月比の参考値）
    const prevExpense = prevTxSnap.docs.reduce((sum, d) => {
      const tx = d.data();
      return tx.type === "expense" ? sum + Number(tx.amount ?? 0) : sum;
    }, 0);

    const balance = totalIncome - totalExpense;
    // 貯蓄率（収入0円のときはゼロ除算を避けて0にする）
    const savingsRate =
      totalIncome > 0 ? Math.round((balance / totalIncome) * 1000) / 10 : 0;

    // 収支判定（黒字 / 赤字 / 収支トントン）
    const verdict =
      balance > 0 ? "surplus" : balance < 0 ? "deficit" : "even";

    // Geminiへ渡す要約データ（不要な0円カテゴリは除いてトークンを節約）
    const activeCategorySummary = Object.values(categoryTotals).filter(
      (c) => c.amount > 0 || c.budget > 0
    );

    const prompt = `
あなたは親切で現実的なファイナンシャルプランナーです。
以下の月次家計データをもとに、ユーザー向けの分かりやすい診断レポートをJSONで返してください。

【対象年月】${yearMonth}
【当月収入】${totalIncome.toLocaleString()}円
【当月支出】${totalExpense.toLocaleString()}円
【収支差額】${balance.toLocaleString()}円（貯蓄率: ${savingsRate}%）
【月間総予算】${monthlyBudget.toLocaleString()}円
【前月支出合計】${prevExpense.toLocaleString()}円
【カテゴリ別内訳】
${JSON.stringify(activeCategorySummary, null, 2)}

【出力ルール】
1. summary: 全体の評価と労いを2〜3文で分かりやすくまとめる。
2. factors: 収支や予算に影響した主な要因を2〜4個の短い箇条書きで挙げる。
3. actions: 来月に向けて実践しやすい具体的な改善アクションを3個挙げる。
`;

    try {
      const ai = createGeminiClient();
      const response = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              factors: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              actions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ["summary", "factors", "actions"],
          },
        },
      });

      const diagnosis = JSON.parse(response.text);

      const reportData = {
        yearMonth,
        totalIncome,
        totalExpense,
        prevExpense,
        monthlyBudget,
        balance,
        savingsRate,
        verdict,
        categoryTotals,
        aiDiagnosis: {
          summary: diagnosis.summary || "",
          factors: Array.isArray(diagnosis.factors) ? diagnosis.factors : [],
          actions: Array.isArray(diagnosis.actions) ? diagnosis.actions : [],
          model: DEFAULT_MODEL,
          generatedAt: new Date().toISOString(),
        },
      };

      // Firestore にキャッシュ保存（サーバー権限）
      await reportRef.set({
        ...reportData,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { ...reportData, fromCache: false };
    } catch (err) {
      console.error("generateMonthlyReport error:", err);
      throw new HttpsError(
        "internal",
        "月次AI診断レポートの生成に失敗しました。再試行してください。"
      );
    }
  }
);