// src/pages/AssetsPage.jsx
// 現預金口座・有価証券（保有銘柄）・資産推移スナップショットを管理する画面です。

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { Line } from "react-chartjs-2";

import { useAuth } from "../contexts/AuthContext";
import {
  addAccount,
  addHolding,
  deleteHolding,
  fetchAccounts,
  fetchAssetSnapshots,
  fetchHoldings,
  updateAccount,
  updateHolding,
} from "../services/accountService";
import { requestSaveAssetSnapshot } from "../services/aiService";
import { getCurrentYearMonth } from "../utils/dateUtil";

// Chart.js で折れ線グラフを描画するために必要な部品を登録します
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend
);

const CASH_TYPE_LABELS = {
  wallet: "財布（現金）",
  bank: "銀行口座",
  emoney: "電子マネー",
  brokerage: "証券口座",
};

export default function AssetsPage() {
  const { user } = useAuth();

  // 現在開いているタブ（"cash" | "securities" | "history"）
  const [activeTab, setActiveTab] = useState("cash");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState({ text: "", variant: "" });

  const [accounts, setAccounts] = useState([]);
  const [holdings, setHoldings] = useState([]);
  const [snapshots, setSnapshots] = useState([]);

  // --- 口座追加フォーム（現預金・証券共通） ---
  const [newAccName, setNewAccName] = useState("");
  const [newAccType, setNewAccType] = useState("bank");
  const [newAccBalance, setNewAccBalance] = useState("0");
  const [savingAcc, setSavingAcc] = useState(false);

  // --- 口座インライン編集 ---
  const [editingAccId, setEditingAccId] = useState(null);
  const [editAccForm, setEditAccForm] = useState({ name: "", balance: "0" });

  // --- 有価証券銘柄の追加フォーム ---
  const [newHoldAccountId, setNewHoldAccountId] = useState("");
  const [newHoldSymbol, setNewHoldSymbol] = useState("");
  const [newHoldName, setNewHoldName] = useState("");
  const [newHoldQty, setNewHoldQty] = useState("1");
  const [newHoldAvgCost, setNewHoldAvgCost] = useState("0");
  const [newHoldValue, setNewHoldValue] = useState("0");
  const [savingHold, setSavingHold] = useState(false);

  // --- 銘柄インライン編集 ---
  const [editingHoldId, setEditingHoldId] = useState(null);
  const [editHoldForm, setEditHoldForm] = useState({
    symbol: "",
    name: "",
    quantity: "0",
    avgCost: "0",
    currentValue: "0",
  });

  // --- スナップショット更新状態 ---
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  // Firestoreから口座・銘柄・スナップショットを並列取得
  const loadData = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const [accList, holdList, snapList] = await Promise.all([
        fetchAccounts(user.uid),
        fetchHoldings(user.uid),
        fetchAssetSnapshots(user.uid),
      ]);
      setAccounts(accList);
      setHoldings(holdList);
      setSnapshots(snapList);

      const firstBrokerage = accList.find((a) => a.group === "securities");
      if (firstBrokerage) {
        setNewHoldAccountId((prev) => prev || firstBrokerage.id);
      }
    } catch (err) {
      console.error("資産データ読込エラー:", err);
      setMessage({ text: "資産データの読み込みに失敗しました。", variant: "danger" });
    } finally {
      setLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // 現預金口座・証券口座の振り分けと合計計算
  const { cashAccounts, securitiesAccounts, totalCash, totalSecurities, totalAssets } =
    useMemo(() => {
      const cash = accounts.filter((a) => a.group !== "securities");
      const sec = accounts.filter((a) => a.group === "securities");
      const tCash = cash.reduce((s, a) => s + Number(a.balance ?? 0), 0);
      const tSec = sec.reduce((s, a) => s + Number(a.balance ?? 0), 0);
      return {
        cashAccounts: cash,
        securitiesAccounts: sec,
        totalCash: tCash,
        totalSecurities: tSec,
        totalAssets: tCash + tSec,
      };
    }, [accounts]);

  // 証券口座ID → 口座名のマップ
  const accountNameMap = useMemo(() => {
    const map = new Map();
    accounts.forEach((a) => map.set(a.id, a.name));
    return map;
  }, [accounts]);

  // 折れ線グラフ用データ
  const lineChartData = useMemo(() => {
    return {
      labels: snapshots.map((s) => s.yearMonth),
      datasets: [
        {
          label: "総資産",
          data: snapshots.map((s) => Number(s.totalAssets ?? 0)),
          borderColor: "#0d6efd",
          backgroundColor: "#0d6efd",
          tension: 0.2,
        },
        {
          label: "現預金",
          data: snapshots.map((s) => Number(s.totalCash ?? 0)),
          borderColor: "#198754",
          backgroundColor: "#198754",
          tension: 0.2,
        },
        {
          label: "有価証券",
          data: snapshots.map((s) => Number(s.totalSecurities ?? 0)),
          borderColor: "#fd7e14",
          backgroundColor: "#fd7e14",
          tension: 0.2,
        },
      ],
    };
  }, [snapshots]);

  // 現預金口座の追加
  const handleAddCashAccount = async (e) => {
    e.preventDefault();
    setSavingAcc(true);
    setMessage({ text: "", variant: "" });
    try {
      await addAccount(user.uid, {
        name: newAccName,
        group: "cash",
        type: newAccType,
        balance: Number(newAccBalance),
      });
      setNewAccName("");
      setNewAccBalance("0");
      await loadData();
      setMessage({ text: "現預金口座を追加しました。", variant: "success" });
    } catch (err) {
      setMessage({ text: err.message || "口座の追加に失敗しました。", variant: "danger" });
    } finally {
      setSavingAcc(false);
    }
  };

  // 証券口座の追加
  const handleAddBrokerageAccount = async (e) => {
    e.preventDefault();
    setSavingAcc(true);
    setMessage({ text: "", variant: "" });
    try {
      const createdId = await addAccount(user.uid, {
        name: newAccName,
        group: "securities",
        type: "brokerage",
        balance: 0,
      });
      setNewAccName("");
      setNewHoldAccountId(createdId);
      await loadData();
      setMessage({ text: "証券口座を追加しました。", variant: "success" });
    } catch (err) {
      setMessage({ text: err.message || "証券口座の追加に失敗しました。", variant: "danger" });
    } finally {
      setSavingAcc(false);
    }
  };

  // 口座編集の保存
  const handleSaveAccountEdit = async (accountId) => {
    setMessage({ text: "", variant: "" });
    try {
      await updateAccount(user.uid, accountId, editAccForm);
      setEditingAccId(null);
      await loadData();
      setMessage({ text: "口座情報を更新しました。", variant: "success" });
    } catch (err) {
      setMessage({ text: err.message || "口座情報の更新に失敗しました。", variant: "danger" });
    }
  };

  // 有価証券銘柄の追加
  const handleAddHolding = async (e) => {
    e.preventDefault();
    setSavingHold(true);
    setMessage({ text: "", variant: "" });
    try {
      await addHolding(user.uid, {
        accountId: newHoldAccountId,
        symbol: newHoldSymbol,
        name: newHoldName,
        quantity: Number(newHoldQty),
        avgCost: Number(newHoldAvgCost),
        currentValue: Number(newHoldValue),
      });
      setNewHoldSymbol("");
      setNewHoldName("");
      setNewHoldQty("1");
      setNewHoldAvgCost("0");
      setNewHoldValue("0");
      await loadData();
      setMessage({
        text: "保有銘柄を追加し、証券口座の評価額を同期しました。",
        variant: "success",
      });
    } catch (err) {
      setMessage({ text: err.message || "銘柄の追加に失敗しました。", variant: "danger" });
    } finally {
      setSavingHold(false);
    }
  };

  // 銘柄編集の保存
  const handleSaveHoldingEdit = async (holding) => {
    setMessage({ text: "", variant: "" });
    try {
      await updateHolding(user.uid, holding.id, holding.accountId, editHoldForm);
      setEditingHoldId(null);
      await loadData();
      setMessage({
        text: "銘柄情報を更新し、証券口座の評価額を同期しました。",
        variant: "success",
      });
    } catch (err) {
      setMessage({ text: err.message || "銘柄の更新に失敗しました。", variant: "danger" });
    }
  };

  // 銘柄の削除
  const handleDeleteHolding = async (holding) => {
    const ok = window.confirm(`「${holding.name}」を削除しますか？`);
    if (!ok) return;
    setMessage({ text: "", variant: "" });
    try {
      await deleteHolding(user.uid, holding.id, holding.accountId);
      await loadData();
      setMessage({
        text: "銘柄を削除し、証券口座の評価額を同期しました。",
        variant: "success",
      });
    } catch (err) {
      setMessage({ text: err.message || "銘柄の削除に失敗しました。", variant: "danger" });
    }
  };

  // 手動スナップショットの保存（Cloud Functions 呼び出し）
  const handleSaveSnapshot = async () => {
    setSavingSnapshot(true);
    setMessage({ text: "", variant: "" });
    try {
      const ym = getCurrentYearMonth();
      await requestSaveAssetSnapshot(ym);
      await loadData();
      setMessage({
        text: `${ym} の資産スナップショットを記録・更新しました。`,
        variant: "success",
      });
    } catch (err) {
      console.error("スナップショット保存エラー:", err);
      setMessage({
        text: err.message || "スナップショットの保存に失敗しました。",
        variant: "danger",
      });
    } finally {
      setSavingSnapshot(false);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-5 text-muted">
        <div className="spinner-border spinner-border-sm me-2" role="status"></div>
        資産データを読み込んでいます...
      </div>
    );
  }

  return (
    <div>
      {/* ヘッダー */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-0">資産管理（現預金・有価証券）</h2>
          <small className="text-muted">口座残高・保有銘柄・月末推移を一元管理します</small>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleSaveSnapshot}
          disabled={savingSnapshot}
        >
          {savingSnapshot ? "記録中..." : "今月のスナップショットを更新"}
        </button>
      </div>

      {/* 通知アラート */}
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

      {/* 上段：資産サマリーカード */}
      <div className="row g-3 mb-3">
        <div className="col-12 col-md-4">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small mb-1">総資産合計</div>
              <div className="h4 fw-bold text-primary mb-0">
                {totalAssets.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-4">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small mb-1">現預金</div>
              <div className="h5 fw-bold text-success mb-0">
                {totalCash.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-4">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small mb-1">有価証券</div>
              <div className="h5 fw-bold text-warning mb-0">
                {totalSecurities.toLocaleString()}円
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* タブナビゲーション */}
      <ul className="nav nav-tabs mb-3">
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "cash" ? "active fw-semibold" : ""}`}
            onClick={() => setActiveTab("cash")}
          >
            現預金口座
          </button>
        </li>
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "securities" ? "active fw-semibold" : ""}`}
            onClick={() => setActiveTab("securities")}
          >
            有価証券・銘柄
          </button>
        </li>
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "history" ? "active fw-semibold" : ""}`}
            onClick={() => setActiveTab("history")}
          >
            資産推移グラフ
          </button>
        </li>
      </ul>

      {/* タブ1：現預金口座 */}
      {activeTab === "cash" && (
        <div className="d-flex flex-column gap-3">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold small">
              現預金口座を追加
            </div>
            <div className="card-body">
              <form onSubmit={handleAddCashAccount} className="row g-2 align-items-end">
                <div className="col-12 col-md-4">
                  <label className="form-label small mb-1">口座名</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="例: PayPay / 〇〇銀行"
                    value={newAccName}
                    onChange={(e) => setNewAccName(e.target.value)}
                    required
                  />
                </div>
                <div className="col-6 col-md-3">
                  <label className="form-label small mb-1">種別</label>
                  <select
                    className="form-select form-select-sm"
                    value={newAccType}
                    onChange={(e) => setNewAccType(e.target.value)}
                  >
                    <option value="bank">銀行口座</option>
                    <option value="wallet">財布（現金）</option>
                    <option value="emoney">電子マネー</option>
                  </select>
                </div>
                <div className="col-6 col-md-3">
                  <label className="form-label small mb-1">現在残高（円）</label>
                  <input
                    type="number"
                    className="form-control form-control-sm"
                    value={newAccBalance}
                    onChange={(e) => setNewAccBalance(e.target.value)}
                  />
                </div>
                <div className="col-12 col-md-2">
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm w-100"
                    disabled={savingAcc}
                  >
                    追加
                  </button>
                </div>
              </form>
            </div>
          </div>

          <div className="row g-3">
            {cashAccounts.map((acc) => {
              const isEditing = editingAccId === acc.id;
              return (
                <div className="col-12 col-md-6" key={acc.id}>
                  <div className="card border-0 shadow-sm h-100">
                    <div className="card-body">
                      {isEditing ? (
                        <div className="d-flex flex-column gap-2">
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            value={editAccForm.name}
                            onChange={(e) =>
                              setEditAccForm((p) => ({ ...p, name: e.target.value }))
                            }
                          />
                          <input
                            type="number"
                            className="form-control form-control-sm"
                            value={editAccForm.balance}
                            onChange={(e) =>
                              setEditAccForm((p) => ({ ...p, balance: e.target.value }))
                            }
                          />
                          <div className="d-flex justify-content-end gap-2">
                            <button
                              type="button"
                              className="btn btn-outline-secondary btn-sm py-0"
                              onClick={() => setEditingAccId(null)}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm py-0"
                              onClick={() => handleSaveAccountEdit(acc.id)}
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="d-flex justify-content-between align-items-center">
                          <div>
                            <div className="fw-semibold">{acc.name}</div>
                            <span className="badge text-bg-light border text-muted">
                              {CASH_TYPE_LABELS[acc.type] || "現預金"}
                            </span>
                          </div>
                          <div className="text-end">
                            <div className="h5 fw-bold mb-1">
                              {Number(acc.balance ?? 0).toLocaleString()}円
                            </div>
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm py-0 px-2"
                              onClick={() => {
                                setEditingAccId(acc.id);
                                setEditAccForm({
                                  name: acc.name || "",
                                  balance: String(acc.balance ?? 0),
                                });
                              }}
                            >
                              残高調整・編集
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* タブ2：有価証券・保有銘柄 */}
      {activeTab === "securities" && (
        <div className="d-flex flex-column gap-3">
          {/* 証券口座の追加 */}
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold small">
              証券口座を追加
            </div>
            <div className="card-body">
              <form
                onSubmit={handleAddBrokerageAccount}
                className="row g-2 align-items-end"
              >
                <div className="col-8 col-md-5">
                  <label className="form-label small mb-1">証券口座名</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="例: SBI証券 / 楽天証券（NISA）"
                    value={newAccName}
                    onChange={(e) => setNewAccName(e.target.value)}
                    required
                  />
                </div>
                <div className="col-4 col-md-2">
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm w-100"
                    disabled={savingAcc}
                  >
                    口座を追加
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* 銘柄追加フォーム */}
          {securitiesAccounts.length > 0 && (
            <div className="card border-0 shadow-sm">
              <div className="card-header bg-white fw-semibold small">
                保有銘柄を追加（評価額は親口座へ自動反映されます）
              </div>
              <div className="card-body">
                <form onSubmit={handleAddHolding} className="row g-2 align-items-end">
                  <div className="col-6 col-md-3">
                    <label className="form-label small mb-1">証券口座</label>
                    <select
                      className="form-select form-select-sm"
                      value={newHoldAccountId}
                      onChange={(e) => setNewHoldAccountId(e.target.value)}
                      required
                    >
                      {securitiesAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-6 col-md-2">
                    <label className="form-label small mb-1">コード（任意）</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="例: 7203"
                      value={newHoldSymbol}
                      onChange={(e) => setNewHoldSymbol(e.target.value)}
                    />
                  </div>
                  <div className="col-12 col-md-3">
                    <label className="form-label small mb-1">銘柄名</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="例: オルカン"
                      value={newHoldName}
                      onChange={(e) => setNewHoldName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="col-4 col-md-1">
                    <label className="form-label small mb-1">数量</label>
                    <input
                      type="number"
                      step="any"
                      className="form-control form-control-sm"
                      value={newHoldQty}
                      onChange={(e) => setNewHoldQty(e.target.value)}
                    />
                  </div>
                  <div className="col-4 col-md-1">
                    <label className="form-label small mb-1">取得単価</label>
                    <input
                      type="number"
                      step="any"
                      className="form-control form-control-sm"
                      value={newHoldAvgCost}
                      onChange={(e) => setNewHoldAvgCost(e.target.value)}
                    />
                  </div>
                  <div className="col-4 col-md-2">
                    <label className="form-label small mb-1">現在評価額（円）</label>
                    <input
                      type="number"
                      className="form-control form-control-sm"
                      value={newHoldValue}
                      onChange={(e) => setNewHoldValue(e.target.value)}
                      required
                    />
                  </div>
                  <div className="col-12 text-end">
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={savingHold}
                    >
                      {savingHold ? "追加中..." : "銘柄を追加"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* 保有銘柄一覧テーブル */}
          <div className="card border-0 shadow-sm">
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0 small">
                <thead className="table-light">
                  <tr>
                    <th>証券口座</th>
                    <th>コード</th>
                    <th>銘柄名</th>
                    <th className="text-end">数量</th>
                    <th className="text-end">取得単価</th>
                    <th className="text-end">現在評価額</th>
                    <th className="text-end">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="text-center py-4 text-muted">
                        保有銘柄はまだ登録されていません。
                      </td>
                    </tr>
                  ) : (
                    holdings.map((h) => {
                      const isEditing = editingHoldId === h.id;
                      return (
                        <tr key={h.id}>
                          <td className="text-nowrap">
                            {accountNameMap.get(h.accountId) || "-"}
                          </td>
                          <td>
                            {isEditing ? (
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                value={editHoldForm.symbol}
                                onChange={(e) =>
                                  setEditHoldForm((p) => ({ ...p, symbol: e.target.value }))
                                }
                              />
                            ) : (
                              h.symbol || "-"
                            )}
                          </td>
                          <td className="fw-semibold">
                            {isEditing ? (
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                value={editHoldForm.name}
                                onChange={(e) =>
                                  setEditHoldForm((p) => ({ ...p, name: e.target.value }))
                                }
                              />
                            ) : (
                              h.name
                            )}
                          </td>
                          <td className="text-end">
                            {isEditing ? (
                              <input
                                type="number"
                                step="any"
                                className="form-control form-control-sm text-end"
                                value={editHoldForm.quantity}
                                onChange={(e) =>
                                  setEditHoldForm((p) => ({ ...p, quantity: e.target.value }))
                                }
                              />
                            ) : (
                              h.quantity
                            )}
                          </td>
                          <td className="text-end">
                            {isEditing ? (
                              <input
                                type="number"
                                step="any"
                                className="form-control form-control-sm text-end"
                                value={editHoldForm.avgCost}
                                onChange={(e) =>
                                  setEditHoldForm((p) => ({ ...p, avgCost: e.target.value }))
                                }
                              />
                            ) : (
                              `${Number(h.avgCost ?? 0).toLocaleString()}円`
                            )}
                          </td>
                          <td className="text-end fw-bold">
                            {isEditing ? (
                              <input
                                type="number"
                                className="form-control form-control-sm text-end"
                                value={editHoldForm.currentValue}
                                onChange={(e) =>
                                  setEditHoldForm((p) => ({
                                    ...p,
                                    currentValue: e.target.value,
                                  }))
                                }
                              />
                            ) : (
                              `${Number(h.currentValue ?? 0).toLocaleString()}円`
                            )}
                          </td>
                          <td className="text-end text-nowrap">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm py-0 px-2 me-1"
                                  onClick={() => handleSaveHoldingEdit(h)}
                                >
                                  保存
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline-secondary btn-sm py-0 px-2"
                                  onClick={() => setEditingHoldId(null)}
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-outline-primary btn-sm py-0 px-2 me-1"
                                  onClick={() => {
                                    setEditingHoldId(h.id);
                                    setEditHoldForm({
                                      symbol: h.symbol || "",
                                      name: h.name || "",
                                      quantity: String(h.quantity ?? 0),
                                      avgCost: String(h.avgCost ?? 0),
                                      currentValue: String(h.currentValue ?? 0),
                                    });
                                  }}
                                >
                                  編集
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline-danger btn-sm py-0 px-2"
                                  onClick={() => handleDeleteHolding(h)}
                                >
                                  削除
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* タブ3：資産推移グラフ */}
      {activeTab === "history" && (
        <div className="card border-0 shadow-sm">
          <div className="card-header bg-white fw-semibold small">
            月末資産スナップショット推移
          </div>
          <div className="card-body">
            {snapshots.length === 0 ? (
              <div className="text-center text-muted small py-5">
                スナップショットがまだありません。<br />
                右上の「今月のスナップショットを更新」ボタンを押すと記録されます。
              </div>
            ) : (
              <Line
                data={lineChartData}
                options={{
                  responsive: true,
                  plugins: {
                    legend: { position: "bottom" },
                  },
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}