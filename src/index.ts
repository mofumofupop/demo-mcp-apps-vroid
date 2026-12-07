import { createMcpHandler } from "agents/mcp/server";
import { McpServer, type McpRequestContext } from "@modelcontextprotocol/server";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import viewHtml from "../dist-view/index.html";
import type { AvatarPlacement } from "../shared/placement";

// ホストはこの URI でビューをキャッシュするので、ビューを変えたら末尾のバージョンを上げる
const VIEW_URI = "ui://vroid-demo/view-v1";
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
        "Show the VRoid avatar standing at (x, z) on the ground in a 3D view. The spawn point is (0, 0). Call again with other coordinates to move it.",
      inputSchema: z.object({
        x: z.number().min(-5).max(5).default(0).describe("Left/right position in meters"),
        z: z.number().min(-5).max(5).default(0).describe("Front/back position in meters (positive is toward the camera)"),
      }),
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ x, z: zPos }) => {
      const placement: AvatarPlacement = { x, z: zPos, avatarUrl: `${workerOrigin}${AVATAR_PATH}` };
      return {
        content: [{ type: "text", text: `Avatar placed at (${x}, ${zPos}).` }],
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

const mcpHandler = createMcpHandler(buildServer);

// ハンドラ関数を直接 default export すると、Wrangler が WorkerEntrypoint とみなしてしまうためオブジェクトで包む
export default {
  fetch(request, env, ctx) {
    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler;
