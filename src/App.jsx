// src/App.jsx
// アプリ全体のルーティング（URLと表示するページの対応関係）を定義するファイルです。

import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import ProtectedRoute from "./components/ProtectedRoute";
import Layout from "./components/Layout";

// 各ページコンポーネントを読み込みます
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import OcrPage from "./pages/OcrPage";
import ChatPage from "./pages/ChatPage";
import TransactionsPage from "./pages/TransactionsPage";
import AssetsPage from "./pages/AssetsPage";
import MonthlyReportPage from "./pages/MonthlyReportPage";
import YearlyReportPage from "./pages/YearlyReportPage";
import SettingsPage from "./pages/SettingsPage";

function App() {
  return (
    // AuthProvider でアプリ全体を包み、全ページでログイン情報を使えるようにします
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* ログイン画面（未ログインでもアクセス可能） */}
          <Route path="/login" element={<LoginPage />} />

          {/* ログイン必須エリア：ProtectedRoute で守り、共通 Layout の中に各ページを描画します */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<DashboardPage />} />
            <Route path="/ocr" element={<OcrPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/assets" element={<AssetsPage />} />
            <Route path="/reports/monthly" element={<MonthlyReportPage />} />
            <Route path="/reports/yearly" element={<YearlyReportPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>

          {/* 存在しないURLにアクセスされた場合はトップ（/）へリダイレクト */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;