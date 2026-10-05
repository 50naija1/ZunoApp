// services/chat/idGenerator.ts
// Generates a unique client-side id for every optimistic message. Deliberately
// dependency-free (no `uuid` package) so this drops into the existing project
// without an extra install step. Collision risk is effectively zero for a
// single client sending messages one at a time.

export function genClientId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `temp_${Date.now()}_${rand}`;
}

export function isTempId(id?: string | null): boolean {
  return !!id && id.startsWith("temp_");
}