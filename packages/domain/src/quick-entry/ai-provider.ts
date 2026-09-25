import { z } from 'zod';
import type { LocalDate } from '../shared/dates';

/**
 * Validated output contract shared by the local rule-based interpreter
 * (Alpha 0.1) and future LLM providers (Alpha 0.2, spec §17–§18). Nothing is
 * ever saved from free-form model text: only these structures, after the user
 * confirms (spec §23, §99).
 */
export const parsedTransactionSchema = z.object({
  kind: z.literal('transaction'),
  type: z.enum(['EXPENSE', 'INCOME']),
  amount: z.string().regex(/^\d+(\.\d+)?$/),
  currency: z.string().length(3).nullable(),
  merchant: z.string().min(1).nullable(),
  categoryId: z.string().nullable(),
  occurredOn: z.string(),
  note: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  needsReview: z.boolean(),
  reasons: z.array(z.string()),
  sourceText: z.string(),
});

export const parsedInvestmentSchema = z.object({
  kind: z.literal('investment'),
  operation: z.enum(['BUY', 'SELL']),
  symbol: z.string().min(1).max(12),
  quantity: z.string().regex(/^\d+(\.\d+)?$/).nullable(),
  unitPrice: z.string().regex(/^\d+(\.\d+)?$/).nullable(),
  /** "Compré $200 de META": money to invest when quantity is not given (spec §68). */
  amountToInvest: z.string().regex(/^\d+(\.\d+)?$/).nullable(),
  currency: z.string().length(3).nullable(),
  occurredOn: z.string(),
  confidence: z.number().min(0).max(1),
  needsReview: z.boolean(),
  reasons: z.array(z.string()),
  sourceText: z.string(),
});

export const parseResultSchema = z.object({
  entries: z.array(z.discriminatedUnion('kind', [parsedTransactionSchema, parsedInvestmentSchema])),
  unparsed: z.array(z.string()),
});

export type ParsedTransaction = z.infer<typeof parsedTransactionSchema>;
export type ParsedInvestment = z.infer<typeof parsedInvestmentSchema>;
export type ParsedEntry = ParsedTransaction | ParsedInvestment;
export type ParseResult = z.infer<typeof parseResultSchema>;

export interface ParseContext {
  readonly today: LocalDate;
  readonly baseCurrency: string;
  readonly categories: readonly { id: string; name: string; kind: 'EXPENSE' | 'INCOME' }[];
  readonly assets: readonly { symbol: string; name: string; currency: string }[];
  /** Merchant memory: category last used with this merchant (spec §24). */
  readonly rememberedCategory?: (merchant: string) => string | null;
}

/**
 * Provider-agnostic AI boundary (spec §18). Alpha 0.1 ships only the local
 * rule-based `parseTransaction`; the remaining capabilities arrive with Siena AI.
 */
export interface AIProvider {
  readonly id: string;
  readonly isRemote: boolean;
  parseTransaction(text: string, context: ParseContext): Promise<ParseResult>;
}
