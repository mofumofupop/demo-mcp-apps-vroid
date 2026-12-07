# MCP Apps × VRoid PoC Guide

Verify that a VRM avatar rendered with Three.js can run inside an MCP Apps view in ChatGPT and Claude, served from an MCP server on Cloudflare Workers.

## Scope

- One tool `show_avatar` that opens a view and places the avatar at `(x, z)` on the ground (default spawn: `(0, 0)`)
- No movement, animation, multi-user, or AI conversation
- Model: `AvatarSample_H-lite.vrm` (already in this folder, ~18.9 MB)

## What to confirm

| # | Check | Claude (web/desktop) | ChatGPT (web) |
|---|---|---|---|
| 1 | Connector can be added and `show_avatar` is called | | |
| 2 | View renders (iframe appears) | | |
| 3 | WebGL works and the VRM loads from the Worker | | |
| 4 | Calling again with other `x`/`z` moves the avatar | | |
| 5 | Display modes: inline / fullscreen | | |
| 6 | Mobile app renders the view | | |

## Architecture

```
Claude / ChatGPT ──MCP (Streamable HTTP)──▶ Worker /mcp
        │                                     ├─ tool: show_avatar
        │                                     └─ resource: ui://vroid-demo/view (single-file HTML)
        └─ sandboxed iframe (view) ──fetch──▶ Worker static assets /avatar.vrm
```

- Three.js and `@pixiv/three-vrm` are bundled into the view HTML (no CDN, so only the Worker origin needs to be allowed by CSP)
- The VRM is too large to inline, so the view fetches it from Workers static assets (per-file limit is 25 MiB)

## Project layout

```
mcp-apps-vroid-demo/
├─ public/              # Workers static assets
│  ├─ avatar.vrm        # renamed from AvatarSample_H-lite.vrm
│  └─ _headers          # CORS for the sandboxed iframe
├─ view/
│  ├─ index.html
│  └─ main.ts
├─ src/
│  └─ index.ts          # Worker + MCP server
├─ vite.config.ts
├─ wrangler.jsonc
└─ package.json
```

## Steps

### 1. Initialize

```sh
npm init -y
npm i agents @modelcontextprotocol/server @modelcontextprotocol/ext-apps zod three @pixiv/three-vrm
npm i -D wrangler vite vite-plugin-singlefile typescript @types/three
mkdir public view src
mv AvatarSample_H-lite.vrm public/avatar.vrm
```

> Version pairing matters. `agents` requires an exact `@modelcontextprotocol/server` (v2) version, and `@modelcontextprotocol/ext-apps` v2 pairs with the v2 server. Check the versions listed in the Cloudflare Agents docs (Handler API) and pin them.

### 2. Static asset CORS

`public/_headers`:

```
/avatar.vrm
  Access-Control-Allow-Origin: *
```

The view runs on a host-owned sandbox origin (e.g. `*.claudemcpcontent.com` on Claude), so the VRM fetch is cross-origin.

### 3. View

`view/index.html`:

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body { margin: 0; height: 100%; }
      canvas { display: block; width: 100%; height: 420px; }
      #status { position: absolute; top: 8px; left: 8px; font: 12px system-ui; }
    </style>
  </head>
  <body>
    <div id="status">Loading…</div>
    <script type="module" src="./main.ts"></script>
  </body>
</html>
```

`view/main.ts`:

```ts
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { App } from "@modelcontextprotocol/ext-apps";

const ASSET_ORIGIN = import.meta.env.VITE_ASSET_ORIGIN as string; // e.g. https://mcp-apps-vroid-demo.<subdomain>.workers.dev
const status = document.getElementById("status")!;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(window.devicePixelRatio);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(0, 1.4, 4);
camera.lookAt(0, 1, 0);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.5));
scene.add(new THREE.GridHelper(10, 10));

function resize() {
  const w = renderer.domElement.clientWidth;
  const h = renderer.domElement.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

let vrm: VRM | undefined;
let target = { x: 0, z: 0 };

const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));
loader.load(
  `${ASSET_ORIGIN}/avatar.vrm`,
  (gltf) => {
    vrm = gltf.userData.vrm as VRM;
    VRMUtils.rotateVRM0(vrm);
    scene.add(vrm.scene);
    vrm.scene.position.set(target.x, 0, target.z);
    status.textContent = `(${target.x}, ${target.z})`;
  },
  (e) => { if (e.total) status.textContent = `Loading ${Math.round((e.loaded / e.total) * 100)}%`; },
  (err) => { status.textContent = `Load failed: ${String(err)}`; },
);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  vrm?.update(clock.getDelta());
  renderer.render(scene, camera);
});

