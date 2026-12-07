export type GroundPoint = { x: number; z: number };

/** `show_avatar` の structuredContent。Worker とビューの両方が参照する。 */
export type AvatarPlacement = GroundPoint & {
  /** 移動前の位置。ある場合、ビューはここから (x, z) まで歩かせる */
  from?: GroundPoint;
  avatarUrl: string;
};

function isGroundPoint(value: unknown): value is GroundPoint {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.x === "number" && typeof candidate.z === "number";
}

export function isAvatarPlacement(value: unknown): value is AvatarPlacement {
  if (!isGroundPoint(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.avatarUrl === "string" && (candidate.from === undefined || isGroundPoint(candidate.from))
  );
}
