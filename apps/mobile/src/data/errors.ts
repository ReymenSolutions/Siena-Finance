import { isDomainError } from '@siena/domain';

/** Useful, non-technical messages (spec §159). */
export function errorMessage(error: unknown, fallback = 'No pudimos guardar los cambios. Tus datos anteriores no se modificaron.'): string {
  if (isDomainError(error)) {
    if (error.code === 'VALIDATION_FAILED') {
      const issues = (error.details?.issues as { message: string }[] | undefined) ?? [];
      return issues[0]?.message && issues[0].message !== 'Invalid input' ? issues[0].message : error.message;
    }
    return error.message;
  }
  // Server errors (RelayError) already carry a user-facing message.
  if (error instanceof Error && typeof (error as { status?: unknown }).status === 'number') return error.message;
  if (typeof console !== 'undefined') console.warn('[siena]', error);
  return fallback;
}
