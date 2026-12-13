// Role-based access control. A principal maps to one of three roles, enforced
// on the control plane (admin) and audit visibility (admin sees all, others see
// their own). Viewer is the default.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export type Role = "admin" | "operator" | "viewer";

const ROLE_ORDER: Record<Role, number> = { viewer: 0, operator: 1, admin: 2 };

export function loadRoles(): Record<string, Role> {
  const file = resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "roles.json");
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, Role>;
  } catch {
    return {};
  }
}

export function roleOf(principal: string): Role {
  return loadRoles()[principal] ?? "viewer";
}

export function can(role: Role, required: Role): boolean {
  return ROLE_ORDER[role] >= ROLE_ORDER[required];
}
