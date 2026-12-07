import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { isAvatarPlacement, type AvatarPlacement } from "../shared/placement";

const statusLabel = document.getElementById("status")!;
const displayModeButton = document.getElementById("display-mode") as HTMLButtonElement;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(window.devicePixelRatio);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(0, 2.2, 9);
camera.lookAt(0, 0.9, 0);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(1, 2, 3);
scene.add(sun);
scene.add(new THREE.GridHelper(10, 10));

function fitRendererToCanvas() {
  const { clientWidth: width, clientHeight: height } = renderer.domElement;
  if (width === 0 || height === 0) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
new ResizeObserver(fitRendererToCanvas).observe(renderer.domElement);

let vrm: VRM | undefined;
let loadedAvatarUrl: string | undefined;
let placement: AvatarPlacement | undefined;

function showPlacement() {
  if (!vrm || !placement) return;
  vrm.scene.position.set(placement.x, 0, placement.z);
  statusLabel.textContent = `(${placement.x}, ${placement.z})`;
}

async function loadAvatar(avatarUrl: string) {
  loadedAvatarUrl = avatarUrl;
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  try {
    const gltf = await loader.loadAsync(avatarUrl, (event) => {
      if (event.total) statusLabel.textContent = `読み込み中 ${Math.round((event.loaded / event.total) * 100)}%`;
    });
    const loaded = gltf.userData.vrm as VRM;
    // VRM 0.x は -Z を向いているので、カメラ側(+Z)へ回す。VRM 1.0 では何もしない
    VRMUtils.rotateVRM0(loaded);
    vrm?.scene.removeFromParent();
    vrm = loaded;
    scene.add(vrm.scene);
    showPlacement();
  } catch (error) {
    loadedAvatarUrl = undefined;
    statusLabel.textContent = `読み込み失敗: ${String(error)}`;
  }
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  vrm?.update(clock.getDelta());
  renderer.render(scene, camera);
});

const app = new App({ name: "VRoid Demo View", version: "0.1.0" });

app.ontoolresult = ({ structuredContent }) => {
  if (!isAvatarPlacement(structuredContent)) {
    statusLabel.textContent = "ツールの結果に座標がありません";
    return;
  }
  placement = structuredContent;
  if (placement.avatarUrl !== loadedAvatarUrl) void loadAvatar(placement.avatarUrl);
  showPlacement();
};

function applyHostContext(context: McpUiHostContext | undefined) {
  if (!context) return;
  if (context.availableDisplayModes) {
    displayModeButton.hidden = !context.availableDisplayModes.includes("fullscreen");
  }
  if (context.displayMode) {
    const isFullscreen = context.displayMode === "fullscreen";
    document.body.classList.toggle("fullscreen", isFullscreen);
    displayModeButton.textContent = isFullscreen ? "元に戻す" : "全画面";
  }
}

app.onhostcontextchanged = (changed) => applyHostContext({ ...app.getHostContext(), ...changed });

displayModeButton.addEventListener("click", async () => {
  const isFullscreen = document.body.classList.contains("fullscreen");
  const result = await app.requestDisplayMode({ mode: isFullscreen ? "inline" : "fullscreen" });
  applyHostContext({ displayMode: result.mode });
});

await app.connect();
applyHostContext(app.getHostContext());
