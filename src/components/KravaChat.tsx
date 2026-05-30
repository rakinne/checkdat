import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { streamKravaChat } from "@/lib/kravaChatStream";

interface Message {
  role: "user" | "assistant";
  text: string;
}

export function KravaChat({
  kravaToken,
  onTokenRefresh,
}: {
  kravaToken: string;
  onTokenRefresh?: () => Promise<string | null>;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  // chatId lives in a ref so each send reads the latest without re-subscribing.
  const chatIdRef = useRef<string | null>(null);

  // Resume the user's most recent thread on mount (persist-per-user).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("chats")
        .select("chat_id")
        .eq("checkdat_id", user.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!cancelled && data?.chat_id) chatIdRef.current = data.chat_id;
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist the thread pointer (RLS-scoped to the current user). No message
  // bodies are stored — Krava holds the encrypted messages.
  async function persistChatId(chatId: string) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from("chats").upsert(
      {
        chat_id: chatId,
        checkdat_id: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "chat_id" },
    );
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setInput("");
    setSending(true);
    setMessages((m) => [
      ...m,
      { role: "user", text },
      { role: "assistant", text: "" },
    ]);

    try {
      for await (const ev of streamKravaChat({
        userToken: kravaToken,
        message: text,
        chatId: chatIdRef.current,
        onUnauthorized: onTokenRefresh,
      })) {
        if (ev.type === "chatId") {
          if (chatIdRef.current !== ev.value) {
            chatIdRef.current = ev.value;
            void persistChatId(ev.value);
          }
        } else {
          setMessages((m) => {
            const copy = m.slice();
            const last = copy[copy.length - 1];
            copy[copy.length - 1] = {
              role: "assistant",
              text: last.text + ev.value,
            };
            return copy;
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "chat failed";
      setMessages((m) => {
        const copy = m.slice();
        copy[copy.length - 1] = { role: "assistant", text: `⚠️ ${msg}` };
        return copy;
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ maxWidth: 640, margin: "4vh auto", fontFamily: "system-ui" }}>
      <div
        style={{
          minHeight: 320,
          border: "1px solid #ddd",
          borderRadius: 8,
          padding: 12,
          marginBottom: 8,
          whiteSpace: "pre-wrap",
        }}
      >
        {messages.length === 0 ? (
          <p style={{ color: "#888" }}>Ask anything to start a conversation.</p>
        ) : (
          messages.map((m, i) => (
            <p key={i}>
              <strong>{m.role === "user" ? "You" : "AI"}:</strong> {m.text}
            </p>
          ))
        )}
      </div>
      <form onSubmit={send} style={{ display: "flex", gap: 8 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything…"
          style={{ flex: 1, padding: 8 }}
        />
        <button type="submit" disabled={sending} style={{ padding: "8px 16px" }}>
          {sending ? "…" : "Send"}
        </button>
      </form>
    </div>
  );
}
