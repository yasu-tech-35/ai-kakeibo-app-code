// src/services/transactionService.js
// 取引履歴（users/{uid}/transactions）の取得・追加・更新・削除を行うサービスです。
// 追加・更新・削除時は Firestore の runTransaction を使い、
// 口座（users/{uid}/accounts）の残高と常に整合性を保ちます。

import {
  collection,
  doc,
  getDocs,
  query,
  where,
  orderBy,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import { parseDateString, toYearMonth } from "../utils/dateUtil";

/**
 * 指定した1件の取引が、どの口座の残高をいくら増減させるかを計算して Map に加算するヘルパー関数。
 *
 * @param {Object} tx - 取引データ（type, amount, accountId, toAccountId）
 * @param {number} sign - 反映するときは +1、取り消す（巻き戻す）ときは -1
 * @param {Map<string, number>} deltaMap - 口座IDごとの増減額を貯める Map
 */
function applyBalanceEffect(tx, sign, deltaMap) {
  const amt = Number(tx.amount) * sign;
  if (!tx.accountId || !Number.isFinite(amt)) return;

  if (tx.type === "expense") {
    // 支出: 支払元口座の残高を減らす
    deltaMap.set(tx.accountId, (deltaMap.get(tx.accountId) ?? 0) - amt);
  } else if (tx.type === "income") {
    // 収入: 入金先口座の残高を増やす
    deltaMap.set(tx.accountId, (deltaMap.get(tx.accountId) ?? 0) + amt);
  } else if (tx.type === "transfer" && tx.toAccountId) {
    // 振替: 振替元を減らし、振替先を増やす
    deltaMap.set(tx.accountId, (deltaMap.get(tx.accountId) ?? 0) - amt);
    deltaMap.set(tx.toAccountId, (deltaMap.get(tx.toAccountId) ?? 0) + amt);
  }
}

/**
 * 取引保存用にデータを正規化（整形）するヘルパー関数。
 */
function normalizeTransactionPayload(input) {
  const dateStr = input.dateString;
  const amount = Math.round(Number(input.amount));

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("金額は1以上の数値で入力してください。");
  }
  if (!input.accountId) {
    throw new Error("口座を選択してください。");
  }
  if (input.type === "transfer") {
    if (!input.toAccountId) {
      throw new Error("振替先口座を選択してください。");
    }
    if (input.accountId === input.toAccountId) {
      throw new Error("振替元と振替先には異なる口座を選択してください。");
    }
  } else if (!input.categoryId) {
    throw new Error("カテゴリを選択してください。");
  }

  return {
    type: input.type, // "expense" | "income" | "transfer"
    amount,
    date: Timestamp.fromDate(parseDateString(dateStr)),
    yearMonth: toYearMonth(dateStr),
    categoryId: input.type === "transfer" ? null : input.categoryId,
    categoryName: input.type === "transfer" ? null : input.categoryName || "",
    accountId: input.accountId,
    toAccountId: input.type === "transfer" ? input.toAccountId : null,
    storeName: (input.storeName || "").trim(),
    memo: (input.memo || "").trim(),
    source: input.source || "manual", // "manual" | "ocr" | "chat"
    groupId: input.groupId || null,
    receiptUrl: input.receiptUrl || null,
  };
}

/**
 * 指定した年月（YYYY-MM）の取引履歴を新しい順で取得します。
 */
