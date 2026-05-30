// streamKravaChat — browser port of the SSE loop in chat.ts.
//
// Same wire parse as chat.ts:19-34 (`data: ` prefix, `[DONE]` sentinel,
// `parsed.text` deltas). Two additions over the Node script:
//   1. chatId threading — capture the chatId Krava assigns and send it on
//      follow-ups so the conversation continues the same thread.
//   2. 401 re-mint — the userToken is short-lived; on a 401 we re-mint once via
//      onUnauthorized() and retry, so chats survive token expiry mid-session.

const KRAVA_BASE_URL =
  import.meta.env.VITE_KRAVA_BASE_URL ?? "https://krava.io";

export interface StreamArgs {
  userToken: string;
  message: string;
  system?: string;
  /** Existing thread to continue. Omit/null to start a new thread. */
  chatId?: string | null;
  signal?: AbortSignal;
  /**
   * Called once on a 401 (token expired). Should re-mint and return a fresh
   * userToken, or null if re-auth failed. The stream retries once with it.
   */
  onUnauthorized?: () => Promise<string | null>;
}

export type StreamEvent =
  | { type: "text"; value: string }
  | { type: "chatId"; value: string };

export async function* streamKravaChat(
  args: StreamArgs,
): AsyncGenerator<StreamEvent> {
  const { message, system, chatId, signal, onUnauthorized } = args;

  const requestBody = JSON.stringify({
    message,
    ...(system ? { system } : {}),
    ...(chatId ? { chatId } : {}),
  });

  const send = (token: string) =>
    fetch(`${KRAVA_BASE_URL}/api/platform/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: requestBody,
      signal,
    });

  let res = await send(args.userToken);

  // Token expired → re-mint once and retry.
  if (res.status === 401 && onUnauthorized) {
    const fresh = await onUnauthorized();
    if (fresh) res = await send(fresh);
  }

  if (!res.ok) throw new Error(`Chat failed (${res.status})`);
  if (!res.body) throw new Error("Streaming not supported");

  // chatId may arrive as a response header on some deployments.
  // NOTE: exact field/header name is unconfirmed — capture common shapes and
  // verify against the live response (plan Step 1 / verification).
  const headerChatId =
    res.headers.get("x-chat-id") ?? res.headers.get("chat-id");
  if (headerChatId) yield { type: "chatId", value: headerChatId };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const data = line.slice(6).trim();
      if (data === "[DONE]") return;
      try {
        const parsed = JSON.parse(data) as {
          text?: string;
          chatId?: string;
          chat_id?: string;
          id?: string;
        };
        const cid = parsed.chatId ?? parsed.chat_id ?? parsed.id;
        if (typeof cid === "string") yield { type: "chatId", value: cid };
        if (parsed.text) yield { type: "text", value: parsed.text };
      } catch {
        // ignore non-JSON keepalive lines
      }
    }
  }
}
