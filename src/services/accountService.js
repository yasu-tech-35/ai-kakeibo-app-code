// src/services/accountService.js
// 口座（users/{uid}/accounts）、有価証券明細（users/{uid}/holdings）、
// 資産スナップショット（users/{uid}/asset_snapshots）の CRUD サービスです。

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "./firebase";

/**
 * すべての口座（現預金・有価証券）を取得します。
 */
export async function fetchAccounts(uid) {
  const accCol = collection(db, "users", uid, "accounts");
  const snap = await getDocs(accCol);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * 新しい口座を追加します（現預金口座 または 証券口座）。
 */
export async function addAccount(uid, input) {
  const name = (input.name || "").trim();
  if (!name) {
    throw new Error("口座名を入力してください。");
  }

  const group = input.group === "securities" ? "securities" : "cash";
  const type =
    group === "securities" ? "brokerage" : input.type || "bank";

  const accCol = collection(db, "users", uid, "accounts");
  const docRef = await addDoc(accCol, {
    name,
    group,
    type,
    balance: Math.round(Number(input.balance) || 0),
    currency: "JPY",
    updatedAt: serverTimestamp(),
  });
  return docRef.id;
}

/**
 * 口座名や残高（現預金口座の初期残高調整など）を更新します。
 */
export async function updateAccount(uid, accountId, input) {
  const name = (input.name || "").trim();
  if (!name) {
    throw new Error("口座名を入力してください。");
  }

  const accRef = doc(db, "users", uid, "accounts", accountId);
  await updateDoc(accRef, {
    name,
    balance: Math.round(Number(input.balance) || 0),
    updatedAt: serverTimestamp(),
  });
}

/**
 * すべての有価証券保有銘柄（holdings）を取得します。
 */
export async function fetchHoldings(uid) {
  const holdCol = collection(db, "users", uid, "holdings");
  const snap = await getDocs(holdCol);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * 指定した証券口座に紐付く保有銘柄の評価額を合計し、
 * 親口座（accounts/{accountId}）の balance を自動同期する内部ヘルパーです。
 */
async function syncBrokerageAccountBalance(uid, accountId) {
  if (!accountId) return;

  const holdCol = collection(db, "users", uid, "holdings");
  const q = query(holdCol, where("accountId", "==", accountId));
  const snap = await getDocs(q);

  const totalValue = snap.docs.reduce(
    (sum, d) => sum + Number(d.data().currentValue ?? 0),
    0
  );

  const accRef = doc(db, "users", uid, "accounts", accountId);
  await updateDoc(accRef, {
    balance: Math.round(totalValue),
    updatedAt: serverTimestamp(),
  });
}

/**
 * 有価証券の保有銘柄を新規追加し、親の証券口座残高を同期します。
 */
export async function addHolding(uid, input) {
  const name = (input.name || "").trim();
  if (!input.accountId) {
    throw new Error("紐付け先の証券口座を選択してください。");
  }
  if (!name) {
    throw new Error("銘柄名を入力してください。");
  }

  const holdCol = collection(db, "users", uid, "holdings");
  const docRef = await addDoc(holdCol, {
    accountId: input.accountId,
    symbol: (input.symbol || "").trim(),
    name,
    quantity: Number(input.quantity) || 0,
    avgCost: Number(input.avgCost) || 0,
    currentValue: Math.round(Number(input.currentValue) || 0),
    updatedAt: serverTimestamp(),
  });

  // 親の証券口座残高を再計算して同期
  await syncBrokerageAccountBalance(uid, input.accountId);
  return docRef.id;
}

/**
 * 有価証券の保有銘柄を更新し、親の証券口座残高を同期します。
 */
export async function updateHolding(uid, holdingId, accountId, input) {
  const name = (input.name || "").trim();
  if (!name) {
    throw new Error("銘柄名を入力してください。");
  }

  const holdRef = doc(db, "users", uid, "holdings", holdingId);
  await updateDoc(holdRef, {
    symbol: (input.symbol || "").trim(),
    name,
    quantity: Number(input.quantity) || 0,
    avgCost: Number(input.avgCost) || 0,
    currentValue: Math.round(Number(input.currentValue) || 0),
    updatedAt: serverTimestamp(),
  });

  // 親の証券口座残高を再計算して同期
  await syncBrokerageAccountBalance(uid, accountId);
}

/**
 * 有価証券の保有銘柄を削除し、親の証券口座残高を同期します。
 */
export async function deleteHolding(uid, holdingId, accountId) {
  const holdRef = doc(db, "users", uid, "holdings", holdingId);
  await deleteDoc(holdRef);

  // 親の証券口座残高を再計算して同期
  await syncBrokerageAccountBalance(uid, accountId);
}

/**
 * 月末資産スナップショット履歴を時系列（古い順）で取得します。
 */
export async function fetchAssetSnapshots(uid) {
  const snapCol = collection(db, "users", uid, "asset_snapshots");
  const q = query(snapCol, orderBy("yearMonth", "asc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}