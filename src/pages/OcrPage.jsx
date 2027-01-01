// src/pages/OcrPage.jsx
// レシート画像の撮影・選択・リサイズ送信・AI解析結果の確認/編集・一括登録を行う画面です。

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../contexts/AuthContext";
import { addTransaction } from "../services/transactionService";
import { analyzeReceiptImage } from "../services/aiService";
import { resizeImageToBase64 } from "../utils/imageUtil";
import { getTodayDateString } from "../utils/dateUtil";

// 信頼度バッジの表示ラベルと色
const CONFIDENCE_META = {
  high: { label: "認識精度：高", className: "text-bg-success" },
  medium: { label: "認識精度：中（内容をご確認ください）", className: "text-bg-warning" },
  low: { label: "認識精度：低（修正を推奨します）", className: "text-bg-danger" },
};

// 一意の仮行ID（Reactのkey用）を作るヘルパー
function createRowKey() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function OcrPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  // マスタデータ（支出カテゴリ・口座）
  const [expenseCategories, setExpenseCategories] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [masterLoading, setMasterLoading] = useState(true);

  // 画像選択・リサイズ結果
  const [imagePayload, setImagePayload] = useState(null); // { imageBase64, mimeType, previewUrl, width, height }
  const [selectedFileName, setSelectedFileName] = useState("");

  // 解析状態・結果・編集フォーム
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [hasResult, setHasResult] = useState(false);
  const [confidence, setConfidence] = useState("medium");
  const [taxIncludedTotal, setTaxIncludedTotal] = useState(0);
  const [storeName, setStoreName] = useState("");
  const [dateString, setDateString] = useState(getTodayDateString());
  const [accountId, setAccountId] = useState("");
  const [items, setItems] = useState([]);

  // 保存状態・メッセージ
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState({ text: "", variant: "" });

  // カテゴリ・口座マスタを読み込む
  const loadMasters = useCallback(async () => {
    if (!user?.uid) return;
    setMasterLoading(true);
    try {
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

      const expCats = catSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((c) => c.type === "expense");
      const accList = accSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      setExpenseCategories(expCats);
      setAccounts(accList);
      // 初期の支払元口座を先頭の口座にセット
      if (accList.length > 0) {
        setAccountId((prev) => prev || accList[0].id);
      }
    } catch (err) {
      console.error("マスタ読み込みエラー:", err);
      setMessage({ text: "カテゴリ・口座の読み込みに失敗しました。", variant: "danger" });
    } finally {
      setMasterLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    loadMasters();
  }, [loadMasters]);

  // 明細行の合計金額を計算
  const itemsTotal = useMemo(() => {
    return items.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  }, [items]);

  // レシート税込合計と明細合計の差額
  const totalDiff = taxIncludedTotal - itemsTotal;

  // 画像ファイルが選択・撮影されたときの処理
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setMessage({ text: "", variant: "" });
    setHasResult(false);

    try {
      // 長辺1,280px以下・JPEG品質0.75にリサイズしてBase64化
      const resized = await resizeImageToBase64(file, 1280, 0.75);
      setImagePayload(resized);
      setSelectedFileName(file.name || "receipt.jpg");
    } catch (err) {
      console.error("画像処理エラー:", err);
      setImagePayload(null);
      setSelectedFileName("");
      setMessage({ text: err.message || "画像の読み込みに失敗しました。", variant: "danger" });
    }
  };

  // 「AI解析する」ボタン押下時の処理
  const handleAnalyze = async () => {
    if (!imagePayload?.imageBase64) return;

    setIsAnalyzing(true);
    setMessage({ text: "", variant: "" });

    try {
      const result = await analyzeReceiptImage({
        imageBase64: imagePayload.imageBase64,
        mimeType: imagePayload.mimeType,
      });

      setStoreName(result.storeName || "");
      setDateString(result.date || getTodayDateString());
      setTaxIncludedTotal(Number(result.taxIncludedTotal ?? 0));
      setConfidence(result.confidence || "medium");

      // 返却された明細を編集用配列に変換
      const fallbackCat = expenseCategories[0];
      const nextItems = (result.items || []).map((item) => {
        const matchedCat =
          expenseCategories.find((c) => c.id === item.categoryId) ||
          expenseCategories.find((c) => c.name === item.categoryName) ||
          fallbackCat;

        return {
          rowKey: createRowKey(),
          categoryId: matchedCat?.id || "",
          categoryName: matchedCat?.name || item.categoryName || "",
          amount: String(item.amount ?? 0),
          memo: item.memo || "",
        };
      });

      // 万が一 items が空だった場合は1行だけ空の編集行を用意する
      if (nextItems.length === 0) {
        nextItems.push({
          rowKey: createRowKey(),
          categoryId: fallbackCat?.id || "",
          categoryName: fallbackCat?.name || "",
          amount: String(result.taxIncludedTotal ?? 0),
          memo: "",
        });
      }

      setItems(nextItems);
      setHasResult(true);
      setMessage({
        text: "レシートの解析が完了しました。内容を確認・修正して「一括登録」を押してください。",
        variant: "info",
      });
    } catch (err) {
      console.error("analyzeReceipt 呼び出しエラー:", err);
      setMessage({
        text: err.message || "レシートの解析に失敗しました。画像を変更するか時間をおいて再試行してください。",
        variant: "danger",
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  // 明細行の項目を更新する
  const handleItemChange = (rowKey, field, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        if (field === "categoryId") {
          const cat = expenseCategories.find((c) => c.id === value);
          return {
            ...row,
            categoryId: value,
            categoryName: cat?.name || "",
          };
        }
        return { ...row, [field]: value };
      })
    );
  };

  // 明細行を追加する
  const handleAddRow = () => {
    const fallbackCat = expenseCategories[0];
    setItems((prev) => [
      ...prev,
      {
        rowKey: createRowKey(),
        categoryId: fallbackCat?.id || "",
        categoryName: fallbackCat?.name || "",
        amount: "0",
        memo: "",
      },
    ]);
  };

  // 明細行を削除する
  const handleRemoveRow = (rowKey) => {
    setItems((prev) => prev.filter((row) => row.rowKey !== rowKey));
  };

  // フォームをリセットして次のレシートを読み取れるようにする
  const handleReset = () => {
    setImagePayload(null);
    setSelectedFileName("");
    setHasResult(false);
    setItems([]);
    setStoreName("");
    setTaxIncludedTotal(0);
    setDateString(getTodayDateString());
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // 「一括登録」ボタン押下時の処理
  const handleSaveAll = async (e) => {
    e.preventDefault();
    setMessage({ text: "", variant: "" });

    if (!accountId) {
      setMessage({ text: "支払元口座を選択してください。", variant: "warning" });
      return;
    }

    // 金額1円以上の行だけを登録対象として検証
    const validItems = items.filter((row) => Number(row.amount) > 0);
    if (validItems.length === 0) {
      setMessage({ text: "金額が1円以上の明細を1行以上入力してください。", variant: "warning" });
      return;
    }

    const hasMissingCategory = validItems.some((row) => !row.categoryId);
    if (hasMissingCategory) {
      setMessage({ text: "すべての行でカテゴリを選択してください。", variant: "warning" });
      return;
    }

    setIsSaving(true);
    try {
      // 同じレシートから登録された明細を紐付けるための共通 groupId
      const groupId = createRowKey();

      // 残高更新の競合を避けるため、1件ずつ順番にトランザクション登録する
      for (const row of validItems) {
        await addTransaction(user.uid, {
          type: "expense",
          dateString,
          amount: Math.round(Number(row.amount)),
          categoryId: row.categoryId,
          categoryName: row.categoryName,
          accountId,
          toAccountId: null,
          storeName,
          memo: row.memo,
          source: "ocr",
          groupId,
        });
      }

      handleReset();
      setMessage({
        text: `${validItems.length}件の明細を登録し、口座残高を反映しました。`,
        variant: "success",
      });
    } catch (err) {
      console.error("一括登録エラー:", err);
      setMessage({
        text: err.message || "一括登録に失敗しました。",
        variant: "danger",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (masterLoading) {
    return (
      <div className="text-center py-5 text-muted">
        <div className="spinner-border spinner-border-sm me-2" role="status"></div>
        読み込み中...
      </div>
    );
  }

  const confidenceBadge = CONFIDENCE_META[confidence] || CONFIDENCE_META.medium;

  return (
    <div>
      {/* ヘッダー */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-0">レシートOCR登録</h2>
          <small className="text-muted">
            撮影したレシートを Gemini AI がカテゴリ単位に自動仕訳します
          </small>
        </div>
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm"
          onClick={() => navigate("/transactions")}
        >
          取引履歴を見る
        </button>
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

      {/* ステップ1：画像選択・プレビュー */}
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-header bg-white fw-semibold small">
          1. レシート画像を撮影・選択
        </div>
        <div className="card-body">
          <div className="mb-3">
            {/* capture="environment" によりスマホでは背面カメラが起動しやすくなります */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="form-control"
              onChange={handleFileChange}
              disabled={isAnalyzing || isSaving}
            />
            <div className="form-text">
              大きな画像は自動でリサイズ（長辺1,280px以下・JPEG）してから送信されます。
            </div>
          </div>

          {imagePayload && (
            <div className="row g-3 align-items-center">
              <div className="col-12 col-md-5 text-center">
                <img
                  src={imagePayload.previewUrl}
                  alt="レシートプレビュー"
                  className="img-fluid rounded border shadow-sm"
                  style={{ maxHeight: "320px", objectFit: "contain" }}
                />
                <div className="text-muted small mt-1">
                  {selectedFileName}（{imagePayload.width} × {imagePayload.height}px）
                </div>
              </div>
              <div className="col-12 col-md-7 d-flex flex-column gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleAnalyze}
                  disabled={isAnalyzing || isSaving}
                >
                  {isAnalyzing ? (
                    <>
                      <span
                        className="spinner-border spinner-border-sm me-2"
                        role="status"
                        aria-hidden="true"
                      ></span>
                      Gemini AI が解析しています...
                    </>
                  ) : (
                    "AIで解析する"
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={handleReset}
                  disabled={isAnalyzing || isSaving}
                >
                  別の画像を選び直す
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ステップ2：解析結果の確認・編集・一括登録 */}
      {hasResult && (
        <form onSubmit={handleSaveAll} className="card border-0 shadow-sm">
          <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span className="fw-semibold small">2. 解析結果の確認・修正</span>
            <span className={`badge ${confidenceBadge.className}`}>
              {confidenceBadge.label}
            </span>
          </div>

          <div className="card-body">
            {/* 共通ヘッダー項目（店名・日付・支払元口座） */}
            <div className="row g-2 mb-3">
              <div className="col-12 col-md-4">
                <label className="form-label small fw-semibold">店名</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="例: 〇〇スーパー"
                />
              </div>
              <div className="col-6 col-md-4">
                <label className="form-label small fw-semibold">日付</label>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  value={dateString}
                  onChange={(e) => setDateString(e.target.value)}
                  required
                />
              </div>
              <div className="col-6 col-md-4">
                <label className="form-label small fw-semibold">支払元口座</label>
                <select
                  className="form-select form-select-sm"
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

            {/* カテゴリ単位の明細編集テーブル */}
            <div className="table-responsive mb-3">
              <table className="table table-bordered align-middle mb-0 small">
                <thead className="table-light">
                  <tr>
                    <th style={{ minWidth: "130px" }}>カテゴリ</th>
                    <th style={{ minWidth: "110px" }}>金額（円）</th>
                    <th style={{ minWidth: "160px" }}>メモ（主な品目）</th>
                    <th className="text-center" style={{ width: "64px" }}>削除</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={row.rowKey}>
                      <td>
                        <select
                          className="form-select form-select-sm"
                          value={row.categoryId}
                          onChange={(e) =>
                            handleItemChange(row.rowKey, "categoryId", e.target.value)
                          }
                          required
                        >
                          <option value="">選択</option>
                          {expenseCategories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="number"
                          className="form-control form-control-sm text-end"
                          min="0"
                          step="1"
                          value={row.amount}
                          onChange={(e) =>
                            handleItemChange(row.rowKey, "amount", e.target.value)
                          }
                          required
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm"
                          value={row.memo}
                          onChange={(e) =>
                            handleItemChange(row.rowKey, "memo", e.target.value)
                          }
                          placeholder="品目メモ"
                        />
                      </td>
                      <td className="text-center">
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm py-0 px-2"
                          onClick={() => handleRemoveRow(row.rowKey)}
                          disabled={items.length <= 1}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 行追加と合計チェック */}
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <button
                type="button"
                className="btn btn-outline-primary btn-sm"
                onClick={handleAddRow}
              >
                ＋ カテゴリ行を追加
              </button>

              <div className="small text-end">
                <div>
                  明細合計：<strong className="fs-6">{itemsTotal.toLocaleString()}円</strong>
                </div>
                <div className="text-muted">
                  レシート税込合計：{taxIncludedTotal.toLocaleString()}円
                  {totalDiff !== 0 && (
                    <span className="text-danger ms-2 fw-semibold">
                      （差額 {totalDiff > 0 ? "+" : ""}
                      {totalDiff.toLocaleString()}円）
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* 登録ボタン */}
            <div className="d-flex justify-content-end gap-2">
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={handleReset}
                disabled={isSaving}
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSaving}
              >
                {isSaving ? "登録中..." : `${items.length}件を一括登録する`}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}