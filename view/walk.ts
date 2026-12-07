import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

const STRIDES_PER_SECOND = 1.8;
const LEG_SWING = 0.5;
const KNEE_BEND = 0.7;
const ARM_SWING = 0.45;
const ARMS_DOWN = 1.25;
const HIP_BOB = 0.025;

/**
 * VRM の正規化ボーンを毎フレーム回して、手足を振る歩行モーションと待機姿勢をつくる。
 * モーションファイルを使わないので見た目は簡素だが、どの VRM にもそのまま当てられる。
 */
export class ProceduralWalk {
  private phase = 0;
  private readonly restHipsY: number;

  constructor(private readonly vrm: VRM) {
    this.restHipsY = this.bone("hips")?.position.y ?? 0;
  }

  /** `walking` が false のときは手足を待機姿勢に戻す。 */
  update(deltaSeconds: number, walking: boolean) {
    this.phase = walking ? this.phase + deltaSeconds * STRIDES_PER_SECOND * Math.PI * 2 : 0;
    const swing = walking ? Math.sin(this.phase) : 0;

    // 正規化ボーンは T ポーズ基準なので、腕を z 軸回りに下ろしてから x 軸回りに前後へ振る
    this.setRotation("leftUpperArm", swing * ARM_SWING, -ARMS_DOWN);
    this.setRotation("rightUpperArm", -swing * ARM_SWING, ARMS_DOWN);

    // 脚は x 軸の負方向が前。膝は後ろへ曲がる方向 (正) にだけ曲げる
    this.setRotation("leftUpperLeg", swing * LEG_SWING, 0);
    this.setRotation("rightUpperLeg", -swing * LEG_SWING, 0);
    this.setRotation("leftLowerLeg", Math.max(0, swing) * KNEE_BEND, 0);
    this.setRotation("rightLowerLeg", Math.max(0, -swing) * KNEE_BEND, 0);

    const hips = this.bone("hips");
    if (hips) hips.position.y = this.restHipsY + (walking ? Math.abs(Math.cos(this.phase)) * HIP_BOB : 0);
  }

  private bone(name: VRMHumanBoneName) {
    return this.vrm.humanoid.getNormalizedBoneNode(name);
  }

  private setRotation(name: VRMHumanBoneName, x: number, z: number) {
    const node = this.bone(name);
    if (node) node.rotation.set(x, 0, z);
  }
}
