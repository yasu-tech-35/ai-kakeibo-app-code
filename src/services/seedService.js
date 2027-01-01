// src/services/seedService.js
// 初回ログイン時に、ユーザー設定・標準カテゴリ・初期口座を
// Firestore へ自動作成するサービスです。

import { doc, getDoc, writeBatch, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";

// 標準の収支カテゴリ一覧
// id を固定にしておくと、万が一処理が再実行されても同じ場所に上書きされるため安全です。
const DEFAULT_CATEGORIES = [
  // --- 支出カテゴリ（expense） ---
  { id: "cat_food", name: "食費", type: "expense", color: "#e74a3b", budget: 0, sortOrder: 10 },
  { id: "cat_daily", name: "日用品", type: "expense", color: "#f6c23e", budget: 0, sortOrder: 20 },
  { id: "cat_social", name: "交際費", type: "expense", color: "#fd7e14", budget: 0, sortOrder: 30 },
  { id: "cat_transport", name: "交通費", type: "expense", color: "#36b9cc", budget: 0, sortOrder: 40 },
  { id: "cat_utility", name: "水道光熱費", type: "expense", color: "#4e73df", budget: 0, sortOrder: 50 },
  { id: "cat_comm", name: "通信費", type: "expense", color: "#6f42c1", budget: 0, sortOrder: 60 },
  { id: "cat_medical", name: "医療・健康", type: "expense", color: "#20c997", budget: 0, sortOrder: 70 },
  { id: "cat_hobby", name: "趣味・教養", type: "expense", color: "#e83e8c", budget: 0, sortOrder: 80 },
  { id: "cat_other_exp", name: "その他支出", type: "expense", color: "#858796", budget: 0, sortOrder: 90 },

  // --- 収入カテゴリ（income） ---
  { id: "cat_salary", name: "給与", type: "income", color: "#1cc88a", budget: 0, sortOrder: 10 },
  { id: "cat_bonus", name: "賞与", type: "income", color: "#17a673", budget: 0, sortOrder: 20 },
  { id: "cat_other_inc", name: "その他収入", type: "income", color: "#5a5c69", budget: 0, sortOrder: 90 },
];

// 標準の口座一覧（現預金）
const DEFAULT_ACCOUNTS = [
  { id: "acc_wallet", name: "財布（現金）", group: "cash", type: "wallet", balance: 0, currency: "JPY" },
  { id: "acc_bank_main", name: "メイン銀行", group: "cash", type: "bank", balance: 0, currency: "JPY" },
];

/**
 * ユーザーの初期データを Firestore に作成する関数
 * すでに users/{uid} ドキュメントが存在する場合は何もせずに終了します。
 *
 * @param {import("firebase/auth").User} user - Firebase Auth のログインユーザーオブジェクト
 */
export async function initializeUserData(user) {
  // 未ログイン状態なら何もしない
  if (!user || !user.uid) return;

  const userRef = doc(db, "users", user.uid);

  // すでに初期設定が済んでいるか確認する
  const userSnap = await getDoc(userRef);
  if (userSnap.exists()) {
    return; // 既存ユーザーなのでスキップ
  }

  // バッチ書き込みを開始（最大500件まで1回のコミットで実行可能）
  const batch = writeBatch(db);

  // 1. ユーザー設定ドキュメント（users/{uid}）を登録予約
  batch.set(userRef, {
    displayName: user.displayName || "ユーザー",
    email: user.email || "",
    monthlyBudget: 0,       // 月間総予算（第5回の設定画面で変更可能）
    aiCustomRules: [],      // Gemini仕訳マイルール（例: ["コンビニは原則食費"]）
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. 標準カテゴリを users/{uid}/categories/{categoryId} に登録予約
  for (const cat of DEFAULT_CATEGORIES) {
    const catRef = doc(db, "users", user.uid, "categories", cat.id);
    batch.set(catRef, {
      name: cat.name,
      type: cat.type,
      color: cat.color,
      budget: cat.budget,
      sortOrder: cat.sortOrder,
      isActive: true, // 論理削除用フラグ（有効: true）
    });
  }

  // 3. 標準口座を users/{uid}/accounts/{accountId} に登録予約
  for (const acc of DEFAULT_ACCOUNTS) {
    const accRef = doc(db, "users", user.uid, "accounts", acc.id);
    batch.set(accRef, {
      name: acc.name,
      group: acc.group,
      type: acc.type,
      balance: acc.balance,
      currency: acc.currency,
      updatedAt: serverTimestamp(),
    });
  }

  // まとめて1回で Firestore へ書き込む
  await batch.commit();
}