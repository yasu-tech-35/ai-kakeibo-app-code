// src/pages/MonthlyReportPage.jsx
// 月次収支サマリー・カテゴリ別予算比・Gemini AI診断レポートを表示する画面です。

import { useCallback, useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../contexts/AuthContext";
import { requestMonthlyReport } from "../services/aiService";
import { getCurrentYearMonth } from "../utils/dateUtil";

// 収支判定バッジの見た目
const VERDICT_META = {
  surplus: { label: "黒字達成", className: "text-bg-success" },
  deficit: { label: "赤字注意", className: "text-bg-danger" },
  even: { label: "収支トントン", className: "text-bg-secondary" },
};

export default function MonthlyReportPage() {
  const { user } = useAuth();
  const [yearMonth, setYearMonth] = useState(getCurrentYearMonth());
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState({ text: "", variant: "" });

  // まずは Firestore のキャッシュだけを高速に読み込む（API課金なし）
  const loadCachedReport = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    setMessage({ text: "", variant: "" });
    try {
      const snap = await getDoc(doc(db, "users", user.uid, "monthly_reports", yearMonth));
      setReport(snap.exists() ? { ...snap.data(), fromCache: true } : null);
    } catch (err) {
      console.error("月次レポート読込エラー:", err);
      setMessage({ text: "月次レポートの読み込みに失敗しました。", variant: "danger" });
    } finally {
      setLoading(false);
    }
  }, [user?.uid, yearMonth]);

  useEffect(() => {
    loadCachedReport();
  }, [loadCachedReport]);

  // AI診断レポートの生成または再生成
  const handleGenerate = async (forceRegenerate) => {
    setGenerating(true);
    setMessage({ text: "", variant: "" });
    try {
      const data = await requestMonthlyReport(yearMonth, forceRegenerate);
      setReport(data);
      setMessage({
        text: forceRegenerate
          ? "最新データでAI診断レポートを再生成しました。"
          : "AI診断レポートを生成しました。",
        variant: "success",
      });
    } catch (err) {
      console.error("月次AI診断エラー:", err);
      setMessage({
        text: err.message || "AI診断レポートの生成に失敗しました。",
        variant: "danger",
      });
    } finally {
      setGenerating(false);
    }
  };

  const verdictBadge = report
    ? VERDICT_META[report.verdict] || VERDICT_META.even
    : null;

  const categoryRows = report
    ? Object.values(report.categoryTotals || {})
        .filter((c) => c.amount > 0 || c.budget > 0)
        .sort((a, b) => b.amount - a.amount)
    : [];

  return (
    <div>
      {/* ヘッダー */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-0">月次収支・AI診断</h2>
          <small className="text-muted">
            集計結果と予算比をもとに Gemini AI が振り返りと改善案を作成します
          </small>
        </div>

        <div className="d-flex align-items-center gap-2">
          <input
            type="month"
            className="form-control form-control-sm"
            style={{ width: "160px" }}
            value={yearMonth}
            onChange={(e) => setYearMonth(e.target.value)}
          />
          {report && (
            <button
              type="button"
              className="btn btn-outline-primary btn-sm text-nowrap"
              onClick={() => handleGenerate(true)}
              disabled={generating}
            >
              {generating ? "再診断中..." : "最新データで再診断"}
            </button>
          )}
        </div>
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

      {loading ? (
        <div className="text-center py-5 text-muted">
          <div className="spinner-border spinner-border-sm me-2" role="status"></div>
          読み込み中...
        </div>
      ) : !report ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center py-5">
            <p className="text-muted mb-3">
              <strong>{yearMonth}</strong> のAI診断レポートはまだ作成されていません。
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleGenerate(false)}
              disabled={generating}
            >
              {generating ? "Gemini AI が診断しています..." : "AI診断レポートを生成する"}
            </button>
          </div>
        </div>
      ) : (
        <div className="d-flex flex-column gap-3">
          {/* サマリーカード */}
          <div className="row g-3">
            <div className="col-6 col-lg-3">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-body">
                  <div className="text-muted small">収入合計</div>
                  <div className="h5 fw-bold text-success mb-0">
                    +{Number(report.totalIncome ?? 0).toLocaleString()}円
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-body">
                  <div className="text-muted small">支出合計</div>
                  <div className="h5 fw-bold text-danger mb-0">
                    -{Number(report.totalExpense ?? 0).toLocaleString()}円
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-body">
                  <div className="text-muted small">収支差額</div>
                  <div
                    className={`h5 fw-bold mb-0 ${
                      report.balance >= 0 ? "text-primary" : "text-danger"
                    }`}
                  >
                    {report.balance >= 0 ? "+" : ""}
                    {Number(report.balance ?? 0).toLocaleString()}円
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-body">
                  <div className="text-muted small mb-1">判定・貯蓄率</div>
                  <div className="d-flex align-items-center gap-2">
                    <span className={`badge ${verdictBadge.className}`}>
                      {verdictBadge.label}
                    </span>
                    <span className="fw-bold">{report.savingsRate ?? 0}%</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* AI診断カード */}
          <div className="card border-primary border-opacity-50 shadow-sm">
            <div className="card-header bg-primary bg-opacity-10 d-flex flex-wrap justify-content-between align-items-center gap-2">
              <span className="fw-semibold text-primary">AI診断コメント</span>
              <span className="small text-muted">
                {report.fromCache ? "保存済みキャッシュ表示" : "新規生成"} ／{" "}
                {report.aiDiagnosis?.generatedAt
                  ? new Date(report.aiDiagnosis.generatedAt).toLocaleString("ja-JP")
                  : ""}
              </span>
            </div>
            <div className="card-body">
              <p className="mb-3">{report.aiDiagnosis?.summary}</p>

              <div className="row g-3">
                <div className="col-12 col-md-6">
                  <h3 className="h6 fw-semibold mb-2">主な要因</h3>
                  <ul className="small mb-0">
                    {(report.aiDiagnosis?.factors || []).map((f, idx) => (
                      <li key={idx} className="mb-1">
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="col-12 col-md-6">
                  <h3 className="h6 fw-semibold mb-2">来月の改善アクション</h3>
                  <ol className="small mb-0">
                    {(report.aiDiagnosis?.actions || []).map((a, idx) => (
                      <li key={idx} className="mb-1">
                        {a}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          </div>

          {/* カテゴリ別支出・予算比 */}
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold small">
              カテゴリ別支出と予算比較
            </div>
            <div className="card-body">
              {categoryRows.length === 0 ? (
                <div className="text-muted small">集計対象の支出データがありません。</div>
              ) : (
                <div className="d-flex flex-column gap-3">
                  {categoryRows.map((row) => {
                    const rate =
                      row.budget > 0
                        ? Math.round((row.amount / row.budget) * 100)
                        : null;
                    const isOver = rate !== null && rate > 100;

                    return (
                      <div key={row.name}>
                        <div className="d-flex justify-content-between small mb-1">
                          <span className="fw-semibold">{row.name}</span>
                          <span>
                            <strong>{Number(row.amount).toLocaleString()}円</strong>
                            {row.budget > 0 && (
                              <span
                                className={`ms-2 ${
                                  isOver ? "text-danger fw-semibold" : "text-muted"
                                }`}
                              >
                                ／ 予算 {Number(row.budget).toLocaleString()}円（{rate}%）
                              </span>
                            )}
                          </span>
                        </div>
                        {row.budget > 0 && (
                          <div className="progress" style={{ height: "8px" }}>
                            <div
                              className={`progress-bar ${
                                isOver
                                  ? "bg-danger"
                                  : rate >= 80
                                  ? "bg-warning"
                                  : "bg-primary"
                              }`}
                              style={{ width: `${Math.min(rate, 100)}%` }}
                            ></div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}