/** `show_avatar` の structuredContent。Worker とビューの両方が参照する。 */
export type AvatarPlacement = {
  x: number;
  z: number;
  avatarUrl: string;
};

export function isAvatarPlacement(value: unknown): value is AvatarPlacement {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.x === "number" && typeof candidate.z === "number" && typeof candidate.avatarUrl === "string"
  );
}
