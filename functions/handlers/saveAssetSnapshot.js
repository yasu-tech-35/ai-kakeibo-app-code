// functions/handlers/saveAssetSnapshot.js
// ユーザーの全口座（現預金・有価証券）の最新残高を集計し、
// users/{uid}/asset_snapshots/{YYYY-MM} に保存する Cloud Functions v2 関数です。
// - saveAssetSnapshot:      画面のボタンから手動で呼び出す onCall 関数
// - scheduledAssetSnapshot: 毎月末日 23:55（日本時間）に自動実行する onSchedule 関数

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getTodayJst, REGION } from "../lib/geminiClient.js";

/**
 * 1ユーザー分の資産スナップショットを計算して Firestore に保存する共通ヘルパー
 *
 * @param {string} uid - 対象ユーザーの UID
 * @param {string} yearMonth - 記録対象の年月（"YYYY-MM" 形式）
 */
async function recordSnapshotForUser(uid, yearMonth) {
  const db = getFirestore();
  const accSnap = await db.collection(`users/${uid}/accounts`).get();

  let totalCash = 0;
  let totalSecurities = 0;
  const accountBalances = {};

  for (const docSnap of accSnap.docs) {
    const data = docSnap.data();
    const balance = Number(data.balance ?? 0);
    accountBalances[docSnap.id] = balance;

    // 口座グループ（cash / securities）ごとに合計を集計
    if (data.group === "securities") {
      totalSecurities += balance;
    } else {
      totalCash += balance;
    }
  }

  const totalAssets = totalCash + totalSecurities;

  const snapshotRef = db.doc(`users/${uid}/asset_snapshots/${yearMonth}`);
  await snapshotRef.set(
    {
      yearMonth,
      totalCash,
      totalSecurities,
      totalAssets,
      accountBalances,
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return {
    yearMonth,
    totalCash,
    totalSecurities,
    totalAssets,
    accountBalances,
  };
}

/**
 * 手動実行用：画面の「今月のスナップショットを更新」ボタンから呼び出します。
 */
export const saveAssetSnapshot = onCall(
  {
    region: REGION,
    timeoutSeconds: 30,
    memory: "256MiB",
  },
  async (request) => {
    // 認証チェック
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "ログインが必要です。");
    }

    // 省略時は日本時間の当月（YYYY-MM）を使用
    const defaultYearMonth = getTodayJst().slice(0, 7);
    const yearMonth = request.data?.yearMonth || defaultYearMonth;

    // 年月の形式チェック（例: "2026-12"）
    if (typeof yearMonth !== "string" || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      throw new HttpsError(
        "invalid-argument",
        "yearMonth は YYYY-MM 形式で指定してください。"
      );
    }

    try {
      const result = await recordSnapshotForUser(uid, yearMonth);
      return result;
    } catch (err) {
      console.error("saveAssetSnapshot error:", err);
      throw new HttpsError("internal", "資産スナップショットの保存に失敗しました。");
    }
  }
);

/**
 * 自動実行用：毎日 23:55（JST）に起動し、翌日が「1日」のとき（＝月末日）のみ
 * 全ユーザーの資産スナップショットを一括保存します。
 */
export const scheduledAssetSnapshot = onSchedule(
  {
    region: REGION,
    schedule: "55 23 * * *",
    timeZone: "Asia/Tokyo",
    timeoutSeconds: 300,
    memory: "256MiB",
  },
  async () => {
    // 日本時間の「今日」と「明日」の年月・日付を確認
    const nowJst = new Date(
      new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" })
    );
    const tomorrow = new Date(nowJst);
    tomorrow.setDate(nowJst.getDate() + 1);

    // 翌日が 1 日でなければ月末日ではないため、何もせず終了
    if (tomorrow.getDate() !== 1) {
      return;
    }

    const yearMonth = getTodayJst().slice(0, 7);
    const db = getFirestore();
    const usersSnap = await db.collection("users").get();

    // 登録されている全ユーザー分を順番に保存（1人失敗しても他は続行）
    for (const userDoc of usersSnap.docs) {
      try {
        await recordSnapshotForUser(userDoc.id, yearMonth);
      } catch (err) {
        console.error(`Snapshot failed for user ${userDoc.id}:`, err);
      }
    }
  }
);