const app = new App({ name: "VRoid Demo View", version: "0.1.0" });
app.ontoolresult = ({ structuredContent }) => {
  const sc = structuredContent as { x?: number; z?: number } | undefined;
  target = { x: sc?.x ?? 0, z: sc?.z ?? 0 };
  vrm?.scene.position.set(target.x, 0, target.z);
  status.textContent = `(${target.x}, ${target.z})`;
};
await app.connect();
```

`vite.config.ts`:

```ts
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: "view",
  plugins: [viteSingleFile()],
  build: { outDir: "../dist-view", emptyOutDir: true },
});
```

### 4. Worker + MCP server

`wrangler.jsonc`:

```jsonc
{
  "name": "mcp-apps-vroid-demo",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "assets": { "directory": "./public" },
  "rules": [{ "type": "Text", "globs": ["**/*.html"], "fallthrough": true }]
}
```

Requests matching a file in `public/` are served as assets; everything else (`/mcp`) reaches the Worker.

`src/index.ts`:

```ts
import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import viewHtml from "../dist-view/index.html";

const VIEW_URI = "ui://vroid-demo/view";
const ASSET_ORIGIN = "https://mcp-apps-vroid-demo.<subdomain>.workers.dev";

function buildServer() {
  const server = new McpServer({ name: "vroid-demo", version: "0.1.0" });

  registerAppTool(
    server,
    "show_avatar",
    {
      title: "Show avatar",
      description: "Show the VRoid avatar standing at (x, z) on the ground. Spawn point is (0, 0).",
      inputSchema: z.object({
        x: z.number().min(-5).max(5).default(0),
        z: z.number().min(-5).max(5).default(0),
      }),
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ x, z: zPos }) => ({
      content: [{ type: "text", text: `Avatar placed at (${x}, ${zPos}).` }],
      structuredContent: { x, z: zPos },
    }),
  );

  registerAppResource(server, "VRoid view", VIEW_URI, { description: "3D view of the avatar" }, async () => ({
    contents: [{
      uri: VIEW_URI,
      mimeType: RESOURCE_MIME_TYPE,
      text: viewHtml,
      _meta: { ui: { csp: { connectDomains: [ASSET_ORIGIN] } } },
    }],
  }));

  return server;
}

const handler = createMcpHandler(buildServer);

export default {
  fetch(request: Request, env: unknown, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") return handler(request, env, ctx);
    return new Response("Not found", { status: 404 });
  },
};
```

> `inputSchema` format and handler options differ between MCP SDK v1 and v2. If types don't line up, follow the ext-apps and Cloudflare Handler API docs for the versions you pinned. Do not `export default` the handler directly (Wrangler treats a default-exported function as a `WorkerEntrypoint`).

Add a module declaration for the HTML import (`src/env.d.ts`):

```ts
declare module "*.html" {
  const html: string;
  export default html;
}
```

### 5. Build and deploy

```sh
# First deploy to learn the workers.dev URL, then set ASSET_ORIGIN in both files
VITE_ASSET_ORIGIN=https://mcp-apps-vroid-demo.<subdomain>.workers.dev npx vite build
npx wrangler deploy
```

Sanity checks (Git Bash):

```sh
URL=https://mcp-apps-vroid-demo.<subdomain>.workers.dev
curl -sS -X POST $URL/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'          # show_avatar has _meta.ui.resourceUri
curl -sS -X POST $URL/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"resources/read","params":{"uri":"ui://vroid-demo/view"}}'  # mimeType text/html;profile=mcp-app
curl -sI $URL/avatar.vrm                                                    # 200 + Access-Control-Allow-Origin
```

Local iteration before touching real hosts: use MCPJam or the ext-apps `basic-host` example against `npx wrangler dev`.

### 6. Test in Claude

1. Settings → Connectors → Add custom connector → `https://…workers.dev/mcp` (Free plan allows one custom connector)
2. New chat, enable the connector, ask: "Show the avatar" → allow the app (Allow / Always allow)
3. Ask: "Move the avatar to x=2, z=-1"
4. If the frame is blank: open developer tools and look for CSP violations or VRM fetch errors

### 7. Test in ChatGPT

1. Settings → Apps → Advanced settings → enable Developer mode
2. Create app → MCP server URL `https://…workers.dev/mcp`, no auth
3. New chat, select the app, run the same prompts as Claude
4. Note: plan availability differs between OpenAI docs (Plus/Pro vs Business/Enterprise/Edu). Record which plan was used

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Tool runs, no view | Missing `_meta.ui.resourceUri`, wrong MIME type, or host does not render MCP Apps |
| View blank, CSP error | Worker origin missing from `connectDomains` |
| VRM fetch blocked by CORS | `_headers` not deployed or path mismatch |
| Old view after redeploy | Host cached the resource; change `VIEW_URI` (e.g. `ui://vroid-demo/view-v2`) |
| Claude rejects `ui.domain` | Only set `ui.domain` if needed; Claude requires its hashed `*.claudemcpcontent.com` format |
| Avatar faces away | VRM 0.x orientation; `VRMUtils.rotateVRM0` handles it, remove if the model is VRM 1.0 |

## Notes

- The endpoint has no authentication. Keep the URL private and tear it down after testing
- Check the VRM's license before publishing anything that bundles it
- References: MCP Apps docs (apps.extensions.modelcontextprotocol.io), Claude MCP Apps docs (claude.com/docs/connectors/building/mcp-apps), Cloudflare Agents Handler API, `@pixiv/three-vrm`
