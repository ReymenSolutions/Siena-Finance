import type { ApiToken } from '../identity/model';
import type { Scope } from '../identity/scopes';
import { DomainError } from '../shared/errors';
import type { ApiTokenId, UserId, WorkspaceId } from '../shared/ids';

/**
 * Who is calling. A Principal is produced only by an authentication adapter
 * (local device unlock, verified server session, verified token hash) — never
 * built from ids supplied in a request body (spec §207).
 */
export type Principal =
  | { readonly kind: 'local-device'; readonly userId: UserId }
  | { readonly kind: 'session'; readonly userId: UserId; readonly sessionId: string }
  | {
      readonly kind: 'api-token';
      readonly userId: UserId;
      readonly tokenId: ApiTokenId;
      /** Tokens are pinned to a single workspace. */
      readonly workspaceId: WorkspaceId;
      readonly scopes: readonly Scope[];
    };

/**
 * Turns a token record (already looked up by the hash of the presented secret)
 * into a principal, rejecting missing, revoked or expired tokens.
 */
export function principalFromApiToken(token: ApiToken | null, now: Date): Principal {
  if (!token || token.revokedAt !== null) {
    throw new DomainError('UNAUTHENTICATED', 'Token inválido o revocado');
  }
  if (token.expiresAt !== null && Date.parse(token.expiresAt) <= now.getTime()) {
    throw new DomainError('UNAUTHENTICATED', 'Token expirado');
  }
  return {
    kind: 'api-token',
    userId: token.userId,
    tokenId: token.id,
    workspaceId: token.workspaceId,
    scopes: token.scopes,
  };
}
