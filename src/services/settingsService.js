// src/services/settingsService.js
// ユーザー設定（users/{uid}）およびカテゴリマスタ（users/{uid}/categories）の
// 取得・作成・更新を行うサービスです。

import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { db } from "./firebase";

/**
 * ユーザー基本設定（表示名・月間総予算・AI仕訳マイルール）を取得します。
 *
 * @param {string} uid - ログインユーザーのUID
 */
export async function fetchUserSettings(uid) {
  const userRef = doc(db, "users", uid);
  const snap = await getDoc(userRef);

  if (!snap.exists()) {
    return {
      displayName: "ユーザー",
      email: "",
      monthlyBudget: 0,
      aiCustomRules: [],
    };
  }
  return snap.data();
}

/**
 * 表示名・月間総予算を更新します。
 */
export async function updateBasicSettings(uid, { displayName, monthlyBudget }) {
  const userRef = doc(db, "users", uid);
  const budgetNumber = Math.max(0, Math.round(Number(monthlyBudget) || 0));

  await updateDoc(userRef, {
    displayName: (displayName || "").trim() || "ユーザー",
    monthlyBudget: budgetNumber,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Gemini AI 仕訳マイルール（文字列の配列）を上書き保存します。
 *
 * @param {string} uid - ログインユーザーのUID
 * @param {Array<string>} rules - マイルールの配列（例: ["コンビニは原則食費"]）
 */
export async function updateAiCustomRules(uid, rules) {
  const userRef = doc(db, "users", uid);
  // 空文字や前後空白だけの行を取り除いて保存します
  const cleanedRules = rules
    .map((r) => String(r).trim())
    .filter((r) => r.length > 0);

  await updateDoc(userRef, {
    aiCustomRules: cleanedRules,
    updatedAt: serverTimestamp(),
  });
}

/**
 * すべてのカテゴリを取得します（非表示のカテゴリも含めて設定画面で管理するため）。
 */
export async function fetchAllCategories(uid) {
  const catCol = collection(db, "users", uid, "categories");
  const q = query(catCol, orderBy("sortOrder", "asc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * 新しいカテゴリを追加します。
 */
export async function addCategory(uid, input) {
  const name = (input.name || "").trim();
  if (!name) {
    throw new Error("カテゴリ名を入力してください。");
  }

  const catCol = collection(db, "users", uid, "categories");
  const newDocRef = await addDoc(catCol, {
    name,
    type: input.type === "income" ? "income" : "expense",
    color: input.color || "#4e73df",
    budget: Math.max(0, Math.round(Number(input.budget) || 0)),
    sortOrder: Math.round(Number(input.sortOrder) || 100),
    isActive: true,
  });
  return newDocRef.id;
}

/**
 * 既存カテゴリの名称・色・予算・並び順を更新します。
 */
export async function updateCategory(uid, categoryId, input) {
  const name = (input.name || "").trim();
  if (!name) {
    throw new Error("カテゴリ名を入力してください。");
  }

  const catRef = doc(db, "users", uid, "categories", categoryId);
  await updateDoc(catRef, {
    name,
    color: input.color || "#4e73df",
    budget: Math.max(0, Math.round(Number(input.budget) || 0)),
    sortOrder: Math.round(Number(input.sortOrder) || 100),
  });
}

/**
 * カテゴリの有効／非表示（論理削除）を切り替えます。
 * 過去の取引履歴との整合性を保つため、ドキュメント自体は削除しません。
 */
export async function toggleCategoryActive(uid, categoryId, nextIsActive) {
  const catRef = doc(db, "users", uid, "categories", categoryId);
  await updateDoc(catRef, {
    isActive: Boolean(nextIsActive),
  });
}