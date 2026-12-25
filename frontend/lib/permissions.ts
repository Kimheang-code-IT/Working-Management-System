import type { PlatformRole, User, UserRole } from "@/lib/types"

/**
 * Single source of truth for who may do what.
 *
 * Both the mock API (lib/api/adapters/mock-adapter.ts) and the screens call
 * these functions, so a button is only enabled when the API would accept the
 * request. Every check returns `null` when allowed, or a user-facing reason.
 *
 * IMPORTANT: in the browser these checks are UX + a demo of the rules only.
 * Real enforcement must be repeated by the FastAPI dependencies on every
 * request (see docs/02-architecture/API_DESIGN.md › Administration API).
 */

export type Denial = string | null

type Actor = Pick<User, "id" | "role" | "platformRole" | "disabled">
type Target = Pick<User, "id" | "role" | "platformRole" | "disabled">

// ── Labels (shared by every screen) ────────────────────────────────────────

export const WORKSPACE_ROLE_LABEL: Record<UserRole, string> = {
  owner: "Owner",
  member: "Member",
  viewer: "Viewer",
}

export const PLATFORM_ROLE_LABEL: Record<PlatformRole, string> = {
  super_admin: "Super admin",
  admin: "Admin",
}

/** "Super admin" / "Admin" / "Regular user". */
export function platformRoleLabel(role: PlatformRole | null | undefined): string {
  return role ? PLATFORM_ROLE_LABEL[role] : "Regular user"
}

// ── Platform (admin portal) ────────────────────────────────────────────────

/** Any platform role opens the admin portal. Workspace roles never do. */
export function isPlatformAdmin(user: Pick<User, "platformRole" | "disabled"> | null | undefined): boolean {
  return !!user && !user.disabled && (user.platformRole === "admin" || user.platformRole === "super_admin")
}

export function isSuperAdmin(user: Pick<User, "platformRole" | "disabled"> | null | undefined): boolean {
  return !!user && !user.disabled && user.platformRole === "super_admin"
}

function activeSuperAdminCount(users: readonly Target[]): number {
  return users.filter((u) => u.platformRole === "super_admin" && !u.disabled).length
}

export type PlatformAction =
  | { kind: "edit" }
  | { kind: "suspend" }
  | { kind: "reactivate" }
  | { kind: "set_role"; next: PlatformRole | null }

/**
 * Can `actor` perform `action` on `target` in the admin portal?
 * `users` is the full user list (needed for the last-super-admin rule).
 */
export function platformActionDenial(
  actor: Actor | null | undefined,
  target: Target,
  action: PlatformAction,
  users: readonly Target[],
): Denial {
  if (!isPlatformAdmin(actor)) return "You don't have access to platform administration."
  const self = actor!.id === target.id
  const actorIsSuper = actor!.platformRole === "super_admin"

  switch (action.kind) {
    case "edit":
      if (!self && target.platformRole && !actorIsSuper) {
        return "Only a super admin can edit another administrator."
      }
      return null
    case "suspend":
      if (self) return "You can't suspend your own account."
      if (target.disabled) return "This account is already suspended."
      if (target.platformRole && !actorIsSuper) return "Only a super admin can suspend another administrator."
      if (target.platformRole === "super_admin" && activeSuperAdminCount(users) <= 1) {
        return "The last active super admin can't be suspended."
      }
      return null
    case "reactivate":
      if (self) return "You can't change the status of your own account."
      if (!target.disabled) return "This account is already active."
      if (target.platformRole && !actorIsSuper) return "Only a super admin can reactivate another administrator."
      return null
    case "set_role":
      if (!actorIsSuper) return "Only a super admin can change platform roles."
      if (self) return "You can't change your own platform role."
      if (target.disabled && action.next) return "Reactivate the account before granting platform access."
      if (
        target.platformRole === "super_admin" &&
        action.next !== "super_admin" &&
        activeSuperAdminCount(users) <= 1
      ) {
        return "The last super admin can't be demoted."
      }
      return null
  }
}

// ── Workspace (Members page) ───────────────────────────────────────────────

export type MemberAction =
  | { kind: "invite" }
  | { kind: "change_role"; next: UserRole }
  | { kind: "disable" }
  | { kind: "enable" }
  | { kind: "remove" }

function activeOwnerCount(users: readonly Target[]): number {
  return users.filter((u) => u.role === "owner" && !u.disabled).length
}

/** True when the workspace manages its members (only owners). */
export function canManageMembers(actor: Actor | null | undefined): boolean {
  return !!actor && !actor.disabled && actor.role === "owner"
}

/**
 * Can `actor` (a workspace member) perform `action` on `target`?
 * Platform administrator accounts are protected: they are managed from the
 * admin portal only, never by a workspace owner.
 */
export function memberActionDenial(
  actor: Actor | null | undefined,
  target: Target | null,
  action: MemberAction,
  users: readonly Target[],
): Denial {
  if (!canManageMembers(actor)) return "Only workspace owners can manage members."
  if (action.kind === "invite") return null
  if (!target) return "User was not found."
  if (actor!.id === target.id) return "You can't change your own access."
  if (target.platformRole) return "Platform administrator accounts are managed from the admin portal."

  const lastOwner = target.role === "owner" && !target.disabled && activeOwnerCount(users) <= 1
  switch (action.kind) {
    case "change_role":
      if (lastOwner && action.next !== "owner") return "The workspace needs at least one owner."
      return null
    case "disable":
      if (target.disabled) return "This member is already disabled."
      if (lastOwner) return "The last active owner can't be disabled."
      return null
    case "enable":
      if (!target.disabled) return "This member already has access."
      return null
    case "remove":
      if (target.role === "owner") return "Change an owner's role before removing them."
      return null
  }
}
