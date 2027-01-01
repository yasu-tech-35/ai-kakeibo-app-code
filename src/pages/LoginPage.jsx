// src/pages/LoginPage.jsx
// メール／パスワードでのログイン・新規登録、および Google ログインを行う画面です。

import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

// Firebase Auth のエラーコードを日本語メッセージに変換するヘルパー関数
function getAuthErrorMessage(code) {
  switch (code) {
    case "auth/invalid-email":
      return "メールアドレスの形式が正しくありません。";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "メールアドレスまたはパスワードが正しくありません。";
    case "auth/email-already-in-use":
      return "このメールアドレスはすでに登録されています。";
    case "auth/weak-password":
      return "パスワードは6文字以上で入力してください。";
    case "auth/popup-closed-by-user":
      return "Googleログインのウィンドウが閉じられました。";
    default:
      return "認証に失敗しました。入力内容を確認して再度お試しください。";
  }
}

export default function LoginPage() {
  const { user, loginWithEmail, registerWithEmail, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // 元々アクセスしようとしていたページがあれば、ログイン後にそこへ戻す（なければ / ）
  const fromPath = location.state?.from?.pathname || "/";

  // 画面の状態管理
  const [mode, setMode] = useState("login"); // "login" または "signup"
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // すでにログイン済みであればダッシュボードへリダイレクトします。
  if (user) {
    return <Navigate to={fromPath} replace />;
  }

  // フォーム送信時（ログイン または 新規登録）の処理
  const handleSubmit = async (e) => {
    e.preventDefault(); // ブラウザ標準の画面リロードを防止
    setError("");
    setSubmitting(true);

    try {
      if (mode === "login") {
        await loginWithEmail(email, password);
      } else {
        await registerWithEmail(email, password, displayName);
      }
      navigate(fromPath, { replace: true });
    } catch (err) {
      console.error("Auth error:", err);
      setError(getAuthErrorMessage(err.code));
    } finally {
      setSubmitting(false);
    }
  };

  // Googleログインボタン押下時の処理
  const handleGoogleLogin = async () => {
    setError("");
    setSubmitting(true);
    try {
      await loginWithGoogle();
      navigate(fromPath, { replace: true });
    } catch (err) {
      console.error("Google Auth error:", err);
      setError(getAuthErrorMessage(err.code));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center bg-light p-3">
      <div className="card shadow-sm border-0 w-100" style={{ maxWidth: "420px" }}>
        <div className="card-header bg-primary text-white text-center py-3">
          <h1 className="h5 mb-0">AI家計簿・資産管理アプリ</h1>
          <small className="text-white-50">アカウント認証</small>
        </div>

        <div className="card-body p-4">
          {/* ログイン／新規登録の切り替えタブ */}
          <ul className="nav nav-pills nav-fill mb-4">
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link ${mode === "login" ? "active" : ""}`}
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
              >
                ログイン
              </button>
            </li>
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link ${mode === "signup" ? "active" : ""}`}
                onClick={() => {
                  setMode("signup");
                  setError("");
                }}
              >
                新規登録
              </button>
            </li>
          </ul>

          {/* エラーメッセージ表示 */}
          {error && (
            <div className="alert alert-danger py-2 small" role="alert">
              {error}
            </div>
          )}

          {/* 入力フォーム */}
          <form onSubmit={handleSubmit}>
            {/* 新規登録モードのときだけ表示名を入力 */}
            {mode === "signup" && (
              <div className="mb-3">
                <label className="form-label small fw-semibold">表示名</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="例：山田 太郎"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="mb-3">
              <label className="form-label small fw-semibold">メールアドレス</label>
              <input
                type="email"
                className="form-control"
                placeholder="example@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="mb-4">
              <label className="form-label small fw-semibold">パスワード</label>
              <input
                type="password"
                className="form-control"
                placeholder="6文字以上"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary w-100"
              disabled={submitting}
            >
              {submitting
                ? "処理中..."
                : mode === "login"
                ? "ログインする"
                : "アカウントを作成する"}
            </button>
          </form>

          <hr className="my-4" />

          {/* Googleログインボタン */}
          <button
            type="button"
            className="btn btn-outline-secondary w-100"
            onClick={handleGoogleLogin}
            disabled={submitting}
          >
            Google アカウントで続ける
          </button>
        </div>
      </div>
    </div>
  );
}