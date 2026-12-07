import { createMcpHandler } from "agents/mcp/server";
import { McpServer, type McpRequestContext } from "@modelcontextprotocol/server";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { z } from "zod";
import viewHtml from "../dist-view/index.html";
import type { AvatarPlacement } from "../shared/placement";

// ホストはこの URI でビューをキャッシュするので、ビューを変えたら末尾のバージョンを上げる
const VIEW_URI = "ui://vroid-demo/view-v2";
const AVATAR_PATH = "/avatar.vrm";

function buildServer({ requestInfo }: McpRequestContext): McpServer {
  // workers.dev でも wrangler dev でも同じコードで動くよう、配信元はリクエストから求める
  const workerOrigin = requestInfo ? new URL(requestInfo.url).origin : "";
  const server = new McpServer({ name: "vroid-demo", version: "0.1.0" });

  registerAppTool(
    server,
    "show_avatar",
    {
      title: "アバターを表示",
      description:
        "Show the VRoid avatar standing at (x, z) on the ground in a 3D view. The spawn point is (0, 0). " +
        "To move the avatar, call again with the new (x, z) and pass its last position as from_x/from_z; " +
        "the view then shows the avatar walking from there.",
      inputSchema: z.object({
        x: z.number().min(-5).max(5).default(0).describe("Left/right position in meters"),
        z: z.number().min(-5).max(5).default(0).describe("Front/back position in meters (positive is toward the camera)"),
        from_x: z.number().min(-5).max(5).optional().describe("x of the avatar's last position, when moving it"),
        from_z: z.number().min(-5).max(5).optional().describe("z of the avatar's last position, when moving it"),
      }),
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ x, z: zPos, from_x, from_z }) => {
      const from = from_x !== undefined && from_z !== undefined ? { x: from_x, z: from_z } : undefined;
      const placement: AvatarPlacement = { x, z: zPos, from, avatarUrl: `${workerOrigin}${AVATAR_PATH}` };
      const text = from
        ? `Avatar walked from (${from.x}, ${from.z}) to (${x}, ${zPos}).`
        : `Avatar placed at (${x}, ${zPos}).`;
      return {
        content: [{ type: "text", text }],
        structuredContent: placement,
      };
    },
  );

  registerAppResource(server, "VRoid view", VIEW_URI, { description: "3D view of the VRoid avatar" }, async () => ({
    contents: [
      {
        uri: VIEW_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: viewHtml,
        _meta: { ui: { csp: { connectDomains: [workerOrigin] } } },
      },
    ],
  }));

  return server;
}

// CORS、Host/Origin の検証、/mcp 以外のパスの拒否はこのハンドラが行う
const mcpHandler = createMcpHandler(buildServer);

const app = new Hono<{ Bindings: Env }>();

app.use(logger());
app.get("/", (c) => c.text("mcp-apps-vroid-demo: MCP endpoint is /mcp"));
// Hono の executionCtx は型が Workers の ExecutionContext の一部だけを宣言しているが、実体は runtime が渡したものそのもの
app.all("/mcp", (c) => mcpHandler(c.req.raw, c.env, c.executionCtx as ExecutionContext));

export default app;
