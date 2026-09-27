import { z } from 'zod';
import { DomainError } from './errors';

export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new DomainError('VALIDATION_FAILED', 'Datos inválidos', {
      issues: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  return result.data;
}

/**
 * Browsers with a strict Content-Security-Policy (no 'unsafe-eval'): Zod must not
 * compile validators with `new Function`. Call once before any validation runs.
 */
export function enableJitlessValidation(): void {
  z.config({ jitless: true });
}
