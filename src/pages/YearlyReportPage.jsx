// src/pages/YearlyReportPage.jsx
// 年間12ヶ月の収支推移グラフ・カテゴリ別年間合計・AI年間総括診断を表示する画面です。

import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import { Bar } from "react-chartjs-2";

import { db } from "../services/firebase";
import { useAuth } from "../contexts/AuthContext";
import { requestYearlyReport } from "../services/aiService";

// Chart.js の棒グラフに必要な部品を登録
ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const VERDICT_META = {
  surplus: { label: "年間黒字", className: "text-bg-success" },
  deficit: { label: "年間赤字", className: "text-bg-danger" },
  even: { label: "収支トントン", className: "text-bg-secondary" },
};

export default function YearlyReportPage() {
  const { user } = useAuth();
  const currentYear = String(new Date().getFullYear());

  const [year, setYear] = useState(currentYear);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState({ text: "", variant: "" });

  // 選択できる年リスト（直近5年分）
  const yearOptions = useMemo(() => {
    const y = Number(currentYear);
    return [y, y - 1, y - 2, y - 3, y - 4].map(String);
  }, [currentYear]);

  // Firestoreキャッシュの読み込み
  const loadCachedReport = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    setMessage({ text: "", variant: "" });
    try {
      const snap = await getDoc(doc(db, "users", user.uid, "yearly_reports", year));
      setReport(snap.exists() ? { ...snap.data(), fromCache: true } : null);
    } catch (err) {
      console.error("年次レポート読込エラー:", err);
      setMessage({ text: "年次レポートの読み込みに失敗しました。", variant: "danger" });
    } finally {
      setLoading(false);
    }
  }, [user?.uid, year]);

  useEffect(() => {
    loadCachedReport();
  }, [loadCachedReport]);

  // 年次AI診断の生成・再生成
  const handleGenerate = async (forceRegenerate) => {
    setGenerating(true);
    setMessage({ text: "", variant: "" });
    try {
      const data = await requestYearlyReport(year, forceRegenerate);
      setReport(data);
      setMessage({
        text: forceRegenerate
          ? "最新データで年間AI診断を再生成しました。"
          : "年間AI診断レポートを生成しました。",
        variant: "success",
      });
    } catch (err) {
      console.error("年次AI診断エラー:", err);
      setMessage({
        text: err.message || "年間AI診断レポートの生成に失敗しました。",
        variant: "danger",
      });
    } finally {
      setGenerating(false);
    }
  };

  // 12ヶ月収支推移の棒グラフデータ
  const barChartData = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) =>
      String(i + 1).padStart(2, "0")
    );
    const mt = report?.monthlyTotals || {};

    return {
      labels: months.map((m) => `${Number(m)}月`),
      datasets: [
        {
          label: "収入",
          data: months.map((m) => Number(mt[m]?.income ?? 0)),
          backgroundColor: "rgba(25, 135, 84, 0.75)",
        },
        {
          label: "支出",
          data: months.map((m) => Number(mt[m]?.expense ?? 0)),
          backgroundColor: "rgba(220, 53, 69, 0.75)",
        },
      ],
    };
  }, [report]);

  const categoryRows = report
    ? Object.values(report.categoryTotals || {}).sort((a, b) => b.amount - a.amount)
    : [];

  const verdictBadge = report
    ? VERDICT_META[report.verdict] || VERDICT_META.even
    : null;

  return (
    <div>
      {/* ヘッダー */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-0">年次収支・AI診断</h2>
          <small className="text-muted">
            12ヶ月の収支推移とカテゴリ別の年間傾向を総括します
          </small>
        </div>

        <div className="d-flex align-items-center gap-2">
          <select
            className="form-select form-select-sm"
            style={{ width: "120px" }}
            value={year}
            onChange={(e) => setYear(e.target.value)}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}年
              </option>
            ))}
          </select>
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
              <strong>{year}年</strong> の年間AI診断レポートはまだ作成されていません。
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleGenerate(false)}
              disabled={generating}
            >
              {generating ? "Gemini AI が年間診断しています..." : "年間AI診断レポートを生成する"}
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
                  <div className="text-muted small">年間収入</div>
                  <div className="h5 fw-bold text-success mb-0">
                    +{Number(report.totalIncome ?? 0).toLocaleString()}円
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-body">
                  <div className="text-muted small">年間支出</div>
                  <div className="h5 fw-bold text-danger mb-0">
                    -{Number(report.totalExpense ?? 0).toLocaleString()}円
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-body">
                  <div className="text-muted small">年間収支差額</div>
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
                  <div className="text-muted small mb-1">年間判定・貯蓄率</div>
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

          {/* 12ヶ月収支推移グラフ */}
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold small">
              月別 収入・支出推移（{year}年）
            </div>
            <div className="card-body">
              <Bar
                data={barChartData}
                options={{
                  responsive: true,
                  plugins: {
                    legend: { position: "bottom" },
                  },
                }}
              />
            </div>
          </div>

          {/* AI年間総括カード */}
          <div className="card border-primary border-opacity-50 shadow-sm">
            <div className="card-header bg-primary bg-opacity-10 d-flex flex-wrap justify-content-between align-items-center gap-2">
              <span className="fw-semibold text-primary">AI年間総括診断</span>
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
                  <h3 className="h6 fw-semibold mb-2">年間トレンド・要因</h3>
                  <ul className="small mb-0">
                    {(report.aiDiagnosis?.factors || []).map((f, idx) => (
                      <li key={idx} className="mb-1">
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="col-12 col-md-6">
                  <h3 className="h6 fw-semibold mb-2">来年に向けた改善アクション</h3>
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

          {/* カテゴリ別年間合計テーブル */}
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold small">
              カテゴリ別 年間支出合計
            </div>
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0 small">
                <thead className="table-light">
                  <tr>
                    <th>カテゴリ</th>
                    <th className="text-end">年間合計額</th>
                    <th className="text-end">支出に占める割合</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryRows.length === 0 ? (
                    <tr>
                      <td colSpan="3" className="text-center py-4 text-muted">
                        支出データがありません。
                      </td>
                    </tr>
                  ) : (
                    categoryRows.map((row) => {
                      const ratio =
                        report.totalExpense > 0
                          ? ((row.amount / report.totalExpense) * 100).toFixed(1)
                          : "0.0";
                      return (
                        <tr key={row.name}>
                          <td className="fw-semibold">{row.name}</td>
                          <td className="text-end">
                            {Number(row.amount).toLocaleString()}円
                          </td>
                          <td className="text-end">{ratio}%</td>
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
    </div>
  );
}