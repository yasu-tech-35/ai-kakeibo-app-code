// src/pages/TransactionsPage.jsx
// 取引履歴の一覧表示、年月別取得、絞り込み検索、手動登録／編集／削除、CSV出力を行う画面です。

import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../contexts/AuthContext";
import {
  addTransaction,
  deleteTransaction,
  fetchTransactionsByMonth,
  updateTransaction,
} from "../services/transactionService";
import { formatDateToInput, getCurrentYearMonth } from "../utils/dateUtil";
import { exportTransactionsToCsv } from "../utils/csvUtil";
import TransactionModal from "../components/TransactionModal";

export default function TransactionsPage() {
  const { user } = useAuth();

  // 表示条件（初期値は今月）
  const [yearMonth, setYearMonth] = useState(getCurrentYearMonth());
  const [filterType, setFilterType] = useState("all");
  const [filterCategoryId, setFilterCategoryId] = useState("all");
  const [filterAccountId, setFilterAccountId] = useState("all");
  const [keyword, setKeyword] = useState("");

  // Firestoreから取得したデータ
  const [transactions, setTransactions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [accounts, setAccounts] = useState([]);

  // 画面状態・通知・モーダル
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState({ text: "", variant: "" });
  const [showModal, setShowModal] = useState(false);
  const [editingTx, setEditingTx] = useState(null);

  // カテゴリ・口座マスタを取得
  const loadMasters = useCallback(async () => {
    if (!user?.uid) return;
    const [catSnap, accSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, "users", user.uid, "categories"),
          where("isActive", "==", true),
          orderBy("sortOrder", "asc")
        )
      ),
      getDocs(collection(db, "users", user.uid, "accounts")),
    ]);

    setCategories(catSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
    setAccounts(accSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
  }, [user?.uid]);

  // 指定年月の取引履歴を取得
  const loadTransactions = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const list = await fetchTransactionsByMonth(user.uid, yearMonth);
      setTransactions(list);
    } catch (err) {
      console.error("取引の取得に失敗しました:", err);
      setMessage({
        text: "取引履歴の読み込みに失敗しました。複合インデックス未作成の場合はコンソールのURLから作成してください。",
        variant: "danger",
      });
    } finally {
      setLoading(false);
    }
  }, [user?.uid, yearMonth]);

  // 初回表示時にマスタを取得
  useEffect(() => {
    loadMasters();
  }, [loadMasters]);

  // 年月が変わるたびに取引履歴を取得
  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  // 口座ID → 口座名 の辞書を作成（一覧表示とCSV出力で高速に参照するため）
  const accountNameMap = useMemo(() => {
    const map = new Map();
    accounts.forEach((a) => map.set(a.id, a.name));
    return map;
  }, [accounts]);

  // 絞り込み・キーワード検索をクライアント側で適用（追加クエリ課金を防ぐ）
  const filteredTransactions = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (filterType !== "all" && tx.type !== filterType) return false;
      if (filterCategoryId !== "all" && tx.categoryId !== filterCategoryId) return false;
      if (
        filterAccountId !== "all" &&
        tx.accountId !== filterAccountId &&
        tx.toAccountId !== filterAccountId
      ) {
        return false;
      }
      if (kw) {
        const target = `${tx.storeName || ""} ${tx.memo || ""} ${tx.categoryName || ""}`.toLowerCase();
        if (!target.includes(kw)) return false;
      }
      return true;
    });
  }, [transactions, filterType, filterCategoryId, filterAccountId, keyword]);

  // 絞り込み結果の収支サマリー（振替は収支から除外）
  const summary = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === "income") income += Number(tx.amount ?? 0);
      if (tx.type === "expense") expense += Number(tx.amount ?? 0);
    }
    return { income, expense, balance: income - expense };
  }, [filteredTransactions]);

  // 新規・編集モーダルの保存処理
  const handleSave = async (formData) => {
    if (editingTx) {
      await updateTransaction(user.uid, editingTx.id, formData);
      setMessage({ text: "取引を更新し、口座残高を反映しました。", variant: "success" });
    } else {
      await addTransaction(user.uid, formData);
      setMessage({ text: "取引を登録し、口座残高を反映しました。", variant: "success" });
    }
    await Promise.all([loadTransactions(), loadMasters()]);
  };

  // 削除ボタン押下時の処理
  const handleDelete = async (tx) => {
    const ok = window.confirm(
      `「${tx.storeName || tx.categoryName || "この取引"}（${Number(tx.amount).toLocaleString()}円）」を削除しますか？\n※口座残高も自動で元に戻ります。`
    );
    if (!ok) return;

    try {
      await deleteTransaction(user.uid, tx.id);
      setMessage({ text: "取引を削除し、口座残高を戻しました。", variant: "success" });
      await Promise.all([loadTransactions(), loadMasters()]);
    } catch (err) {
      console.error("削除エラー:", err);
      setMessage({ text: "取引の削除に失敗しました。", variant: "danger" });
    }
  };

  // CSV出力ボタン押下時の処理
  const handleExportCsv = () => {
    if (filteredTransactions.length === 0) {
      setMessage({ text: "出力対象の取引データがありません。", variant: "warning" });
      return;
    }
    exportTransactionsToCsv(
      filteredTransactions,
      accountNameMap,
      `kakeibo_${yearMonth}.csv`
    );
  };

  return (
    <div>
      {/* 画面ヘッダー */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h2 className="h5 mb-0">取引履歴</h2>
        <div className="d-flex gap-2">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={handleExportCsv}
          >
            CSV出力
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setEditingTx(null);
              setShowModal(true);
            }}
          >
            ＋ 手動登録
          </button>
        </div>
      </div>

      {/* 通知メッセージ */}
      {message.text && (
        <div
          className={`alert alert-${message.variant} alert-dismissible fade show py-2 small`}
          role="alert"
        >
          {message.text}
          <button
            type="button"
            className="btn-close btn-sm"
            aria-label="閉じる"
            onClick={() => setMessage({ text: "", variant: "" })}
          ></button>
        </div>
      )}

      {/* サマリーカード */}
      <div className="row g-2 mb-3">
        <div className="col-4">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body py-2 px-3">
              <div className="text-muted small">収入</div>
              <div className="fw-bold text-success">
                +{summary.income.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
        <div className="col-4">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body py-2 px-3">
              <div className="text-muted small">支出</div>
              <div className="fw-bold text-danger">
                -{summary.expense.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
        <div className="col-4">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body py-2 px-3">
              <div className="text-muted small">差額</div>
              <div
                className={`fw-bold ${
                  summary.balance >= 0 ? "text-primary" : "text-danger"
                }`}
              >
                {summary.balance >= 0 ? "+" : ""}
                {summary.balance.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 検索・絞り込みバー */}
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-body">
          <div className="row g-2">
            <div className="col-6 col-md-2">
              <label className="form-label small mb-1">年月</label>
              <input
                type="month"
                className="form-control form-control-sm"
                value={yearMonth}
                onChange={(e) => setYearMonth(e.target.value)}
              />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small mb-1">種別</label>
              <select
                className="form-select form-select-sm"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
              >
                <option value="all">すべて</option>
                <option value="expense">支出</option>
                <option value="income">収入</option>
                <option value="transfer">振替</option>
              </select>
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small mb-1">カテゴリ</label>
              <select
                className="form-select form-select-sm"
                value={filterCategoryId}
                onChange={(e) => setFilterCategoryId(e.target.value)}
              >
                <option value="all">すべて</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small mb-1">口座</label>
              <select
                className="form-select form-select-sm"
                value={filterAccountId}
                onChange={(e) => setFilterAccountId(e.target.value)}
              >
                <option value="all">すべて</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-12 col-md-4">
              <label className="form-label small mb-1">キーワード</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="店名・メモ・カテゴリで検索"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 取引一覧テーブル */}
      <div className="card border-0 shadow-sm">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light small">
              <tr>
                <th>日付</th>
                <th>種別</th>
                <th>カテゴリ</th>
                <th>店名・メモ</th>
                <th>口座</th>
                <th className="text-end">金額</th>
                <th className="text-end">操作</th>
              </tr>
            </thead>
            <tbody className="small">
              {loading ? (
                <tr>
                  <td colSpan="7" className="text-center py-4 text-muted">
                    読み込み中...
                  </td>
                </tr>
              ) : filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-4 text-muted">
                    該当する取引がありません。「＋ 手動登録」から追加してください。
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const accountLabel =
                    tx.type === "transfer"
                      ? `${accountNameMap.get(tx.accountId) || "-"} → ${
                          accountNameMap.get(tx.toAccountId) || "-"
                        }`
                      : accountNameMap.get(tx.accountId) || "-";

                  return (
                    <tr key={tx.id}>
                      <td className="text-nowrap">{formatDateToInput(tx.date)}</td>
                      <td>
                        {tx.type === "expense" && (
                          <span className="badge text-bg-danger">支出</span>
                        )}
                        {tx.type === "income" && (
                          <span className="badge text-bg-success">収入</span>
                        )}
                        {tx.type === "transfer" && (
                          <span className="badge text-bg-secondary">振替</span>
                        )}
                      </td>
                      <td>{tx.categoryName || "-"}</td>
                      <td>
                        <div className="fw-semibold">{tx.storeName || "-"}</div>
                        {tx.memo && (
                          <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                            {tx.memo}
                          </div>
                        )}
                      </td>
                      <td className="text-nowrap">{accountLabel}</td>
                      <td
                        className={`text-end fw-bold text-nowrap ${
                          tx.type === "income"
                            ? "text-success"
                            : tx.type === "expense"
                            ? "text-danger"
                            : "text-secondary"
                        }`}
                      >
                        {tx.type === "income" ? "+" : tx.type === "expense" ? "-" : ""}
                        {Number(tx.amount ?? 0).toLocaleString()}円
                      </td>
                      <td className="text-end text-nowrap">
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm py-0 px-2 me-1"
                          onClick={() => {
                            setEditingTx(tx);
                            setShowModal(true);
                          }}
                        >
                          編集
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm py-0 px-2"
                          onClick={() => handleDelete(tx)}
                        >
                          削除
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 登録・編集モーダル */}
      <TransactionModal
        show={showModal}
        onClose={() => setShowModal(false)}
        onSave={handleSave}
        editingTx={editingTx}
        categories={categories}
        accounts={accounts}
      />
    </div>
  );
}