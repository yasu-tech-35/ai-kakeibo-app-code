// src/pages/SettingsPage.jsx
// 基本設定・月間総予算・カテゴリマスタ・Gemini AI仕訳マイルールを管理する画面です。

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import {
  addCategory,
  fetchAllCategories,
  fetchUserSettings,
  toggleCategoryActive,
  updateAiCustomRules,
  updateBasicSettings,
  updateCategory,
} from "../services/settingsService";

export default function SettingsPage() {
  const { user } = useAuth();

  // 現在開いているタブ（"basic" | "categories" | "ai"）
  const [activeTab, setActiveTab] = useState("basic");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState({ text: "", variant: "" });

  // --- 基本設定のState ---
  const [displayName, setDisplayName] = useState("");
  const [monthlyBudget, setMonthlyBudget] = useState("0");
  const [savingBasic, setSavingBasic] = useState(false);

  // --- カテゴリ管理のState ---
  const [categories, setCategories] = useState([]);
  const [newCatName, setNewCatName] = useState("");
  const [newCatType, setNewCatType] = useState("expense");
  const [newCatColor, setNewCatColor] = useState("#0d6efd");
  const [newCatBudget, setNewCatBudget] = useState("0");
  const [newCatOrder, setNewCatOrder] = useState("100");
  const [savingCat, setSavingCat] = useState(false);

  // 編集中のカテゴリIDと入力値
  const [editingCatId, setEditingCatId] = useState(null);
  const [editCatForm, setEditCatForm] = useState({
    name: "",
    color: "#0d6efd",
    budget: "0",
    sortOrder: "100",
  });

  // --- AI仕訳マイルールのState ---
  const [aiRules, setAiRules] = useState([]);
  const [newRuleText, setNewRuleText] = useState("");
  const [savingRules, setSavingRules] = useState(false);

  // Firestoreから設定とカテゴリを読み込む
  const loadData = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const [settings, catList] = await Promise.all([
        fetchUserSettings(user.uid),
        fetchAllCategories(user.uid),
      ]);
      setDisplayName(settings.displayName || user.displayName || "");
      setMonthlyBudget(String(settings.monthlyBudget ?? 0));
      setAiRules(Array.isArray(settings.aiCustomRules) ? settings.aiCustomRules : []);
      setCategories(catList);
    } catch (err) {
      console.error("設定の読み込みエラー:", err);
      setMessage({ text: "設定データの読み込みに失敗しました。", variant: "danger" });
    } finally {
      setLoading(false);
    }
  }, [user?.uid, user?.displayName]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // 1. 基本・予算設定の保存
  const handleSaveBasic = async (e) => {
    e.preventDefault();
    setSavingBasic(true);
    setMessage({ text: "", variant: "" });
    try {
      await updateBasicSettings(user.uid, {
        displayName,
        monthlyBudget: Number(monthlyBudget),
      });
      setMessage({ text: "基本設定・月間総予算を保存しました。", variant: "success" });
    } catch (err) {
      console.error("基本設定保存エラー:", err);
      setMessage({ text: "基本設定の保存に失敗しました。", variant: "danger" });
    } finally {
      setSavingBasic(false);
    }
  };

  // 2. 新規カテゴリの追加
  const handleAddCategory = async (e) => {
    e.preventDefault();
    setSavingCat(true);
    setMessage({ text: "", variant: "" });
    try {
      await addCategory(user.uid, {
        name: newCatName,
        type: newCatType,
        color: newCatColor,
        budget: Number(newCatBudget),
        sortOrder: Number(newCatOrder),
      });
      setNewCatName("");
      setNewCatBudget("0");
      setNewCatOrder("100");
      await loadData();
      setMessage({ text: "新しいカテゴリを追加しました。", variant: "success" });
    } catch (err) {
      console.error("カテゴリ追加エラー:", err);
      setMessage({ text: err.message || "カテゴリの追加に失敗しました。", variant: "danger" });
    } finally {
      setSavingCat(false);
    }
  };

  // 既存カテゴリの編集モードを開始
  const startEditCategory = (cat) => {
    setEditingCatId(cat.id);
    setEditCatForm({
      name: cat.name || "",
      color: cat.color || "#0d6efd",
      budget: String(cat.budget ?? 0),
      sortOrder: String(cat.sortOrder ?? 100),
    });
  };

  // 既存カテゴリの編集内容を保存
  const handleSaveEditCategory = async (categoryId) => {
    setMessage({ text: "", variant: "" });
    try {
      await updateCategory(user.uid, categoryId, editCatForm);
      setEditingCatId(null);
      await loadData();
      setMessage({ text: "カテゴリを更新しました。", variant: "success" });
    } catch (err) {
      console.error("カテゴリ更新エラー:", err);
      setMessage({ text: err.message || "カテゴリの更新に失敗しました。", variant: "danger" });
    }
  };

  // カテゴリの有効／非表示（論理削除）を切り替え
  const handleToggleActive = async (cat) => {
    setMessage({ text: "", variant: "" });
    try {
      await toggleCategoryActive(user.uid, cat.id, !cat.isActive);
      await loadData();
      setMessage({
        text: `「${cat.name}」を${cat.isActive ? "非表示" : "有効"}に変更しました。`,
        variant: "success",
      });
    } catch (err) {
      console.error("状態切替エラー:", err);
      setMessage({ text: "カテゴリの状態変更に失敗しました。", variant: "danger" });
    }
  };

  // 3. AI仕訳マイルールの追加
  const handleAddRule = async (e) => {
    e.preventDefault();
    const trimmed = newRuleText.trim();
    if (!trimmed) return;
    if (aiRules.length >= 20) {
      setMessage({ text: "AI仕訳マイルールは最大20件まで登録できます。", variant: "warning" });
      return;
    }

    const nextRules = [...aiRules, trimmed];
    setSavingRules(true);
    setMessage({ text: "", variant: "" });
    try {
      await updateAiCustomRules(user.uid, nextRules);
      setAiRules(nextRules);
      setNewRuleText("");
      setMessage({ text: "AI仕訳マイルールを追加しました。", variant: "success" });
    } catch (err) {
      console.error("AIルール追加エラー:", err);
      setMessage({ text: "AI仕訳マイルールの保存に失敗しました。", variant: "danger" });
    } finally {
      setSavingRules(false);
    }
  };

  // AI仕訳マイルールの削除
  const handleDeleteRule = async (indexToRemove) => {
    const nextRules = aiRules.filter((_, idx) => idx !== indexToRemove);
    setSavingRules(true);
    setMessage({ text: "", variant: "" });
    try {
      await updateAiCustomRules(user.uid, nextRules);
      setAiRules(nextRules);
      setMessage({ text: "AI仕訳マイルールを削除しました。", variant: "success" });
    } catch (err) {
      console.error("AIルール削除エラー:", err);
      setMessage({ text: "AI仕訳マイルールの削除に失敗しました。", variant: "danger" });
    } finally {
      setSavingRules(false);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-5 text-muted">
        <div className="spinner-border spinner-border-sm me-2" role="status"></div>
        設定を読み込んでいます...
      </div>
    );
  }

  return (
    <div>
      <h2 className="h5 mb-3">マスタ・アプリ設定</h2>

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

      {/* タブナビゲーション */}
      <ul className="nav nav-tabs mb-3">
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "basic" ? "active fw-semibold" : ""}`}
            onClick={() => setActiveTab("basic")}
          >
            基本・予算
          </button>
        </li>
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "categories" ? "active fw-semibold" : ""}`}
            onClick={() => setActiveTab("categories")}
          >
            カテゴリ管理
          </button>
        </li>
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "ai" ? "active fw-semibold" : ""}`}
            onClick={() => setActiveTab("ai")}
          >
            AI仕訳ルール
          </button>
        </li>
      </ul>

      {/* タブ1：基本・予算設定 */}
      {activeTab === "basic" && (
        <div className="card border-0 shadow-sm">
          <div className="card-body">
            <form onSubmit={handleSaveBasic} style={{ maxWidth: "480px" }}>
              <div className="mb-3">
                <label className="form-label small fw-semibold">表示名</label>
                <input
                  type="text"
                  className="form-control"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>

              <div className="mb-3">
                <label className="form-label small fw-semibold">月間総予算（円）</label>
                <input
                  type="number"
                  className="form-control"
                  min="0"
                  step="1000"
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(e.target.value)}
                />
                <div className="form-text">
                  ダッシュボードの予算消化率や、第10回のAI月次診断の基準額として使われます。
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={savingBasic}
              >
                {savingBasic ? "保存中..." : "設定を保存する"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* タブ2：カテゴリ管理 */}
      {activeTab === "categories" && (
        <div className="d-flex flex-column gap-3">
          {/* 新規追加フォーム */}
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold small">
              新しいカテゴリを追加
            </div>
            <div className="card-body">
              <form onSubmit={handleAddCategory} className="row g-2 align-items-end">
                <div className="col-6 col-md-3">
                  <label className="form-label small mb-1">カテゴリ名</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="例: サブスク"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    required
                  />
                </div>
                <div className="col-6 col-md-2">
                  <label className="form-label small mb-1">種別</label>
                  <select
                    className="form-select form-select-sm"
                    value={newCatType}
                    onChange={(e) => setNewCatType(e.target.value)}
                  >
                    <option value="expense">支出</option>
                    <option value="income">収入</option>
                  </select>
                </div>
                <div className="col-4 col-md-2">
                  <label className="form-label small mb-1">月間予算（円）</label>
                  <input
                    type="number"
                    className="form-control form-control-sm"
                    min="0"
                    value={newCatBudget}
                    onChange={(e) => setNewCatBudget(e.target.value)}
                  />
                </div>
                <div className="col-4 col-md-2">
                  <label className="form-label small mb-1">表示順</label>
                  <input
                    type="number"
                    className="form-control form-control-sm"
                    value={newCatOrder}
                    onChange={(e) => setNewCatOrder(e.target.value)}
                  />
                </div>
                <div className="col-4 col-md-1">
                  <label className="form-label small mb-1">色</label>
                  <input
                    type="color"
                    className="form-control form-control-sm form-control-color w-100"
                    value={newCatColor}
                    onChange={(e) => setNewCatColor(e.target.value)}
                    title="グラフ用の色"
                  />
                </div>
                <div className="col-12 col-md-2">
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm w-100"
                    disabled={savingCat}
                  >
                    {savingCat ? "追加中..." : "追加"}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* 既存カテゴリ一覧 */}
          <div className="card border-0 shadow-sm">
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0 small">
                <thead className="table-light">
                  <tr>
                    <th>色</th>
                    <th>カテゴリ名</th>
                    <th>種別</th>
                    <th className="text-end">月間予算</th>
                    <th className="text-end">表示順</th>
                    <th>状態</th>
                    <th className="text-end">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((cat) => {
                    const isEditing = editingCatId === cat.id;

                    return (
                      <tr key={cat.id} className={!cat.isActive ? "table-secondary text-muted" : ""}>
                        <td>
                          {isEditing ? (
                            <input
                              type="color"
                              className="form-control form-control-sm form-control-color"
                              value={editCatForm.color}
                              onChange={(e) =>
                                setEditCatForm((prev) => ({ ...prev, color: e.target.value }))
                              }
                            />
                          ) : (
                            <span
                              className="d-inline-block rounded-circle border"
                              style={{
                                width: "16px",
                                height: "16px",
                                backgroundColor: cat.color || "#858796",
                              }}
                            ></span>
                          )}
                        </td>
                        <td>
                          {isEditing ? (
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={editCatForm.name}
                              onChange={(e) =>
                                setEditCatForm((prev) => ({ ...prev, name: e.target.value }))
                              }
                            />
                          ) : (
                            <span className="fw-semibold">{cat.name}</span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              cat.type === "income" ? "text-bg-success" : "text-bg-danger"
                            }`}
                          >
                            {cat.type === "income" ? "収入" : "支出"}
                          </span>
                        </td>
                        <td className="text-end">
                          {isEditing ? (
                            <input
                              type="number"
                              className="form-control form-control-sm text-end"
                              min="0"
                              value={editCatForm.budget}
                              onChange={(e) =>
                                setEditCatForm((prev) => ({ ...prev, budget: e.target.value }))
                              }
                            />
                          ) : (
                            `${Number(cat.budget ?? 0).toLocaleString()}円`
                          )}
                        </td>
                        <td className="text-end">
                          {isEditing ? (
                            <input
                              type="number"
                              className="form-control form-control-sm text-end"
                              value={editCatForm.sortOrder}
                              onChange={(e) =>
                                setEditCatForm((prev) => ({ ...prev, sortOrder: e.target.value }))
                              }
                            />
                          ) : (
                            cat.sortOrder ?? 100
                          )}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              cat.isActive ? "text-bg-primary" : "text-bg-secondary"
                            }`}
                          >
                            {cat.isActive ? "有効" : "非表示"}
                          </span>
                        </td>
                        <td className="text-end text-nowrap">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm py-0 px-2 me-1"
                                onClick={() => handleSaveEditCategory(cat.id)}
                              >
                                保存
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm py-0 px-2"
                                onClick={() => setEditingCatId(null)}
                              >
                                取消
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn btn-outline-primary btn-sm py-0 px-2 me-1"
                                onClick={() => startEditCategory(cat)}
                              >
                                編集
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm py-0 px-2"
                                onClick={() => handleToggleActive(cat)}
                              >
                                {cat.isActive ? "非表示" : "有効化"}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* タブ3：AI仕訳マイルール */}
      {activeTab === "ai" && (
        <div className="card border-0 shadow-sm">
          <div className="card-body">
            <p className="text-muted small mb-3">
              レシートOCR（第6回〜第7回）やチャット記録（第8回）で Gemini AI が自動仕訳するときに、
              ここで登録したマイルールが優先的に適用されます。
            </p>

            {/* ルール追加フォーム */}
            <form onSubmit={handleAddRule} className="input-group mb-3">
              <input
                type="text"
                className="form-control"
                placeholder="例：コンビニの買い物は原則「食費」にする"
                value={newRuleText}
                onChange={(e) => setNewRuleText(e.target.value)}
                disabled={savingRules}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={savingRules || !newRuleText.trim()}
              >
                追加
              </button>
            </form>

            {/* 登録済みルール一覧 */}
            {aiRules.length === 0 ? (
              <div className="text-center text-muted small py-4 border rounded bg-light">
                登録されているAI仕訳マイルールはまだありません。
              </div>
            ) : (
              <ul className="list-group">
                {aiRules.map((rule, index) => (
                  <li
                    key={`${index}-${rule}`}
                    className="list-group-item d-flex justify-content-between align-items-center"
                  >
                    <span className="small">{rule}</span>
                    <button
                      type="button"
                      className="btn btn-outline-danger btn-sm py-0 px-2"
                      onClick={() => handleDeleteRule(index)}
                      disabled={savingRules}
                    >
                      削除
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="text-muted small mt-2">
              登録数：{aiRules.length} / 20件
            </div>
          </div>
        </div>
      )}
    </div>
  );
}