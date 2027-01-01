// src/pages/ChatPage.jsx
// 自然言語チャットによる記録・修正案内・集計照会を行う画面です。
// - Firestore の onSnapshot で会話履歴をリアルタイム表示
// - intent="register" のときは ConfirmDraftCard を表示し、承認後に登録

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../contexts/AuthContext";
import { addTransaction } from "../services/transactionService";
import { sendChatMessage } from "../services/aiService";
import ConfirmDraftCard from "../components/ConfirmDraftCard";

// すぐ試せる例文チップ
const SAMPLE_PROMPTS = [
  "昨日ランチで1,200円、財布で支払った",
  "今月の食費はいくら？",
  "給料が25万円、メイン銀行に振り込まれた",
  "食費を節約するコツを教えて",
];

export default function ChatPage() {
  const { user } = useAuth();
  const bottomRef = useRef(null);

  const [messages, setMessages] = useState([]);
  const [categories, setCategories] = useState([]);
  const [accounts, setAccounts] = useState([]);

  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState({ text: "", variant: "" });

  // カテゴリ・口座マスタを取得
  const loadMasters = useCallback(async () => {
    if (!user?.uid) return;
    try {
      const [catSnap, accSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, "users", user.uid, "categories"),
            where("isActive", "==", true),
            orderBy("sortOrder", "asc")
          )
        ),
        getDocs(collection(db, "users", user.uid, "accounts")),
      ]);
      setCategories(catSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setAccounts(accSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error("マスタ取得エラー:", err);
    }
  }, [user?.uid]);

  useEffect(() => {
    loadMasters();
  }, [loadMasters]);

  // 会話履歴（chat_logs）をリアルタイム購読
  useEffect(() => {
    if (!user?.uid) return;
    const chatCol = collection(db, "users", user.uid, "chat_logs");
    const q = query(chatCol, orderBy("createdAt", "asc"));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setMessages(list);
      },
      (err) => {
        console.error("チャット履歴購読エラー:", err);
      }
    );

    return () => unsubscribe();
  }, [user?.uid]);

  // 新しいメッセージが追加されたら自動で最下部へスクロール
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  // チャット送信処理
  const handleSend = async (e) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || sending) return;

    setSending(true);
    setNotice({ text: "", variant: "" });
    setInputText("");

    try {
      await sendChatMessage(text);
    } catch (err) {
      console.error("チャット送信エラー:", err);
      setInputText(text); // 失敗時は入力文字を戻して再送信しやすくする
      setNotice({
        text: err.message || "メッセージの送信に失敗しました。",
        variant: "danger",
      });
    } finally {
      setSending(false);
    }
  };

  // 確認カードの「この内容で登録する」押下時
  const handleConfirmDraft = async (logId, txPayload) => {
    setNotice({ text: "", variant: "" });
    try {
      // 1. transactions へ追加し、runTransaction で口座残高も更新
      await addTransaction(user.uid, txPayload);
      // 2. chat_logs のステータスを confirmed に更新
      await updateDoc(doc(db, "users", user.uid, "chat_logs", logId), {
        status: "confirmed",
      });
      setNotice({
        text: "取引を登録し、口座残高を反映しました。",
        variant: "success",
      });
    } catch (err) {
      console.error("チャット登録エラー:", err);
      setNotice({
        text: err.message || "取引の登録に失敗しました。",
        variant: "danger",
      });
    }
  };

  // 確認カードの「キャンセル」押下時
  const handleCancelDraft = async (logId) => {
    try {
      await updateDoc(doc(db, "users", user.uid, "chat_logs", logId), {
        status: "cancelled",
      });
    } catch (err) {
      console.error("キャンセル更新エラー:", err);
    }
  };

  return (
    <div className="d-flex flex-column" style={{ height: "calc(100vh - 140px)", minHeight: "520px" }}>
      {/* ヘッダー */}
      <div className="d-flex justify-content-between align-items-center mb-2">
        <div>
          <h2 className="h5 mb-0">チャット記録</h2>
          <small className="text-muted">
            自然な文章で「記録・照会・相談」ができます
          </small>
        </div>
        <Link to="/transactions" className="btn btn-outline-secondary btn-sm">
          取引履歴
        </Link>
      </div>

      {/* 通知アラート */}
      {notice.text && (
        <div
          className={`alert alert-${notice.variant} alert-dismissible fade show py-2 small mb-2`}
          role="alert"
        >
          {notice.text}
          <button
            type="button"
            className="btn-close btn-sm"
            aria-label="閉じる"
            onClick={() => setNotice({ text: "", variant: "" })}
          ></button>
        </div>
      )}

      {/* 会話エリア */}
      <div className="card border-0 shadow-sm flex-grow-1 overflow-auto mb-2">
        <div className="card-body d-flex flex-column gap-3">
          {messages.length === 0 ? (
            <div className="text-center text-muted my-auto py-4">
              <div className="mb-2 fw-semibold">まずは一言話しかけてみましょう</div>
              <div className="d-flex flex-wrap justify-content-center gap-2 mt-3">
                {SAMPLE_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="btn btn-outline-primary btn-sm rounded-pill"
                    onClick={() => setInputText(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === "user";

              return (
                <div
                  key={msg.id}
                  className={`d-flex flex-column ${
                    isUser ? "align-items-end" : "align-items-start"
                  }`}
                >
                  <div
                    className={`rounded-3 px-3 py-2 small shadow-sm ${
                      isUser ? "bg-primary text-white" : "bg-light border text-dark"
                    }`}
                    style={{ maxWidth: "88%", whiteSpace: "pre-wrap" }}
                  >
                    {msg.content}

                    {/* 意図が register の場合、確認カードを表示 */}
                    {!isUser && msg.intent === "register" && msg.draftTx && (
                      <ConfirmDraftCard
                        log={msg}
                        categories={categories}
                        accounts={accounts}
                        onConfirm={handleConfirmDraft}
                        onCancel={handleCancelDraft}
                      />
                    )}

                    {/* 意図が update の場合、取引履歴ページへのリンクを表示 */}
                    {!isUser && msg.intent === "update" && (
                      <div className="mt-2">
                        <Link
                          to="/transactions"
                          className="btn btn-outline-primary btn-sm py-0"
                        >
                          取引履歴を開いて修正する →
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* 下部入力フォーム */}
      <form onSubmit={handleSend} className="card border-0 shadow-sm">
        <div className="card-body p-2">
          <div className="input-group">
            <input
              type="text"
              className="form-control"
              placeholder="例：コンビニで380円、財布で支払った"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              disabled={sending}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={sending || !inputText.trim()}
            >
              {sending ? "解析中..." : "送信"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}