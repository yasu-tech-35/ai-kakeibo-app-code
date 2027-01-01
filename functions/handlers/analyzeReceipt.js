// functions/handlers/analyzeReceipt.js
// レシート画像（Base64）を受け取り、Gemini API で解析して
// カテゴリ単位に集約した JSON データを返却する Cloud Functions v2（onCall）関数です。
// ※ここでは誤認識修正の余地を残すため Firestore への自動保存は行わず、下書きデータのみ返します。

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { Type } from "@google/genai";
import { loadUserContext } from "../lib/contextLoader.js";
import {
  createGeminiClient,
  DEFAULT_MODEL,
  geminiApiKey,
  getTodayJst,
  REGION,
} from "../lib/geminiClient.js";

// Base64文字列の許容サイズ上限（約7MB相当：画像としては十分な余裕があります）
const MAX_BASE64_LENGTH = 7 * 1024 * 1024;

export const analyzeReceipt = onCall(
  {
    region: REGION,
    secrets: [geminiApiKey],
    timeoutSeconds: 60, // 画像解析は時間がかかる場合があるため60秒に設定
    memory: "512MiB",   // 画像データを扱うためメモリを少し広めに確保
  },
  async (request) => {
    // 1. 認証チェック（ログインしていないユーザーからの呼び出しを拒否）
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "ログインが必要です。");
    }

    // 2. 入力データのバリデーション
    const { imageBase64, mimeType = "image/jpeg" } = request.data ?? {};
    if (!imageBase64 || typeof imageBase64 !== "string") {
      throw new HttpsError("invalid-argument", "レシート画像データが必要です。");
    }
    if (imageBase64.length > MAX_BASE64_LENGTH) {
      throw new HttpsError(
        "invalid-argument",
        "画像サイズが大きすぎます。リサイズしてから再送信してください。"
      );
    }

    // 3. Firestoreからユーザーの登録カテゴリ・AIマイルールを取得
    const { categories, customRules } = await loadUserContext(uid);

    // 支出カテゴリ名のみを抽出（enum制約に使う）
    const expenseCategories = categories
      .filter((c) => c.type === "expense" && c.name)
      .map((c) => c.name);

    // 万が一カテゴリが0件のとき用のフォールバック配列
    const allowedCategoryNames =
      expenseCategories.length > 0
        ? expenseCategories
        : ["食費", "日用品", "交際費", "その他支出"];

    const todayJst = getTodayJst();

    // 4. Gemini に渡す指示文（プロンプト）を組み立てる
    const prompt = `
添付のレシート画像を解析し、支出情報を「カテゴリ単位」で集約したJSONを返してください。
今日の日付（日本時間）は ${todayJst} です。

【解析ルール】
1. 1枚のレシートに複数カテゴリ（例：食費と日用品）が含まれる場合は、カテゴリごとに金額を合算して items 配列に分けてください。
2. taxIncludedTotal（税込合計金額）と items の amount 合計が一致するように、消費税・値引き・ポイント利用等は該当カテゴリへ適切に配分または按分してください。
3. memo にはそのカテゴリに該当する主な品目（例：「野菜・パン等」「洗剤」）を簡潔に書いてください。
4. date は YYYY-MM-DD 形式にしてください。年が印字されていない場合は ${todayJst} を参考にしてください。
5. 画像がぼやけている・レシート以外であるなど読み取りが困難な場合は、推測せず confidence を "low" にしてください。
6. 以下のユーザー独自マイルールを最優先で適用してください:
${customRules.length > 0 ? customRules.map((r) => `- ${r}`).join("\n") : "- なし"}
`;

    try {
      const ai = createGeminiClient();

      // 5. Gemini API を呼び出し（マルチモーダル入力：テキスト＋画像）
      const response = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: imageBase64,
                },
              },
            ],
          },
        ],
        config: {
          // 返却形式を JSON に固定し、スキーマで構造と型を強制します
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              storeName: { type: Type.STRING },
              date: { type: Type.STRING },
              taxIncludedTotal: { type: Type.NUMBER },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    categoryName: {
                      type: Type.STRING,
                      enum: allowedCategoryNames,
                    },
                    amount: { type: Type.NUMBER },
                    memo: { type: Type.STRING },
                  },
                  required: ["categoryName", "amount", "memo"],
                },
              },
              confidence: {
                type: Type.STRING,
                enum: ["high", "medium", "low"],
              },
            },
            required: ["storeName", "date", "taxIncludedTotal", "items", "confidence"],
          },
        },
      });

      // 6. 返却された JSON 文字列をオブジェクトに変換
      const parsed = JSON.parse(response.text);

      // 7. categoryName から Firestore の categoryId を逆引きして付与
      const catIdMap = new Map(
        categories
          .filter((c) => c.type === "expense")
          .map((c) => [c.name, c.id])
      );

      const itemsWithId = (parsed.items || []).map((item) => ({
        categoryId: catIdMap.get(item.categoryName) ?? null,
        categoryName: item.categoryName,
        amount: Math.max(0, Math.round(Number(item.amount) || 0)),
        memo: item.memo || "",
      }));

      // フロントエンドの確認フォームへそのまま渡せる形で返却
      return {
        storeName: parsed.storeName || "",
        date: parsed.date || todayJst,
        taxIncludedTotal: Math.max(0, Math.round(Number(parsed.taxIncludedTotal) || 0)),
        items: itemsWithId,
        confidence: parsed.confidence || "medium",
      };
    } catch (err) {
      console.error("analyzeReceipt error:", err);
      throw new HttpsError(
        "internal",
        "レシートの解析に失敗しました。画像を変更するか手動で入力してください。"
      );
    }
  }
);