// src/pages/DashboardPage.jsx
// ログイン直後に表示されるダッシュボード画面です。
// - 当月の収入・支出・収支差額・総資産サマリー
// - 月間予算の消化率プログレスバー
// - クイックアクション（レシートOCR / チャット記録 / 手動登録）
// - カテゴリ別支出ドーナツグラフ（Chart.js）
// - 直近の取引履歴（最新8件）

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import {
  ArcElement,
  Chart as ChartJS,
  Legend,
  Tooltip,
} from "chart.js";
import { Doughnut } from "react-chartjs-2";

import { db } from "../services/firebase";
import { useAuth } from "../contexts/AuthContext";
import { addTransaction, fetchTransactionsByMonth } from "../services/transactionService";
import { fetchUserSettings } from "../services/settingsService";
import { formatDateToInput, getCurrentYearMonth } from "../utils/dateUtil";
import TransactionModal from "../components/TransactionModal";

// Chart.js でドーナツグラフを描画するために必要な部品を登録します
ChartJS.register(ArcElement, Tooltip, Legend);

export default function DashboardPage() {
  const { user } = useAuth();
  const currentMonth = getCurrentYearMonth();

  const [transactions, setTransactions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [monthlyBudget, setMonthlyBudget] = useState(0);

  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [notice, setNotice] = useState("");

  // ダッシュボード表示に必要なデータをまとめて並列取得
  const loadDashboard = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const [txList, settings, catSnap, accSnap] = await Promise.all([
        fetchTransactionsByMonth(user.uid, currentMonth),
        fetchUserSettings(user.uid),
        getDocs(
          query(
            collection(db, "users", user.uid, "categories"),
            where("isActive", "==", true),
            orderBy("sortOrder", "asc")
          )
        ),
        getDocs(collection(db, "users", user.uid, "accounts")),
      ]);

      setTransactions(txList);
      setMonthlyBudget(Number(settings.monthlyBudget ?? 0));
      setCategories(catSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setAccounts(accSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error("ダッシュボード読込エラー:", err);
    } finally {
      setLoading(false);
    }
  }, [user?.uid, currentMonth]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // 収支合計と総資産を計算（振替は収入・支出に含めない）
  const metrics = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of transactions) {
      if (tx.type === "income") income += Number(tx.amount ?? 0);
      if (tx.type === "expense") expense += Number(tx.amount ?? 0);
    }
    const totalAssets = accounts.reduce(
      (sum, acc) => sum + Number(acc.balance ?? 0),
      0
    );
    const budgetRate =
      monthlyBudget > 0 ? Math.round((expense / monthlyBudget) * 100) : 0;

    return {
      income,
      expense,
      balance: income - expense,
      totalAssets,
      budgetRemaining: monthlyBudget - expense,
      budgetRate,
    };
  }, [transactions, accounts, monthlyBudget]);

  // カテゴリ別支出のドーナツグラフ用データを作成
  const chartData = useMemo(() => {
    const colorMap = new Map(categories.map((c) => [c.id, c.color || "#858796"]));
    const totals = new Map();

    for (const tx of transactions) {
      if (tx.type !== "expense") continue;
      const key = tx.categoryName || "未分類";
      const prev = totals.get(key) || { amount: 0, color: colorMap.get(tx.categoryId) || "#858796" };
      totals.set(key, { amount: prev.amount + Number(tx.amount ?? 0), color: prev.color });
    }

    const labels = Array.from(totals.keys());
    const data = labels.map((label) => totals.get(label).amount);
    const backgroundColor = labels.map((label) => totals.get(label).color);

    return {
      labels,
      datasets: [
        {
          data,
          backgroundColor,
          borderWidth: 1,
        },
      ],
    };
  }, [transactions, categories]);

  // 口座ID → 口座名のマップ
  const accountNameMap = useMemo(() => {
    const map = new Map();
    accounts.forEach((a) => map.set(a.id, a.name));
    return map;
  }, [accounts]);

  // 手動登録モーダルの保存処理
  const handleQuickSave = async (formData) => {
    await addTransaction(user.uid, formData);
    setNotice("取引を登録し、ダッシュボードを更新しました。");
    await loadDashboard();
  };

  if (loading) {
    return (
      <div className="text-center py-5 text-muted">
        <div className="spinner-border spinner-border-sm me-2" role="status"></div>
        ダッシュボードを読み込んでいます...
      </div>
    );
  }

  const recentTransactions = transactions.slice(0, 8);

  return (
    <div>
      {/* 画面ヘッダーとクイックアクション */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-0">ダッシュボード</h2>
          <small className="text-muted">{currentMonth} の家計サマリー</small>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link to="/ocr" className="btn btn-outline-primary btn-sm">
            📷 レシート記録
          </Link>
          <Link to="/chat" className="btn btn-outline-primary btn-sm">
            💬 チャット記録
          </Link>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowModal(true)}
          >
            ＋ 手動登録
          </button>
        </div>
      </div>

      {/* 登録完了メッセージ */}
      {notice && (
        <div className="alert alert-success alert-dismissible fade show py-2 small" role="alert">
          {notice}
          <button
            type="button"
            className="btn-close btn-sm"
            aria-label="閉じる"
            onClick={() => setNotice("")}
          ></button>
        </div>
      )}

      {/* 上段：4つのサマリーカード */}
      <div className="row g-3 mb-3">
        <div className="col-6 col-lg-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small mb-1">今月の収入</div>
              <div className="h5 fw-bold text-success mb-0">
                +{metrics.income.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
        <div className="col-6 col-lg-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small mb-1">今月の支出</div>
              <div className="h5 fw-bold text-danger mb-0">
                -{metrics.expense.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
        <div className="col-6 col-lg-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small mb-1">収支差額</div>
              <div
                className={`h5 fw-bold mb-0 ${
                  metrics.balance >= 0 ? "text-primary" : "text-danger"
                }`}
              >
                {metrics.balance >= 0 ? "+" : ""}
                {metrics.balance.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
        <div className="col-6 col-lg-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small mb-1">総資産（全口座合計）</div>
              <div className="h5 fw-bold text-dark mb-0">
                {metrics.totalAssets.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 中段：月間予算の消化率バー */}
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-body">
          <div className="d-flex justify-content-between align-items-center mb-2">
            <span className="fw-semibold small">今月の予算消化状況</span>
            {monthlyBudget > 0 ? (
              <span className="small text-muted">
                予算 {monthlyBudget.toLocaleString()}円 / 残り{" "}
                <strong
                  className={metrics.budgetRemaining >= 0 ? "text-primary" : "text-danger"}
                >
                  {metrics.budgetRemaining.toLocaleString()}円
                </strong>
              </span>
            ) : (
              <Link to="/settings" className="small text-decoration-none">
                設定画面で予算を登録する →
              </Link>
            )}
          </div>

          {monthlyBudget > 0 && (
            <>
              <div className="progress" style={{ height: "14px" }}>
                <div
                  className={`progress-bar ${
                    metrics.budgetRate > 100
                      ? "bg-danger"
                      : metrics.budgetRate >= 80
                      ? "bg-warning"
                      : "bg-primary"
                  }`}
                  role="progressbar"
                  style={{ width: `${Math.min(metrics.budgetRate, 100)}%` }}
                  aria-valuenow={metrics.budgetRate}
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  {metrics.budgetRate}%
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 下段：円グラフ（左）＋ 直近取引（右） */}
      <div className="row g-3">
        <div className="col-12 col-lg-5">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold small">
              カテゴリ別支出の内訳
            </div>
            <div className="card-body d-flex justify-content-center align-items-center">
              {chartData.labels.length === 0 ? (
                <div className="text-muted small py-5 text-center">
                  今月の支出データがありません。<br />
                  「＋ 手動登録」から追加してください。
                </div>
              ) : (
                <div style={{ width: "100%", maxWidth: "300px" }}>
                  <Doughnut
                    data={chartData}
                    options={{
                      responsive: true,
                      plugins: {
                        legend: { position: "bottom" },
                      },
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="col-12 col-lg-7">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white d-flex justify-content-between align-items-center">
              <span className="fw-semibold small">直近の取引（最新8件）</span>
              <Link to="/transactions" className="small text-decoration-none">
                すべて見る →
              </Link>
            </div>
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0 small">
                <thead className="table-light">
                  <tr>
                    <th>日付</th>
                    <th>カテゴリ</th>
                    <th>店名・メモ</th>
                    <th>口座</th>
                    <th className="text-end">金額</th>
                  </tr>
                </thead>
                <tbody>
                  {recentTransactions.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="text-center py-4 text-muted">
                        今月の取引はまだ登録されていません。
                      </td>
                    </tr>
                  ) : (
                    recentTransactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="text-nowrap">{formatDateToInput(tx.date)}</td>
                        <td>{tx.categoryName || "振替"}</td>
                        <td>{tx.storeName || tx.memo || "-"}</td>
                        <td className="text-nowrap">
                          {accountNameMap.get(tx.accountId) || "-"}
                        </td>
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
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* 手動登録モーダル（第4回の部品を再利用） */}
      <TransactionModal
        show={showModal}
        onClose={() => setShowModal(false)}
        onSave={handleQuickSave}
        editingTx={null}
        categories={categories}
        accounts={accounts}
      />
    </div>
  );
}