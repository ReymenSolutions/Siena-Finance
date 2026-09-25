/**
 * Permission vocabulary. The same strings are used for workspace roles and for
 * API/device token scopes (spec §195), so a token can only ever narrow what its
 * user is already allowed to do in a workspace.
 */
export const SCOPES = [
  'accounts:read',
  'accounts:write',
  'categories:read',
  'categories:write',
  'transactions:read',
  'transactions:write',
  'budgets:read',
  'budgets:write',
  'investments:read',
  'investments:write',
  'portfolio:read',
  'safe_to_spend:read',
  /** Only thing an iOS Shortcut token can do: send purchases through its integration. */
  'shortcuts:import',
  'integrations:manage',
  'members:manage',
  'tokens:manage',
  'workspace:manage',
] as const;

export type Scope = (typeof SCOPES)[number];

export function isScope(value: string): value is Scope {
  return (SCOPES as readonly string[]).includes(value);
}

export type WorkspaceRole = 'OWNER' | 'EDITOR' | 'VIEWER';

const ADMIN_SCOPES: ReadonlySet<Scope> = new Set(['members:manage', 'tokens:manage', 'workspace:manage']);

const ROLE_SCOPES: Readonly<Record<WorkspaceRole, ReadonlySet<Scope>>> = {
  OWNER: new Set(SCOPES),
  EDITOR: new Set(SCOPES.filter((s) => !ADMIN_SCOPES.has(s))),
  VIEWER: new Set(SCOPES.filter((s) => s.endsWith(':read'))),
};

export function scopesForRole(role: WorkspaceRole): ReadonlySet<Scope> {
  return ROLE_SCOPES[role];
}
