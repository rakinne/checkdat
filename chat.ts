// chat.ts
import { provisionUserToken } from "./server.ts";

// userToken comes from the server-side provisioning step in server.ts,
// which holds the app key. The client only ever sees this short-lived token.
const userToken = await provisionUserToken("user_007");

const res = await fetch("https://krava.io/api/platform/chat", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${userToken}`,
  },
  body: JSON.stringify({
    message: "Hello from my agent.",
    system: "You are a concise, helpful AI assistant.",
  }),
});

if (!res.ok) throw new Error(`Chat failed (${res.status})`);
if (!res.body) throw new Error("Streaming not supported");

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
    if (data === "[DONE]") break;
    const parsed = JSON.parse(data);
    if (parsed.text) process.stdout.write(parsed.text);
  }
}