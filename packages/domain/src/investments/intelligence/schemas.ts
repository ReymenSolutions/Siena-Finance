import { thesisDetailsSchema } from './thesis-schemas';
import { z } from 'zod';
import { isSupportedCurrency } from '../../shared/money';
import { marketDecimalSchema, marketInstantSchema } from '../../market/intelligence-provider';

export const INVESTMENT_STRATEGIES = ['LONG_TERM', 'SWING', 'POSITION_TRADE', 'CORE', 'DIVIDEND', 'SPECULATIVE', 'WATCHLIST'] as const;
export const INVESTMENT_RISK_LEVELS = ['LOW', 'MODERATE', 'HIGH', 'VERY_HIGH'] as const;
export const THESIS_STATUSES = ['THESIS_STRONGER', 'THESIS_UNCHANGED', 'THESIS_WEAKENING', 'THESIS_INVALIDATED'] as const;
export const PROPOSAL_ACTIONS = ['BUY', 'ADD', 'HOLD', 'REDUCE', 'EXIT', 'WATCH', 'AVOID'] as const;
export const PROPOSAL_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED'] as const;
export const ANALYSIS_STATES = ['READY', 'PARTIAL_DATA', 'STALE_DATA', 'PROVIDER_ERROR', 'INSUFFICIENT_DATA'] as const;
const id = z.string().min(1).max(64);
export const brokerageSelectionSchema = z.object({
  workspaceId: id,
  accountIds: z.array(id).min(1).max(50).refine((ids) => new Set(ids).size === ids.length, 'Duplicate account'),
  baseCurrency: z.string().refine(isSupportedCurrency),
}).strict();
const horizon = z.object({ value: z.number().int().min(1).max(100), unit: z.enum(['DAYS', 'WEEKS', 'MONTHS', 'YEARS']) }).strict();
const targetReturn = z.object({ minBps: z.number().int().min(-10000).max(100000), maxBps: z.number().int().min(-10000).max(100000) }).strict()
  .refine((r) => r.minBps <= r.maxBps, 'Invalid return range');
export const strategyInputSchema = z.object({
  accountId: id.nullable(), assetId: id,
  strategy: z.enum(INVESTMENT_STRATEGIES),
  timeHorizon: horizon, targetReturn: targetReturn.nullable(),
  effectiveThesisId: id.nullable().optional(),
  targetAllocationBps: z.number().int().min(0).max(10000).nullable().optional(),
  maxPositionSizeBps: z.number().int().min(1).max(10000),
  riskLevel: z.enum(INVESTMENT_RISK_LEVELS),
}).strict().refine((r) => r.accountId !== null || r.strategy === 'WATCHLIST', 'Only watchlist can omit brokerage account');
const texts = z.array(z.string().min(1).max(2000)).max(30);
export const thesisInputSchema = z.object({
  strategyId: id, entryPrice: marketDecimalSchema.nullable(),
  initialPositionSizeMinor: z.string().regex(/^\d{1,20}$/).nullable(),
  currency: z.string().refine(isSupportedCurrency),
  investmentReasons: texts, bullCase: z.string().max(4000), baseCase: z.string().max(4000), bearCase: z.string().max(4000),
  risks: texts, invalidationConditions: texts, targetPrices: z.array(marketDecimalSchema).max(10),
  reviewEvents: texts, notes: z.string().max(4000).nullable(), status: z.enum(THESIS_STATUSES),
}).strict();
const owned = {
  id, workspaceId: id, createdBy: id,
  createdAt: marketInstantSchema, updatedAt: marketInstantSchema,
  version: z.number().int().min(1), deletedAt: marketInstantSchema.nullable(), originDeviceId: id.nullable(),
};
export const investmentStrategyRowSchema = strategyInputSchema.safeExtend(owned);
export const investmentThesisRowSchema = thesisInputSchema.extend({ ...owned, accountId: id.nullable(), assetId: id, thesisDetails: thesisDetailsSchema.nullable().optional() });
export const sourceEvidenceSchema = z.object({
  source: z.string().min(1).max(80), retrievedAt: marketInstantSchema, marketTimestamp: marketInstantSchema,
}).strict().refine((s) => Date.parse(s.marketTimestamp) <= Date.parse(s.retrievedAt), 'Future market timestamp');
/** Deliberately allowlisted audit shape: never arbitrary JSON, request headers or external text. */
export const proposalSnapshotSchema = z.object({
  schemaVersion: z.literal(1), cursor: z.number().int().nonnegative(),
  sources: z.array(sourceEvidenceSchema).min(1).max(20),
  price: marketDecimalSchema, currency: z.string().refine(isSupportedCurrency),
  quantity: z.string().max(32).regex(/^\d+(\.\d+)?$/),
  costBasisMinor: z.string().regex(/^\d{1,20}$/),
}).strict();
export const proposalOutputSchema = z.object({
  action: z.enum(PROPOSAL_ACTIONS), strategy: z.enum(INVESTMENT_STRATEGIES),
  currentPrice: marketDecimalSchema,
  entryZone: z.object({ min: marketDecimalSchema, max: marketDecimalSchema }).strict().refine((r) => Number(r.min) <= Number(r.max), 'Invalid entry zone').nullable(),
  aggressiveEntry: marketDecimalSchema.nullable(), invalidationPrice: marketDecimalSchema.nullable(),
  targets: z.array(marketDecimalSchema).max(10),
  suggestedPositionChangeBps: z.number().int().min(-10000).max(10000),
  maxPortfolioAllocationBps: z.number().int().min(0).max(10000),
  thesisStatus: z.enum(THESIS_STATUSES),
  bullishFactors: texts, bearishFactors: texts, risks: texts, catalysts: texts,
  reasoning: z.string().min(1).max(4000), nextReviewDate: marketInstantSchema.nullable(),
}).strict();
/** Confidence is supplied by a future deterministic engine, not the AI output schema. */
export const investmentProposalSchema = z.object({
  id, userId: id, selection: brokerageSelectionSchema,
  assetId: id, accountId: id.nullable(), thesisId: id.nullable(), runId: id,
  output: proposalOutputSchema, confidence: z.number().int().min(0).max(100),
  dataSnapshot: proposalSnapshotSchema, status: z.enum(PROPOSAL_STATUSES),
  createdAt: marketInstantSchema, expiresAt: marketInstantSchema, decisionAt: marketInstantSchema.nullable(),
  idempotencyKey: z.string().min(1).max(160),
}).strict().superRefine((p, ctx) => {
  if (p.accountId !== null && !p.selection.accountIds.includes(p.accountId)) ctx.addIssue({ code: 'custom', path: ['accountId'], message: 'Account outside portfolio selection' });
  if (Date.parse(p.expiresAt) <= Date.parse(p.createdAt)) ctx.addIssue({ code: 'custom', path: ['expiresAt'], message: 'Expiry must follow creation' });
  if ((p.status === 'ACCEPTED' || p.status === 'REJECTED') && p.decisionAt === null) ctx.addIssue({ code: 'custom', path: ['decisionAt'], message: 'Decision timestamp required' });
  if (p.status === 'PENDING' && p.decisionAt !== null) ctx.addIssue({ code: 'custom', path: ['decisionAt'], message: 'Pending proposal has no decision' });
  if (p.output.currentPrice !== p.dataSnapshot.price) ctx.addIssue({ code: 'custom', path: ['output', 'currentPrice'], message: 'Price must match evidence' });
});
export type InvestmentProposal = z.infer<typeof investmentProposalSchema>;
