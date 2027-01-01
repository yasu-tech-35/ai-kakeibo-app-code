// src/utils/csvUtil.js
// 取引履歴を Excel で文字化けしない BOM付きUTF-8 の CSV ファイルとして出力するユーティリティです。

import { formatDateToInput } from "./dateUtil";

// CSVの1セルを安全にエスケープする関数
// カンマ・改行・ダブルクォートが含まれていても列が崩れないようにします。
function escapeCsvCell(value) {
  const str = String(value ?? "");
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

// 取引種別の英語コードを日本語ラベルに変換
const TYPE_LABELS = {
  expense: "支出",
  income: "収入",
  transfer: "振替",
};

// 入力元の英語コードを日本語ラベルに変換
const SOURCE_LABELS = {
  manual: "手動",
  ocr: "レシートOCR",
  chat: "チャット",
};

/**
 * 取引配列をCSVファイルとしてブラウザからダウンロードします。
 *
 * @param {Array} transactions - 出力対象の取引データ配列
 * @param {Map<string, string>} accountNameMap - 口座ID → 口座名 のマップ
 * @param {string} filename - 保存ファイル名（例: "kakeibo_2026-12.csv"）
 */
export function exportTransactionsToCsv(transactions, accountNameMap, filename = "transactions.csv") {
  // ヘッダー行
  const headers = [
    "日付",
    "種別",
    "カテゴリ",
    "店名・取引先",
    "金額",
    "口座",
    "振替先",
    "メモ",
    "入力元",
  ];

  // 各データ行を作成
  const rows = transactions.map((tx) => {
    const accountName = accountNameMap.get(tx.accountId) || "";
    const toAccountName = tx.toAccountId ? accountNameMap.get(tx.toAccountId) || "" : "";

    return [
      formatDateToInput(tx.date),
      TYPE_LABELS[tx.type] || tx.type,
      tx.categoryName || "",
      tx.storeName || "",
      tx.amount ?? 0,
      accountName,
      toAccountName,
      tx.memo || "",
      SOURCE_LABELS[tx.source] || tx.source || "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  // 先頭に UTF-8 の BOM（\uFEFF）を付けることで Excel での文字化けを防ぎます
  const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");

  // Blob（ファイルデータ）を生成し、見えないリンクをクリックしてダウンロードさせます
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // 使い終わった一時URLを解放してメモリを節約します
  URL.revokeObjectURL(url);
}