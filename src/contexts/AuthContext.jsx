// src/contexts/AuthContext.jsx
// 第2回で作成した認証Contextに、初回シードデータ自動投入（initializeUserData）を追加した版です。

import { createContext, useContext, useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { auth, googleProvider } from "../services/firebase";
import { initializeUserData } from "../services/seedService";

const AuthContext = createContext(null);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth は AuthProvider の内側で使用してください。");
  }
  return context;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // ログイン状態の変化を監視します
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      try {
        if (currentUser) {
          // ログイン済みの場合、初回ログインであれば標準カテゴリ・口座を自動作成します。
          await initializeUserData(currentUser);
        }
      } catch (err) {
        // ネットワークエラーやルール未反映時のエラーが画面を真っ白にしないようログ出力にとどめます。
        console.error("初期データの作成に失敗しました:", err);
      } finally {
        setUser(currentUser);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const loginWithEmail = (email, password) => {
    return signInWithEmailAndPassword(auth, email, password);
  };

  const registerWithEmail = async (email, password, displayName) => {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    if (displayName && displayName.trim() !== "") {
      await updateProfile(credential.user, {
        displayName: displayName.trim(),
      });
      setUser({ ...credential.user, displayName: displayName.trim() });
    }
    return credential;
  };

  const loginWithGoogle = () => {
    return signInWithPopup(auth, googleProvider);
  };

  const logout = () => {
    return signOut(auth);
  };

  const value = {
    user,
    loading,
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {loading ? (
        <div className="min-vh-100 d-flex justify-content-center align-items-center bg-light">
          <div className="text-center">
            <div className="spinner-border text-primary mb-2" role="status">
              <span className="visually-hidden">読み込み中...</span>
            </div>
            <div className="text-muted small">認証状態を確認しています...</div>
          </div>
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}