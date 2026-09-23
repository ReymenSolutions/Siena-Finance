import type { Scope, WorkspaceRole } from '../identity/scopes';
import { DomainError } from '../shared/errors';
import type { UserId, WorkspaceId } from '../shared/ids';
import type { Principal } from './principal';

/**
 * Proof that a principal was authorized for one workspace. Services and
 * repositories accept only an AccessContext — there is no API that takes a raw
 * workspaceId or userId from the caller.
 *
 * Contexts can only be minted by `authorize()`; objects that merely look like a
 * context (e.g. deserialised from a request) are rejected at runtime.
 */
export interface AccessContext {
  readonly userId: UserId;
  readonly workspaceId: WorkspaceId;
  readonly role: WorkspaceRole;
  readonly scopes: ReadonlySet<Scope>;
  readonly principalKind: Principal['kind'];
}

const issued = new WeakSet<AccessContext>();

/** @internal Used by authorize() only. */
export function issueAccessContext(fields: AccessContext): AccessContext {
  const ctx = Object.freeze({ ...fields });
  issued.add(ctx);
  return ctx;
}

export function assertAccessContext(ctx: AccessContext): void {
  if (!issued.has(ctx)) {
    throw new DomainError('FORBIDDEN', 'Contexto de acceso no válido');
  }
}

export function hasScope(ctx: AccessContext, scope: Scope): boolean {
  return ctx.scopes.has(scope);
}

export function requireScope(ctx: AccessContext, scope: Scope): void {
  assertAccessContext(ctx);
  if (!ctx.scopes.has(scope)) {
    throw new DomainError('FORBIDDEN', 'No tienes permiso para realizar esta acción', { scope });
  }
}
