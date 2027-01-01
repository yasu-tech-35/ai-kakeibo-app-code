// functions/lib/contextLoader.js
// Firestore から「ユーザーのカテゴリ・口座・AI仕訳マイルール」を
// まとめて並列取得する共通ヘルパーです。

import { getFirestore } from "firebase-admin/firestore";

/**
 * 指定したユーザーの AI 仕訳に必要なコンテキスト情報を取得します。
 *
 * @param {string} uid - ログインユーザーの UID
 * @returns {Promise<{
 *   customRules: string[],
 *   categories: Array<{ id: string, name: string, type: string, budget: number }>,
 *   accounts: Array<{ id: string, name: string, group: string }>
 * }>}
 */
export async function loadUserContext(uid) {
  const db = getFirestore();

  // Promise.all で3つの読み取りを同時に実行して待ち時間を短縮します。
  const [userSnap, catSnap, accSnap] = await Promise.all([
    db.doc(`users/${uid}`).get(),
    db
      .collection(`users/${uid}/categories`)
      .where("isActive", "==", true) // 有効（非表示でない）なカテゴリのみ取得
      .get(),
    db.collection(`users/${uid}/accounts`).get(),
  ]);

  // ユーザー設定から AI仕訳マイルール配列を取り出します（未設定なら空配列）
  const userData = userSnap.exists ? userSnap.data() : {};
  const customRules = Array.isArray(userData?.aiCustomRules)
    ? userData.aiCustomRules.filter((r) => typeof r === "string" && r.trim().length > 0)
    : [];

  // カテゴリ一覧を整形
  const categories = catSnap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      name: data.name || "",
      type: data.type || "expense",
      budget: Number(data.budget ?? 0),
    };
  });

  // 口座一覧を整形
  const accounts = accSnap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      name: data.name || "",
      group: data.group || "cash",
    };
  });

  return {
    customRules,
    categories,
    accounts,
  };
}