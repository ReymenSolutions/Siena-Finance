import { z } from 'zod';
import type { WorkspaceOwned, SyncMetadata } from '../../shared/sync';
import { isSupportedCurrency } from '../../shared/money';
import { brokerageSelectionSchema, INVESTMENT_RISK_LEVELS, PROPOSAL_ACTIONS, PROPOSAL_STATUSES } from './schemas';
import { marketInstantSchema, marketDecimalSchema } from '../../market/intelligence-provider';
import { agentBudgetSchema } from '../../agent/ai-provider';
const id = z.string().min(1).max(64);
const currency = z.string().refine(isSupportedCurrency);
const money = z.string().regex(/^-?\d{1,40}$/);
const bps = z.number().int().min(0).max(10000);
const texts = z.array(z.string().min(1).max(1000)).max(100);
export const investmentRiskPolicyInputSchema = z.object({
  accountIds: z.array(id).min(1).max(50).refine((v) => new Set(v).size === v.length), baseCurrency: currency,
  maxSinglePositionBps: bps, maxSectorExposureBps: bps, maxHighRiskExposureBps: bps,
  reserve: z.discriminatedUnion('kind', [z.object({ kind: z.literal('PERCENTAGE'), minCashReserveBps: bps }).strict(), z.object({ kind: z.literal('FIXED'), amountMinor: z.string().regex(/^\d{1,30}$/), currency }).strict()]),
  riskTolerance: z.enum(['LOW', 'MODERATE', 'HIGH']),
}).strict();
export const investmentRiskPolicySchema = investmentRiskPolicyInputSchema.extend({
  id, workspaceId: id, createdBy: id, origin: z.enum(['DEFAULT_POLICY', 'USER_CONFIGURED']),
  createdAt: marketInstantSchema, updatedAt: marketInstantSchema, version: z.number().int().positive(), deletedAt: marketInstantSchema.nullable(), originDeviceId: id.nullable(),
}).strict();
export type InvestmentRiskPolicy = Omit<z.infer<typeof investmentRiskPolicySchema>, keyof WorkspaceOwned | keyof SyncMetadata> & WorkspaceOwned & SyncMetadata;
export const defaultRiskLimits = { maxSinglePositionBps: 2500, maxSectorExposureBps: 4000, maxHighRiskExposureBps: 2000, reserve: { kind: 'PERCENTAGE' as const, minCashReserveBps: 500 }, riskTolerance: 'MODERATE' as const };
export const portfolioQualitySchema = z.enum(['READY', 'PARTIAL_DATA', 'STALE_DATA', 'INSUFFICIENT_DATA']);
const origin = z.enum(['LIVE_DATA', 'CACHED_LIVE_DATA', 'MOCK_TEST_DATA', 'UNAVAILABLE']);
export const portfolioValueSchema = z.object({ amount: money, currency, convertedMinor: money.nullable(), valuationCurrency: currency, baseCurrency: currency,
  exchangeRate: marketDecimalSchema.nullable(), fxRateNumerator: money.nullable(), fxRateDenominator: money.nullable(), fxTimestamp: z.string().nullable(), fxSource: z.string().nullable(), fxState: portfolioQualitySchema,
}).strict();
export const portfolioPositionSchema = z.object({
  assetId: id, accountId: id, symbol: z.string().max(80), name: z.string().max(200), economicKey: z.string().max(200),
  originalMarket: z.string().nullable(), originalTicker: z.string().nullable(), underlyingCurrency: currency.nullable(), holdingVenue: z.string().nullable(),
  quantity: z.union([z.literal('0'), marketDecimalSchema]), quoteCurrency: currency, price: marketDecimalSchema.nullable(), priceTimestamp: z.string().nullable(), priceSource: z.string().nullable(), priceOrigin: origin,
  priceState: portfolioQualitySchema, executableQuote: z.boolean(), identityVerified: z.boolean(),
  value: portfolioValueSchema.nullable(), cost: portfolioValueSchema, realized: portfolioValueSchema, unrealized: portfolioValueSchema.nullable(),
  currentAllocationBps: z.number().int().nullable(), sector: z.string().nullable(), industry: z.string().nullable(), riskLevel: z.enum([...INVESTMENT_RISK_LEVELS, 'UNCLASSIFIED']),
  strategyId: id.nullable(), strategy: z.string().nullable(), strategyUpdatedAt: z.string().nullable(), maxPositionSizeBps: bps.nullable(), targetAllocationBps: bps.nullable(),
  thesisInvalidationTriggered: z.boolean().optional(), thesisContext: z.enum(['NONE','ASSOCIATED','AMBIGUOUS']).optional(), thesisLifecycle: z.enum(['ACTIVE','UNDER_REVIEW','WEAKENING','INVALIDATED','CLOSED']).nullable().optional(), thesisRevisionId: id.nullable().optional(), thesisId: id.nullable(), thesisStatus: z.string().nullable(), thesisUpdatedAt: z.string().nullable(), liquidity: z.object({ state: z.enum(['PARTIAL_DATA','STALE_DATA','INSUFFICIENT_DATA']), averageDailyTurnoverMinor: money.nullable(), currency, asOf: z.string().nullable(), observations: z.number().int().nonnegative(), source: z.string().nullable(), reason: z.string() }).strict(),
}).strict();
const exposure = z.object({ key: z.string(), valueMinor: money, allocationBps: z.number().int().nullable() }).strict();
export const sizingBoundarySchema = z.object({ assetId: id, accountId: id, maxAllowedSizeMinor: money, allowedAllocationRange: z.object({ minBps: bps, maxBps: bps }).nullable(), suggestedAllocationRange: z.object({ minBps: bps, maxBps: bps }).nullable(), blocked: z.boolean(), reasons: texts }).strict();
export const portfolioReportSchema = z.object({
  schemaVersion: z.literal(3), kind: z.literal('PORTFOLIO_ANALYSIS'), id, selection: brokerageSelectionSchema, createdAt: marketInstantSchema, cursor: z.number().int().nonnegative(),
  policy: investmentRiskPolicySchema, dataQualityState: portfolioQualitySchema, missingCriticalData: texts, warnings: texts,
  cashKind: z.literal('ACCOUNTING_CASH'), cash: z.array(z.object({ accountId: id, value: portfolioValueSchema }).strict()).max(50),
  positions: z.array(portfolioPositionSchema).max(500),
  analytics: z.object({ totalValueMinor: money.nullable(), knownSubtotalMinor: money, missingValuation: z.number().int().nonnegative(), cashMinor: money.nullable(), investedCapitalMinor: money.nullable(), realizedPnlMinor: money.nullable(), unrealizedPnlMinor: money.nullable(), pnlMethod: z.literal('NATIVE_FIFO_TRANSLATED_AT_VALUATION_FX'),
    allocations: z.array(exposure), sectors: z.array(exposure), industries: z.array(exposure), currencies: z.array(exposure), underlyingCurrencies: z.array(exposure), riskExposure: z.array(exposure), topPositions: z.array(exposure), hhi: z.number().nullable(), effectivePositions: z.number().nullable(), drawdown: z.null(),
  }).strict(),
  risk: z.object({ hardRules: texts, warnings: texts, unavailable: texts, boundaries: z.array(sizingBoundarySchema) }).strict(),
  aiState: z.enum(['NOT_REQUESTED', 'READY', 'UNAVAILABLE', 'ERROR']), aiOrigin: origin, aiReason: z.string().nullable(),
  decision: z.lazy(() => portfolioDecisionSchema).nullable(),
}).strict();
export const portfolioCandidateSchema = z.object({ overallAssessment: z.string().max(4000), portfolioRisks: texts, concentrationIssues: texts, diversificationIssues: texts,
  positionRecommendations: z.array(z.object({ assetId: id, accountId: id, action: z.enum(PROPOSAL_ACTIONS), rationale: z.string().min(1).max(2000), evidence: z.array(z.string().min(1).max(200)).min(1).max(20), requestedSizeMinor: z.string().regex(/^\d{1,30}$/).nullable() }).strict()).max(50),
}).strict();
export const positionRecommendationSchema = portfolioCandidateSchema.shape.positionRecommendations.element.extend({ currentAllocation: z.number().int().nullable(), allowedAllocationRange: sizingBoundarySchema.shape.allowedAllocationRange, suggestedAllocationRange: sizingBoundarySchema.shape.suggestedAllocationRange, thesisImpact: z.string().nullable(), confidence: z.null(), validatedSizeMinor: money.nullable(), proposalEligible: z.boolean(), reasons: texts }).strict();
export const portfolioDecisionSchema = z.object({ overallAssessment: z.string().max(4000), portfolioRisks: texts, concentrationIssues: texts, diversificationIssues: texts,
  positionRecommendations: z.array(positionRecommendationSchema), proposedActions: z.array(positionRecommendationSchema), blockedActions: z.array(positionRecommendationSchema), riskOverrides: texts, missingCriticalData: texts, dataQualityState: portfolioQualitySchema,
  recommendation: z.enum(['RECOMMENDATIONS_AVAILABLE', 'NO_RECOMMENDATION']),
}).strict();
export type PortfolioReport = z.infer<typeof portfolioReportSchema>;
export type PortfolioCandidate = z.infer<typeof portfolioCandidateSchema>;
export type PortfolioDecision = z.infer<typeof portfolioDecisionSchema>;
export const portfolioRunSchema = z.object({ schemaVersion: z.literal(3), kind: z.literal('PORTFOLIO_ANALYSIS'), id, userId: id, selection: brokerageSelectionSchema,
  operation: z.literal('portfolioAnalysis'), state: z.enum(['READY', 'DEGRADED', 'FAILED']), promptVersion: z.string(), provider: z.string(), model: z.string().nullable(), budget: agentBudgetSchema,
  inputSnapshot: portfolioReportSchema, candidate: portfolioCandidateSchema.nullable(), validatedOutput: portfolioReportSchema,
  inputTokens: z.number().int().nonnegative().nullable(), outputTokens: z.number().int().nonnegative().nullable(), cachedTokens: z.number().int().nonnegative().nullable(), estimatedCostUsd: z.number().nonnegative().nullable(), createdAt: marketInstantSchema,
}).strict().superRefine((r, ctx) => {
  if (r.id !== r.validatedOutput.id || r.id !== r.inputSnapshot.id || r.createdAt !== r.inputSnapshot.createdAt || JSON.stringify(r.selection) !== JSON.stringify(r.inputSnapshot.selection) || JSON.stringify(r.selection) !== JSON.stringify(r.validatedOutput.selection) || r.inputSnapshot.aiState !== 'NOT_REQUESTED' || r.inputSnapshot.decision !== null) ctx.addIssue({ code: 'custom', message: 'Run selection/snapshot mismatch' });
  for (const key of ['cursor','policy','positions','cash','analytics','risk','dataQualityState'] as const) if (JSON.stringify(r.inputSnapshot[key]) !== JSON.stringify(r.validatedOutput[key])) ctx.addIssue({ code: 'custom', message: 'Immutable portfolio evidence changed' });
  if (r.state === 'READY' && (r.inputTokens === null || r.outputTokens === null || r.inputTokens > r.budget.inputTokenBudget || r.outputTokens > r.budget.outputTokenBudget)) ctx.addIssue({ code: 'custom', message: 'Ready run budget mismatch' });
});
export const portfolioProposalSchema = z.object({ schemaVersion: z.literal(3), kind: z.literal('PORTFOLIO_POSITION'), id, userId: id, selection: brokerageSelectionSchema, assetId: id, accountId: id, runId: id,
  output: positionRecommendationSchema, confidence: z.null(), dataSnapshot: portfolioReportSchema,
  status: z.enum(PROPOSAL_STATUSES), createdAt: marketInstantSchema, expiresAt: marketInstantSchema, decisionAt: marketInstantSchema.nullable(), idempotencyKey: z.string().min(1).max(160),
}).strict().superRefine((p, ctx) => {
  if (!p.selection.accountIds.includes(p.accountId) || p.assetId !== p.output.assetId || p.accountId !== p.output.accountId || !p.output.proposalEligible || Date.parse(p.expiresAt) <= Date.parse(p.createdAt) || ((p.status === 'ACCEPTED' || p.status === 'REJECTED') !== (p.decisionAt !== null))) ctx.addIssue({ code: 'custom', message: 'Invalid portfolio proposal' });
});
export const portfolioRequestSchema = z.object({ selection: brokerageSelectionSchema }).strict();
export const portfolioProposalRequestSchema = z.object({ selection: brokerageSelectionSchema, runId: id, assetId: id, accountId: id, idempotencyKey: z.string().min(1).max(160) }).strict();

export type PortfolioProposal = z.infer<typeof portfolioProposalSchema>;
