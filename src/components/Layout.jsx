// src/components/Layout.jsx
// ログイン後の全画面で共通表示するレイアウトです。
// - PC（md以上）: 上部ヘッダー ＋ 左サイドバー
// - スマホ（md未満）: 上部ヘッダー ＋ 下部固定クイックバー

import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

// ナビゲーションメニューの定義（1か所にまとめて管理すると変更が楽です）
const NAV_ITEMS = [
  { to: "/", label: "ダッシュボード", shortLabel: "ホーム", icon: "🏠", end: true },
  { to: "/ocr", label: "レシートOCR", shortLabel: "OCR", icon: "📷" },
  { to: "/chat", label: "チャット記録", shortLabel: "チャット", icon: "💬" },
  { to: "/transactions", label: "取引履歴", shortLabel: "履歴", icon: "📒" },
  { to: "/assets", label: "資産管理", shortLabel: "資産", icon: "💰" },
  { to: "/reports/monthly", label: "月次AI診断", shortLabel: "月次", icon: "📊" },
  { to: "/reports/yearly", label: "年次AI診断", shortLabel: "年次", icon: "📈" },
  { to: "/settings", label: "設定", shortLabel: "設定", icon: "⚙️" },
];

// スマホ下部固定バーに表示する主要4項目
const MOBILE_QUICK_ITEMS = NAV_ITEMS.slice(0, 4);

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // ログアウトボタンが押されたときの処理
  const handleLogout = async () => {
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (err) {
      console.error("ログアウトに失敗しました:", err);
      alert("ログアウトに失敗しました。もう一度お試しください。");
    }
  };

  return (
    <div className="min-vh-100 d-flex flex-column bg-light">
      {/* 上部ナビゲーションバー（PC・スマホ共通） */}
      <header className="navbar navbar-expand-md navbar-dark bg-primary sticky-top shadow-sm">
        <div className="container-fluid">
          <NavLink className="navbar-brand fw-bold" to="/">
            AI家計簿
          </NavLink>

          {/* スマホ時のみ表示するハンバーガーメニューボタン */}
          <button
            className="navbar-toggler"
            type="button"
            data-bs-toggle="collapse"
            data-bs-target="#mobileNavMenu"
            aria-controls="mobileNavMenu"
            aria-expanded="false"
            aria-label="メニューを開く"
          >
            <span className="navbar-toggler-icon"></span>
          </button>

          {/* 右側のユーザー名＋ログアウトボタン（PC表示） */}
          <div className="d-none d-md-flex align-items-center gap-3 text-white">
            <span className="small">
              {user?.displayName || user?.email || "ユーザー"} さん
            </span>
            <button
              type="button"
              className="btn btn-outline-light btn-sm"
              onClick={handleLogout}
            >
              ログアウト
            </button>
          </div>

          {/* スマホ時ハンバーガーメニューの中身 */}
          <div className="collapse navbar-collapse d-md-none" id="mobileNavMenu">
            <ul className="navbar-nav mt-2">
              {NAV_ITEMS.map((item) => (
                <li className="nav-item" key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `nav-link ${isActive ? "active fw-bold" : ""}`
                    }
                  >
                    <span className="me-2">{item.icon}</span>
                    {item.label}
                  </NavLink>
                </li>
              ))}
              <li className="nav-item border-top border-light border-opacity-25 mt-2 pt-2">
                <div className="text-white-50 small px-2 mb-2">
                  {user?.displayName || user?.email}
                </div>
                <button
                  type="button"
                  className="btn btn-outline-light btn-sm w-100"
                  onClick={handleLogout}
                >
                  ログアウト
                </button>
              </li>
            </ul>
          </div>
        </div>
      </header>

      {/* 本体エリア（PCでは左サイドバー ＋ 右メイン画面） */}
      <div className="flex-grow-1 d-flex">
        {/* 左サイドバー（PC幅 md 以上のみ表示） */}
        <aside
          className="d-none d-md-block bg-white border-end p-3"
          style={{ width: "220px", flexShrink: 0 }}
        >
          <nav className="nav nav-pills flex-column gap-1">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `nav-link d-flex align-items-center gap-2 ${
                    isActive ? "active" : "text-dark"
                  }`
                }
              >
                <span>{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
        </aside>

        {/* 各ページのコンテンツがここに差し込まれます（Outlet） */}
        {/* スマホ下部バーと重ならないよう下部に余白（pb-5）を確保しています */}
        <main className="flex-grow-1 p-3 p-md-4 pb-5 pb-md-4">
          <div className="container-fluid px-0" style={{ maxWidth: "1100px" }}>
            <Outlet />
          </div>
        </main>
      </div>

      {/* スマホ専用の下部固定クイックバー（md 未満でのみ表示） */}
      <nav className="d-md-none fixed-bottom bg-white border-top shadow-sm">
        <div className="d-flex justify-content-around">
          {MOBILE_QUICK_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `text-decoration-none text-center py-2 flex-fill ${
                  isActive ? "text-primary fw-bold" : "text-muted"
                }`
              }
              style={{ fontSize: "0.75rem" }}
            >
              <div style={{ fontSize: "1.1rem" }}>{item.icon}</div>
              <div>{item.shortLabel}</div>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}