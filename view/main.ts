import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { isAvatarPlacement, type AvatarPlacement } from "../shared/placement";
import { ProceduralWalk } from "./walk";

const statusLabel = document.getElementById("status")!;
const displayModeButton = document.getElementById("display-mode") as HTMLButtonElement;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(window.devicePixelRatio);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(0, 3.5, 12);
camera.lookAt(0, 0.6, 0);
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

const WALK_SPEED_METERS_PER_SECOND = 1.2;
const TURN_RATE = 8;
const ARRIVAL_DISTANCE = 0.01;

// rotateVRM0 が vrm.scene.rotation を使うので、移動と向きはこの親グループに持たせる
const avatarRoot = new THREE.Group();
scene.add(avatarRoot);
const clock = new THREE.Clock();

let vrm: VRM | undefined;
let walk: ProceduralWalk | undefined;
let loadedAvatarUrl: string | undefined;
let destination: THREE.Vector3 | undefined;
// カメラ (+Z) を向くのが 0。歩いている間は進行方向、着いたらカメラ側へ戻す
let targetYaw = 0;

function receivePlacement(placement: AvatarPlacement) {
  const isFirstPlacement = destination === undefined;
  destination = new THREE.Vector3(placement.x, 0, placement.z);
  if (isFirstPlacement) {
    const start = placement.from ?? placement;
    avatarRoot.position.set(start.x, 0, start.z);
  }
  statusLabel.textContent = `(${placement.x}, ${placement.z})`;
}

function stepTowardDestination(deltaSeconds: number): boolean {
  if (!destination) return false;
  const remaining = destination.clone().sub(avatarRoot.position);
  const distance = remaining.length();
  const isWalking = distance > ARRIVAL_DISTANCE;
  if (isWalking) {
    const step = Math.min(distance, WALK_SPEED_METERS_PER_SECOND * deltaSeconds);
    avatarRoot.position.addScaledVector(remaining.normalize(), step);
    targetYaw = Math.atan2(remaining.x, remaining.z);
  } else {
    avatarRoot.position.copy(destination);
    targetYaw = 0;
  }
  avatarRoot.rotation.y = lerpAngle(avatarRoot.rotation.y, targetYaw, Math.min(1, TURN_RATE * deltaSeconds));
  return isWalking;
}

function lerpAngle(from: number, to: number, t: number) {
  const shortestDelta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + shortestDelta * t;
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
    walk = new ProceduralWalk(loaded);
    avatarRoot.add(vrm.scene);
    // 読み込みに時間がかかっても、表示された時点の時刻から歩き始める
    clock.getDelta();
  } catch (error) {
    loadedAvatarUrl = undefined;
    statusLabel.textContent = `読み込み失敗: ${String(error)}`;
  }
}

renderer.setAnimationLoop(() => {
  const deltaSeconds = clock.getDelta();
  if (vrm && walk) {
    walk.update(deltaSeconds, stepTowardDestination(deltaSeconds));
    vrm.update(deltaSeconds);
  }
  renderer.render(scene, camera);
});

const app = new App({ name: "VRoid Demo View", version: "0.1.0" });

function showAvatar(placement: unknown) {
  if (!isAvatarPlacement(placement)) {
    statusLabel.textContent = "ツールの結果に座標がありません";
    return;
  }
  receivePlacement(placement);
  if (placement.avatarUrl !== loadedAvatarUrl) void loadAvatar(placement.avatarUrl);
}

app.ontoolresult = ({ structuredContent }) => showAvatar(structuredContent);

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

const isEmbeddedInHost = window.parent !== window;
if (isEmbeddedInHost) {
  await app.connect();
  applyHostContext(app.getHostContext());
} else {
  showAvatar(readPlacementFromQuery());
}

/**
 * ホストなしでビューを直接開いたときの確認用。例:
 * `?avatarUrl=http://127.0.0.1:8787/avatar.vrm&from_x=-3&from_z=-2&x=2&z=1`
 */
function readPlacementFromQuery(): unknown {
  const params = new URLSearchParams(location.search);
  const numberParam = (name: string) => (params.has(name) ? Number(params.get(name)) : undefined);
  const fromX = numberParam("from_x");
  const fromZ = numberParam("from_z");
  return {
    x: numberParam("x") ?? 0,
    z: numberParam("z") ?? 0,
    from: fromX !== undefined && fromZ !== undefined ? { x: fromX, z: fromZ } : undefined,
    avatarUrl: params.get("avatarUrl") ?? "/avatar.vrm",
  };
}
