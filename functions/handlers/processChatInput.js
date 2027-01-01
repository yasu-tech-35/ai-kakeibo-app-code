// functions/handlers/processChatInput.js
// ユーザーの自然言語チャットを受け取り、Gemini API で意図（intent）を判定する
// Cloud Functions v2（onCall）関数です。
// - register: 登録確認カード用の下書きデータ（draftTx）を返却
// - update:   修正対象の手がかりと変更内容（updateRequest）を返却
// - query:    Firestore から実データを集計し、正確な合計額を回答
// - other:    家計簿アシスタントとして通常のテキスト応答を返却

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { Type } from "@google/genai";
import { loadUserContext } from "../lib/contextLoader.js";
import {
  createGeminiClient,
  DEFAULT_MODEL,
  geminiApiKey,
  getTodayJst,
  REGION,
} from "../lib/geminiClient.js";

export const processChatInput = onCall(
  {
    region: REGION,
    secrets: [geminiApiKey],
    timeoutSeconds: 30,
    memory: "256MiB",
  },
  async (request) => {
    // 1. 認証チェック
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "ログインが必要です。");
    }

    // 2. 入力メッセージの検証
    const rawMessage = request.data?.message;
    if (typeof rawMessage !== "string" || rawMessage.trim().length === 0) {
      throw new HttpsError("invalid-argument", "メッセージを入力してください。");
    }
    const message = rawMessage.trim();

    const db = getFirestore();
    const chatCol = db.collection(`users/${uid}/chat_logs`);

    // 3. ユーザー設定（カテゴリ・口座・AIマイルール）と直近6件の会話履歴を並列取得
    const [userContext, recentLogSnap] = await Promise.all([
      loadUserContext(uid),
      chatCol.orderBy("createdAt", "desc").limit(6).get(),
    ]);

    const { categories, accounts, customRules } = userContext;

    // 取得した直近履歴は「新しい順」なので、reverse() で時系列（古い順）に戻します
    const recentHistory = recentLogSnap.docs
      .reverse()
      .map((docSnap) => {
        const d = docSnap.data();
        const speaker = d.role === "user" ? "ユーザー" : "AI";
        return `${speaker}: ${d.content || ""}`;
      })
      .join("\n");

    // 日本時間（Asia/Tokyo）の今日の日付を取得（「昨日」「今月」の解釈基準）
    const todayJst = getTodayJst();

    // 4. Gemini に渡すプロンプトを作成
    const prompt = `
あなたは親切な家計簿アプリのAIアシスタントです。
今日の日付（日本時間）は ${todayJst} です。
以下の情報と直近の会話履歴を参考に、今回のユーザー発言を解析してJSONを返してください。

【登録済みカテゴリ一覧】
${
  categories.length > 0
    ? categories.map((c) => `- ${c.name} (${c.type === "income" ? "収入" : "支出"})`).join("\n")
    : "- 食費 (支出)\n- 日用品 (支出)\n- 交際費 (支出)\n- その他支出 (支出)\n- 給与 (収入)"
}

【登録済み口座一覧】
${
  accounts.length > 0
    ? accounts.map((a) => `- ${a.name} (${a.group === "securities" ? "証券" : "現預金"})`).join("\n")
    : "- 財布（現金） (現預金)\n- メイン銀行 (現預金)"
}

【ユーザーのAI仕訳マイルール（最優先で適用）】
${customRules.length > 0 ? customRules.map((r) => `- ${r}`).join("\n") : "- なし"}

【直近の会話履歴】
${recentHistory || "なし"}

【今回のユーザー発言】
${message}

【判定ルール】
1. 収入・支出・口座間振替を記録したい発言なら intent="register" にし、draftTx を埋めてください。
   - date は YYYY-MM-DD 形式（発言に日付がなければ ${todayJst}）。
   - accountName は上記口座一覧から最も近いものを選択（不明なら null）。
   - categoryName は上記カテゴリ一覧から最も近いものを選択（振替時は null）。
   - reply には「登録内容を確認してください」といった短い案内文を入れてください。
2. 過去の記録の金額・カテゴリ・メモを修正したい発言なら intent="update" にし、updateRequest を埋めてください。
   - reply には「取引履歴画面から対象を選んで修正できます」等の案内を入れてください。
3. 「今月の食費は？」「先月の支出合計は？」など集計を知りたい発言なら intent="query" にし、queryParams を埋めてください。
   - yearMonth は YYYY-MM 形式（発言に月がなければ ${todayJst.slice(0, 7)}）。
   - 特定カテゴリの照会なら categoryName に登録済みカテゴリ名を入れ、全体照会なら null にしてください。
4. 上記以外（節約相談・挨拶など）は intent="other" にし、reply に分かりやすい日本語回答を書いてください。
`;

    try {
      const ai = createGeminiClient();

      // 5. Gemini API を呼び出して構造化JSONを取得
      const response = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              intent: {
                type: Type.STRING,
                enum: ["register", "update", "query", "other"],
              },
              reply: { type: Type.STRING },
              draftTx: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  type: { type: Type.STRING, enum: ["expense", "income", "transfer"] },
                  amount: { type: Type.NUMBER },
                  date: { type: Type.STRING },
                  categoryName: { type: Type.STRING, nullable: true },
                  accountName: { type: Type.STRING, nullable: true },
                  toAccountName: { type: Type.STRING, nullable: true },
                  storeName: { type: Type.STRING },
                  memo: { type: Type.STRING },
                },
              },
              updateRequest: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  targetHint: { type: Type.STRING },
                  newAmount: { type: Type.NUMBER, nullable: true },
                  newCategoryName: { type: Type.STRING, nullable: true },
                  newMemo: { type: Type.STRING, nullable: true },
                },
              },
              queryParams: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  yearMonth: { type: Type.STRING },
                  categoryName: { type: Type.STRING, nullable: true },
                },
              },
            },
            required: ["intent", "reply"],
          },
        },
      });

      const parsed = JSON.parse(response.text);
      let finalReply = parsed.reply || "承知しました。";
      let querySummary = null;

      // 6. intent === "query" の場合は、AIの計算ではなく Firestore の実データを集計する
      if (parsed.intent === "query" && parsed.queryParams?.yearMonth) {
        const ym = parsed.queryParams.yearMonth;
        const targetCategoryName = parsed.queryParams.categoryName || null;

        let txQuery = db
          .collection(`users/${uid}/transactions`)
          .where("yearMonth", "==", ym)
          .where("type", "==", "expense");

        // 特定カテゴリが指定されている場合はクライアント側（またはメモリ上）で絞り込むと
        // 追加の複合インデックスを作らずに集計できてシンプルです
        const txSnap = await txQuery.get();
        const matchedDocs = targetCategoryName
          ? txSnap.docs.filter((d) => d.data().categoryName === targetCategoryName)
          : txSnap.docs;

        const total = matchedDocs.reduce(
          (sum, d) => sum + Number(d.data().amount ?? 0),
          0
        );
        const label = targetCategoryName || "支出全体";

        querySummary = {
          yearMonth: ym,
          categoryName: label,
          total,
          count: matchedDocs.length,
        };
        finalReply = `${ym} の「${label}」は合計 ${total.toLocaleString()}円（${matchedDocs.length}件）です。`;
      }

      // 7. register の場合、draftTx 内の名前から Firestore の ID を解決して付与しておく
      let enrichedDraft = null;
      if (parsed.intent === "register" && parsed.draftTx) {
        const catMatch = categories.find(
          (c) =>
            c.name === parsed.draftTx.categoryName &&
            (parsed.draftTx.type === "transfer" || c.type === parsed.draftTx.type)
        );
        const accMatch = accounts.find((a) => a.name === parsed.draftTx.accountName);
        const toAccMatch = accounts.find((a) => a.name === parsed.draftTx.toAccountName);

        enrichedDraft = {
          type: parsed.draftTx.type || "expense",
          amount: Math.max(0, Math.round(Number(parsed.draftTx.amount) || 0)),
          date: parsed.draftTx.date || todayJst,
          categoryId: catMatch?.id || null,
          categoryName: catMatch?.name || parsed.draftTx.categoryName || "",
          accountId: accMatch?.id || accounts[0]?.id || "",
          accountName: accMatch?.name || accounts[0]?.name || "",
          toAccountId: toAccMatch?.id || null,
          toAccountName: toAccMatch?.name || "",
          storeName: parsed.draftTx.storeName || "",
          memo: parsed.draftTx.memo || "",
        };
      }

      // 8. ユーザー発言とAI応答をバッチ書き込みで chat_logs に保存
      const batch = db.batch();
      const userDocRef = chatCol.doc();
      const assistantDocRef = chatCol.doc();

      batch.set(userDocRef, {
        role: "user",
        content: message,
        intent: parsed.intent,
        draftTx: null,
        status: "none",
        createdAt: FieldValue.serverTimestamp(),
      });

      batch.set(assistantDocRef, {
        role: "assistant",
        content: finalReply,
        intent: parsed.intent,
        draftTx: enrichedDraft,
        updateRequest: parsed.intent === "update" ? parsed.updateRequest || null : null,
        status: parsed.intent === "register" && enrichedDraft ? "pending" : "none",
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();

      return {
        messageId: assistantDocRef.id,
        intent: parsed.intent,
        reply: finalReply,
        draftTx: enrichedDraft,
        updateRequest: parsed.updateRequest || null,
        querySummary,
      };
    } catch (err) {
      console.error("processChatInput error:", err);
      throw new HttpsError(
        "internal",
        "チャットの解析に失敗しました。時間をおいて再度お試しください。"
      );
    }
  }
);