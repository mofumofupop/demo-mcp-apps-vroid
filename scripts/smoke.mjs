// 使い方: node scripts/smoke.mjs [ベース URL]  (省略時は wrangler dev の http://127.0.0.1:8787)
const baseUrl = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");

async function callMcp(id, method, params = {}) {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const body = await response.text();
  // SSE で返ってきた場合は data: 行の JSON を取り出す
  const json = body.startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data:"))?.slice(5);
  if (!response.ok || !json) throw new Error(`${method}: HTTP ${response.status} ${body.slice(0, 300)}`);
  const message = JSON.parse(json);
  if (message.error) throw new Error(`${method}: ${JSON.stringify(message.error)}`);
  return message.result;
}

function check(label, ok, detail = "") {
  console.log(`${ok ? "OK  " : "NG  "} ${label}${detail ? `  ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
}

const { tools } = await callMcp(1, "tools/list");
const showAvatar = tools.find((tool) => tool.name === "show_avatar");
const resourceUri = showAvatar?._meta?.ui?.resourceUri;
check("tools/list に show_avatar がある", Boolean(showAvatar));
check("show_avatar に _meta.ui.resourceUri がある", Boolean(resourceUri), resourceUri);

const { contents } = await callMcp(2, "resources/read", { uri: resourceUri });
const [view] = contents;
check("ビューの mimeType", view.mimeType === "text/html;profile=mcp-app", view.mimeType);
check("ビューの CSP connectDomains", Boolean(view._meta?.ui?.csp?.connectDomains?.length), JSON.stringify(view._meta?.ui?.csp));
check("ビューの HTML サイズ", view.text.length > 0, `${Math.round(view.text.length / 1024)} KiB`);

const result = await callMcp(3, "tools/call", { name: "show_avatar", arguments: { x: 2, z: -1 } });
check("tools/call の structuredContent", result.structuredContent?.x === 2, JSON.stringify(result.structuredContent));

const avatarResponse = await fetch(result.structuredContent.avatarUrl, { method: "HEAD" });
const allowOrigin = avatarResponse.headers.get("access-control-allow-origin");
check("avatar.vrm が 200", avatarResponse.ok, `HTTP ${avatarResponse.status}`);
check("avatar.vrm に CORS ヘッダー", allowOrigin === "*", String(allowOrigin));
