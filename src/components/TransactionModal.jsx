// src/components/TransactionModal.jsx
// 取引（支出・収入・振替）の新規登録および編集を行うモーダルコンポーネントです。

import { useEffect, useState } from "react";
import { formatDateToInput, getTodayDateString } from "../utils/dateUtil";

export default function TransactionModal({
  show,           // モーダルを表示するかどうか（boolean）
  onClose,        // 閉じるボタン等で呼ばれる関数
  onSave,         // 保存ボタン押下時に呼ばれる非同期関数
  editingTx,      // 編集時は対象取引オブジェクト、新規登録時は null
  categories,     // カテゴリマスタ配列
  accounts,       // 口座マスタ配列
}) {
  // フォームの各入力値
  const [type, setType] = useState("expense");
  const [dateString, setDateString] = useState(getTodayDateString());
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [storeName, setStoreName] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // モーダルが開かれたとき、または編集対象が変わったときにフォームを初期化します
  useEffect(() => {
    if (!show) return;

    setError("");
    if (editingTx) {
      // 編集モード：既存データをフォームにセット
      setType(editingTx.type || "expense");
      setDateString(formatDateToInput(editingTx.date));
      setAmount(String(editingTx.amount ?? ""));
      setCategoryId(editingTx.categoryId || "");
      setAccountId(editingTx.accountId || "");
      setToAccountId(editingTx.toAccountId || "");
      setStoreName(editingTx.storeName || "");
      setMemo(editingTx.memo || "");
    } else {
      // 新規登録モード：初期値をセット
      const defaultExpenseCat = categories.find((c) => c.type === "expense");
      setType("expense");
      setDateString(getTodayDateString());
      setAmount("");
      setCategoryId(defaultExpenseCat?.id || "");
      setAccountId(accounts[0]?.id || "");
      setToAccountId(accounts[1]?.id || "");
      setStoreName("");
      setMemo("");
    }
  }, [show, editingTx, categories, accounts]);

  // 種別（支出／収入／振替）を切り替えたときの処理
  const handleTypeChange = (nextType) => {
    setType(nextType);
    if (nextType !== "transfer") {
      // 選択中の種別に対応するカテゴリを先頭から自動選択
      const firstMatch = categories.find((c) => c.type === nextType);
      setCategoryId(firstMatch?.id || "");
    }
  };

  // 保存ボタン押下時の処理
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const selectedCat = categories.find((c) => c.id === categoryId);
    setSaving(true);
    try {
      await onSave({
        type,
        dateString,
        amount: Number(amount),
        categoryId: type === "transfer" ? null : categoryId,
        categoryName: type === "transfer" ? null : selectedCat?.name || "",
        accountId,
        toAccountId: type === "transfer" ? toAccountId : null,
        storeName,
        memo,
        source: editingTx?.source || "manual",
      });
      onClose();
    } catch (err) {
      console.error("保存エラー:", err);
      setError(err.message || "保存に失敗しました。入力内容を確認してください。");
    } finally {
      setSaving(false);
    }
  };

  // 非表示時は何も描画しない
  if (!show) return null;

  // 現在の種別に合うカテゴリだけを抽出
  const filteredCategories = categories.filter((c) => c.type === type);

  return (
    <>
      {/* 背景の半透明オーバーレイ */}
      <div className="modal-backdrop fade show"></div>

      {/* モーダル本体 */}
      <div className="modal fade show d-block" tabIndex="-1" role="dialog" aria-modal="true">
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content shadow border-0">
            <div className="modal-header bg-primary text-white">
              <h2 className="modal-title h6 mb-0">
                {editingTx ? "取引を編集" : "取引を手動登録"}
              </h2>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="閉じる"
                onClick={onClose}
                disabled={saving}
              ></button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                {error && (
                  <div className="alert alert-danger py-2 small" role="alert">
                    {error}
                  </div>
                )}

                {/* 種別切替ボタン（支出 / 収入 / 振替） */}
                <div className="btn-group w-100 mb-3" role="group">
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      type === "expense" ? "btn-danger" : "btn-outline-danger"
                    }`}
                    onClick={() => handleTypeChange("expense")}
                  >
                    支出
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      type === "income" ? "btn-success" : "btn-outline-success"
                    }`}
                    onClick={() => handleTypeChange("income")}
                  >
                    収入
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      type === "transfer" ? "btn-secondary" : "btn-outline-secondary"
                    }`}
                    onClick={() => handleTypeChange("transfer")}
                  >
                    振替
                  </button>
                </div>

                {/* 日付・金額 */}
                <div className="row g-2 mb-3">
                  <div className="col-6">
                    <label className="form-label small fw-semibold">日付</label>
                    <input
                      type="date"
                      className="form-control"
                      value={dateString}
                      onChange={(e) => setDateString(e.target.value)}
                      required
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small fw-semibold">金額（円）</label>
                    <input
                      type="number"
                      className="form-control"
                      min="1"
                      step="1"
                      placeholder="例: 1200"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {/* 支出・収入時はカテゴリ選択、振替時は振替元・振替先を選択 */}
                {type !== "transfer" ? (
                  <div className="row g-2 mb-3">
                    <div className="col-6">
                      <label className="form-label small fw-semibold">カテゴリ</label>
                      <select
                        className="form-select"
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        required
                      >
                        <option value="">選択してください</option>
                        {filteredCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-6">
                      <label className="form-label small fw-semibold">
                        {type === "expense" ? "支払元口座" : "入金先口座"}
                      </label>
                      <select
                        className="form-select"
                        value={accountId}
                        onChange={(e) => setAccountId(e.target.value)}
                        required
                      >
                        <option value="">選択してください</option>
                        {accounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="row g-2 mb-3">
                    <div className="col-6">
                      <label className="form-label small fw-semibold">振替元口座</label>
                      <select
                        className="form-select"
                        value={accountId}
                        onChange={(e) => setAccountId(e.target.value)}
                        required
                      >
                        <option value="">選択してください</option>
                        {accounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-6">
                      <label className="form-label small fw-semibold">振替先口座</label>
                      <select
                        className="form-select"
                        value={toAccountId}
                        onChange={(e) => setToAccountId(e.target.value)}
                        required
                      >
                        <option value="">選択してください</option>
                        {accounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* 店名・取引先 */}
                <div className="mb-3">
                  <label className="form-label small fw-semibold">店名・取引先</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="例: スーパー〇〇 / 給与振込"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                  />
                </div>

                {/* メモ */}
                <div className="mb-1">
                  <label className="form-label small fw-semibold">メモ</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="任意"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={onClose}
                  disabled={saving}
                >
                  キャンセル
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "保存中..." : editingTx ? "更新する" : "登録する"}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}