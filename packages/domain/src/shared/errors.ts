/**
 * Domain errors carry a stable machine code (spec §199). Messages are safe to
 * show to end users and never include internal details.
 */
export type DomainErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'CURRENCY_MISMATCH'
  | 'INVALID_TRANSFER'
  | 'CONFLICT'
  | 'INSUFFICIENT_QUANTITY'
  | 'INSUFFICIENT_BROKER_CASH'
  | 'MISSING_EXCHANGE_RATE'
  | 'UNAVAILABLE';

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export function isDomainError(error: unknown, code?: DomainErrorCode): error is DomainError {
  return error instanceof DomainError && (code === undefined || error.code === code);
}
