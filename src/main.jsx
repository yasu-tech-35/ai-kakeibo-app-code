// src/main.jsx
// ReactアプリをブラウザのHTML（index.htmlの#root）に描画する入口ファイルです。

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// Bootstrap 5 のスタイルシート（CSS）を読み込みます。
// これを書いておくと、button や card などのクラス名が使えるようになります。
import "bootstrap/dist/css/bootstrap.min.css";

// Bootstrap のJavaScript（ハンバーガーメニューやタブ切り替え等）も読み込みます。
import "bootstrap/dist/js/bootstrap.bundle.min.js";

import App from "./App.jsx";

// index.html にある id="root" の要素を探し、その中に App コンポーネントを描画します。
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);