export async function fetchTransactionsByMonth(uid, yearMonth) {
  const txCol = collection(db, "users", uid, "transactions");
  const q = query(
    txCol,
    where("yearMonth", "==", yearMonth),
    orderBy("date", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * 取引を新規登録し、関連する口座の残高をトランザクションで同時に更新します。
 */
export async function addTransaction(uid, input) {
  const payload = normalizeTransactionPayload(input);
  const newTxRef = doc(collection(db, "users", uid, "transactions"));

  // 残高変動量を計算
  const deltaMap = new Map();
  applyBalanceEffect(payload, +1, deltaMap);

  await runTransaction(db, async (transaction) => {
    // 【重要】Firestoreのルール上、すべての get() を書き込み（set/update）より先に実行します
    const accountSnapshots = new Map();
    for (const accountId of deltaMap.keys()) {
      const accRef = doc(db, "users", uid, "accounts", accountId);
      const accSnap = await transaction.get(accRef);
      if (!accSnap.exists()) {
        throw new Error("指定された口座が見つかりません。");
      }
      accountSnapshots.set(accountId, { ref: accRef, data: accSnap.data() });
    }

    // 1. 取引ドキュメントを新規作成
    transaction.set(newTxRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 2. 変動があったすべての口座残高を更新
    for (const [accountId, delta] of deltaMap.entries()) {
      if (delta === 0) continue;
      const { ref, data } = accountSnapshots.get(accountId);
      const nextBalance = Number(data.balance ?? 0) + delta;
      transaction.update(ref, {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });
    }
  });

  return newTxRef.id;
}

/**
 * 既存の取引を修正し、旧取引の残高影響を巻き戻したうえで新取引を反映します。
 */
export async function updateTransaction(uid, txId, input) {
  const payload = normalizeTransactionPayload(input);
  const txRef = doc(db, "users", uid, "transactions", txId);

  await runTransaction(db, async (transaction) => {
    // 1. まず修正前の取引データを取得
    const oldSnap = await transaction.get(txRef);
    if (!oldSnap.exists()) {
      throw new Error("編集対象の取引が見つかりません。");
    }
    const oldTx = oldSnap.data();

    // 2. 旧取引の影響を打ち消し(-1)、新取引の影響を適用(+1)する差分を計算
    const deltaMap = new Map();
    applyBalanceEffect(oldTx, -1, deltaMap);
    applyBalanceEffect(payload, +1, deltaMap);

    // 3. 関連する口座をすべて先に読み込む
    const accountSnapshots = new Map();
    for (const accountId of deltaMap.keys()) {
      const accRef = doc(db, "users", uid, "accounts", accountId);
      const accSnap = await transaction.get(accRef);
      if (!accSnap.exists()) {
        throw new Error("関連する口座が見つかりません。");
      }
      accountSnapshots.set(accountId, { ref: accRef, data: accSnap.data() });
    }

    // 4. 取引ドキュメントを更新（createdAt や source は既存値を維持）
    transaction.update(txRef, {
      ...payload,
      source: oldTx.source || payload.source,
      updatedAt: serverTimestamp(),
    });

    // 5. 口座残高を更新（差分が 0 の口座は書き込みをスキップしてコスト節約）
    for (const [accountId, delta] of deltaMap.entries()) {
      if (delta === 0) continue;
      const { ref, data } = accountSnapshots.get(accountId);
      const nextBalance = Number(data.balance ?? 0) + delta;
      transaction.update(ref, {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });
    }
  });
}

/**
 * 取引を削除し、その取引による口座残高の増減を元に戻します。
 */
export async function deleteTransaction(uid, txId) {
  const txRef = doc(db, "users", uid, "transactions", txId);

  await runTransaction(db, async (transaction) => {
    // 1. 削除対象の取引データを取得
    const oldSnap = await transaction.get(txRef);
    if (!oldSnap.exists()) {
      throw new Error("削除対象の取引が見つかりません。");
    }
    const oldTx = oldSnap.data();

    // 2. 削除するため、影響を逆向き（-1）に計算
    const deltaMap = new Map();
    applyBalanceEffect(oldTx, -1, deltaMap);

    // 3. 関連口座を先に読み込む
    const accountSnapshots = new Map();
    for (const accountId of deltaMap.keys()) {
      const accRef = doc(db, "users", uid, "accounts", accountId);
      const accSnap = await transaction.get(accRef);
      if (accSnap.exists()) {
        accountSnapshots.set(accountId, { ref: accRef, data: accSnap.data() });
      }
    }

    // 4. 取引ドキュメントを削除
    transaction.delete(txRef);

    // 5. 存在する口座の残高を巻き戻す
    for (const [accountId, delta] of deltaMap.entries()) {
      if (delta === 0 || !accountSnapshots.has(accountId)) continue;
      const { ref, data } = accountSnapshots.get(accountId);
      const nextBalance = Number(data.balance ?? 0) + delta;
      transaction.update(ref, {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });
    }
  });
}