// src/services/firebase.js
// Firebaseの各サービス（認証・データベース・Cloud Functions）を初期化して
// アプリ全体で使い回せるようにエクスポートするファイルです。

import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";

// .env.local から Vite 経由で環境変数を読み込みます。
// コード内に直接キーを書かないことで、環境ごとの切り替えや管理がしやすくなります。
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// 1. Firebaseアプリ本体を初期化
const app = initializeApp(firebaseConfig);

// 2. Authentication（ログイン管理）のインスタンスを取得
export const auth = getAuth(app);

// 3. Googleログイン用のプロバイダーを作成（第2回で使用）
export const googleProvider = new GoogleAuthProvider();

// 4. Cloud Firestore（データベース）のインスタンスを取得
export const db = getFirestore(app);

// 5. Cloud Functions v2 のインスタンスを取得
//    Firestoreと同じ東京リージョン（asia-northeast1）を指定しておくと通信が高速になります。
export const functions = getFunctions(app, "asia-northeast1");