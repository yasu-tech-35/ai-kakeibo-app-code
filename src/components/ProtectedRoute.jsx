// src/components/ProtectedRoute.jsx
// 未ログインのユーザーが保護されたページにアクセスしたとき、
// ログイン画面（/login）へ自動リダイレクトするコンポーネントです。

import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  // 念のため、認証確認中は画面遷移させずに何も描画しない（AuthProvider側でもガード済み）
  if (loading) {
    return null;
  }

  // 未ログイン（user が null）なら /login へ移動します。
  // replace を付けるとブラウザの「戻る」ボタンで保護ページに戻らなくなります。
  // state={{ from: location }} で、元々開きたかったURLを覚えておけます。
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // ログイン済みであれば、本来の画面（children）をそのまま表示します。
  return children;
}