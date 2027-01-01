// functions/handlers/generateYearlyReport.js
// 指定した年（YYYY）の12ヶ月分の取引データを集計し、Gemini API で年間総括診断を生成して
// users/{uid}/yearly_reports/{YYYY} にキャッシュ保存する Cloud Functions v2 関数です。

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { Type } from "@google/genai";
import {
  createGeminiClient,
  DEFAULT_MODEL,
  geminiApiKey,
  REGION,
} from "../lib/geminiClient.js";

export const generateYearlyReport = onCall(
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
    const { year, forceRegenerate = false } = request.data ?? {};
    if (typeof year !== "string" || !/^\d{4}$/.test(year)) {
      throw new HttpsError(
        "invalid-argument",
        "year は YYYY 形式（例: \"2026\"）で指定してください。"
      );
    }

    const db = getFirestore();
    const reportRef = db.doc(`users/${uid}/yearly_reports/${year}`);

    // 3. キャッシュ確認
    if (!forceRegenerate) {
      const cachedSnap = await reportRef.get();
      if (cachedSnap.exists) {
        return { ...cachedSnap.data(), fromCache: true };
      }
    }

    // 4. 対象年の1月〜12月の取引データを一括取得
    const txSnap = await db
      .collection(`users/${uid}/transactions`)
      .where("yearMonth", ">=", `${year}-01`)
      .where("yearMonth", "<=", `${year}-12`)
      .get();

    // 月別集計マップ（"01"〜"12"）を初期化
    const monthlyTotals = {};
    for (let m = 1; m <= 12; m += 1) {
      const key = String(m).padStart(2, "0");
      monthlyTotals[key] = { income: 0, expense: 0, balance: 0 };
    }

    let totalIncome = 0;
    let totalExpense = 0;
    const categoryTotals = {};

    // 5. 取引データを月別・カテゴリ別に集計（振替は除外）
    for (const docSnap of txSnap.docs) {
      const tx = docSnap.data();
      const amt = Number(tx.amount ?? 0);
      const monthKey = (tx.yearMonth || "").slice(5, 7);

      if (tx.type === "income") {
        totalIncome += amt;
        if (monthlyTotals[monthKey]) {
          monthlyTotals[monthKey].income += amt;
        }
      } else if (tx.type === "expense") {
        totalExpense += amt;
        if (monthlyTotals[monthKey]) {
          monthlyTotals[monthKey].expense += amt;
        }
        const catKey = tx.categoryId || "uncategorized";
        if (!categoryTotals[catKey]) {
          categoryTotals[catKey] = {
            name: tx.categoryName || "未分類",
            amount: 0,
          };
        }
        categoryTotals[catKey].amount += amt;
      }
    }

    // 各月の差額を計算
    for (const key of Object.keys(monthlyTotals)) {
      monthlyTotals[key].balance =
        monthlyTotals[key].income - monthlyTotals[key].expense;
    }

    const balance = totalIncome - totalExpense;
    const savingsRate =
      totalIncome > 0 ? Math.round((balance / totalIncome) * 1000) / 10 : 0;
    const verdict =
      balance > 0 ? "surplus" : balance < 0 ? "deficit" : "even";

    const prompt = `
あなたは親切で現実的なファイナンシャルプランナーです。
以下の年間家計データをもとに、1年間の総括と来年に向けたAI診断レポートをJSONで返してください。

【対象年】${year}年
【年間収入合計】${totalIncome.toLocaleString()}円
【年間支出合計】${totalExpense.toLocaleString()}円
【年間収支差額】${balance.toLocaleString()}円（年間貯蓄率: ${savingsRate}%）
【月別推移】
${JSON.stringify(monthlyTotals, null, 2)}
【カテゴリ別年間支出】
${JSON.stringify(Object.values(categoryTotals), null, 2)}

【出力ルール】
1. summary: 1年間の全体評価・季節変動の傾向を2〜3文でまとめる。
2. factors: 支出が増減した月や主要カテゴリの要因を2〜4個挙げる。
3. actions: 来年の予算設計や資産形成に向けた具体的な改善アクションを3個挙げる。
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
        year,
        totalIncome,
        totalExpense,
        balance,
        savingsRate,
        verdict,
        monthlyTotals,
        categoryTotals,
        aiDiagnosis: {
          summary: diagnosis.summary || "",
          factors: Array.isArray(diagnosis.factors) ? diagnosis.factors : [],
          actions: Array.isArray(diagnosis.actions) ? diagnosis.actions : [],
          model: DEFAULT_MODEL,
          generatedAt: new Date().toISOString(),
        },
      };

      await reportRef.set({
        ...reportData,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { ...reportData, fromCache: false };
    } catch (err) {
      console.error("generateYearlyReport error:", err);
      throw new HttpsError(
        "internal",
        "年次AI診断レポートの生成に失敗しました。再試行してください。"
      );
    }
  }
);