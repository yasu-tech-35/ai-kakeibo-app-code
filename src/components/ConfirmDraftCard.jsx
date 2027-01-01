// src/components/ConfirmDraftCard.jsx
// チャット内で AI が抽出した取引下書き（draftTx）を表示し、
// ユーザーが確認・微調整したうえで「登録する」または「キャンセル」できるカードです。

import { useState } from "react";
import { getTodayDateString } from "../utils/dateUtil";

export default function ConfirmDraftCard({
  log,           // chat_logs の1ドキュメント（id, draftTx, status）
  categories,    // カテゴリマスタ配列
  accounts,      // 口座マスタ配列
  onConfirm,     // 承認時に呼ばれる非同期関数 (logId, txPayload) => Promise<void>
  onCancel,      // キャンセル時に呼ばれる非同期関数 (logId) => Promise<void>
}) {
  const draft = log.draftTx;
  const isPending = log.status === "pending";

  // ユーザーがカード内で直接修正できるよう State で保持します
  const [type, setType] = useState(draft?.type || "expense");
  const [dateString, setDateString] = useState(draft?.date || getTodayDateString());
  const [amount, setAmount] = useState(String(draft?.amount ?? 0));
  const [categoryId, setCategoryId] = useState(
    draft?.categoryId ||
      categories.find((c) => c.type === (draft?.type || "expense"))?.id ||
      ""
  );
  const [accountId, setAccountId] = useState(
    draft?.accountId || accounts[0]?.id || ""
  );
  const [toAccountId, setToAccountId] = useState(
    draft?.toAccountId || accounts[1]?.id || ""
  );
  const [storeName, setStoreName] = useState(draft?.storeName || "");
  const [memo, setMemo] = useState(draft?.memo || "");
  const [busy, setBusy] = useState(false);

  if (!draft) return null;

  // すでに登録済み・キャンセル済みの場合はコンパクトなバッジ表示にする
  if (!isPending) {
    return (
      <div className="mt-2 p-2 rounded border bg-white small text-muted">
        <span
          className={`badge me-2 ${
            log.status === "confirmed" ? "text-bg-success" : "text-bg-secondary"
          }`}
        >
          {log.status === "confirmed" ? "登録済み" : "キャンセル済み"}
        </span>
        {draft.date} ／ {draft.categoryName || "振替"} ／{" "}
        {Number(draft.amount ?? 0).toLocaleString()}円
        {draft.storeName ? `（${draft.storeName}）` : ""}
      </div>
    );
  }

  // 種別に応じたカテゴリ候補だけを抽出
  const filteredCategories = categories.filter((c) => c.type === type);

  const handleConfirmClick = async () => {
    const selectedCat = categories.find((c) => c.id === categoryId);
    setBusy(true);
    try {
      await onConfirm(log.id, {
        type,
        dateString,
        amount: Math.round(Number(amount)),
        categoryId: type === "transfer" ? null : categoryId,
        categoryName: type === "transfer" ? null : selectedCat?.name || "",
        accountId,
        toAccountId: type === "transfer" ? toAccountId : null,
        storeName,
        memo,
        source: "chat",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelClick = async () => {
    setBusy(true);
    try {
      await onCancel(log.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card border-primary mt-2 shadow-sm">
      <div className="card-header bg-primary bg-opacity-10 py-1 px-3 d-flex justify-content-between align-items-center">
        <span className="small fw-semibold text-primary">登録内容の確認</span>
        <span className="badge text-bg-light border text-dark">
          {type === "expense" ? "支出" : type === "income" ? "収入" : "振替"}
        </span>
      </div>

      <div className="card-body p-2">
        <div className="row g-2 mb-2">
          <div className="col-4">
            <label className="form-label small mb-0 text-muted">種別</label>
            <select
              className="form-select form-select-sm"
              value={type}
              onChange={(e) => {
                const nextType = e.target.value;
                setType(nextType);
                if (nextType !== "transfer") {
                  const firstCat = categories.find((c) => c.type === nextType);
                  setCategoryId(firstCat?.id || "");
                }
              }}
              disabled={busy}
            >
              <option value="expense">支出</option>
              <option value="income">収入</option>
              <option value="transfer">振替</option>
            </select>
          </div>

          <div className="col-4">
            <label className="form-label small mb-0 text-muted">日付</label>
            <input
              type="date"
              className="form-control form-control-sm"
              value={dateString}
              onChange={(e) => setDateString(e.target.value)}
              disabled={busy}
            />
          </div>

          <div className="col-4">
            <label className="form-label small mb-0 text-muted">金額</label>
            <input
              type="number"
              className="form-control form-control-sm text-end"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={busy}
            />
          </div>
        </div>

        <div className="row g-2 mb-2">
          {type !== "transfer" ? (
            <div className="col-6">
              <label className="form-label small mb-0 text-muted">カテゴリ</label>
              <select
                className="form-select form-select-sm"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                disabled={busy}
              >
                <option value="">選択</option>
                {filteredCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="col-6">
              <label className="form-label small mb-0 text-muted">振替先</label>
              <select
                className="form-select form-select-sm"
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                disabled={busy}
              >
                <option value="">選択</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="col-6">
            <label className="form-label small mb-0 text-muted">
              {type === "income" ? "入金先口座" : "支払元口座"}
            </label>
            <select
              className="form-select form-select-sm"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              disabled={busy}
            >
              <option value="">選択</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="row g-2 mb-2">
          <div className="col-6">
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="店名・取引先"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              disabled={busy}
            />
          </div>
          <div className="col-6">
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="メモ"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              disabled={busy}
            />
          </div>
        </div>

        <div className="d-flex justify-content-end gap-2">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={handleCancelClick}
            disabled={busy}
          >
            キャンセル
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleConfirmClick}
            disabled={busy}
          >
            {busy ? "登録中..." : "この内容で登録する"}
          </button>
        </div>
      </div>
    </div>
  );
}