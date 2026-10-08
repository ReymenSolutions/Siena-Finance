import { investmentRiskPolicySchema } from './portfolio-schemas';
import { thesisConditionSchema,thesisTargetSchema } from './thesis-primitives';
import { z } from 'zod';
import { brokerageSelectionSchema } from './schemas';
import { isSupportedCurrency } from '../../shared/money';
const id = z.string().min(1).max(64);
const instant = z.string().datetime();
export const MONITORING_RULE_TYPES = ['PRICE_ABOVE','PRICE_BELOW','PRICE_CHANGE_PCT','DRAWDOWN','TARGET_REACHED','INVALIDATION_CONDITION','THESIS_REVIEW_DUE','THESIS_WEAKENING','PORTFOLIO_CONCENTRATION','RISK_LIMIT','CASH_RESERVE','SAVED_OPPORTUNITY_CHANGED','EARNINGS_UPCOMING','CATALYST_EVENT','DATA_STALE'] as const;
export const monitoringSeveritySchema = z.enum(['INFO','WATCH','IMPORTANT','CRITICAL']);
export const monitoringRuleSchema = z.object({
  schemaVersion: z.literal(1), id, ruleId: id, workspaceId:id, selection:brokerageSelectionSchema,
  assetId:id.nullable(), thesisId:id.nullable(), accountId:id.nullable(),
  ruleType:z.enum(MONITORING_RULE_TYPES),
  config:z.object({threshold:z.number().finite().nullable(),currency:z.string().refine(isSupportedCurrency).nullable(),listing:z.string().min(1).max(80).nullable(),referenceId:id.nullable(),windowDays:z.number().int().min(1).max(365).default(30),dueAt:instant.nullable(),riskCheck:z.enum(['POSITION','SECTOR','HIGH_RISK','RESERVE','ALL']).default('ALL')}).strict(),
  severity:monitoringSeveritySchema,enabled:z.boolean(),muted:z.boolean().default(false),snoozedUntil:instant.nullable().default(null),
  cooldownSeconds:z.number().int().min(0).max(30*86400).default(86400),
  freshnessRequirements:z.object({maxAgeSeconds:z.number().int().min(60).max(180*86400)}).strict(),
  sourceProvenance:z.enum(['USER_CONFIGURED','RESTORED_DRAFT']),
  createdBy:id,createdAt:instant,updatedAt:instant,version:z.number().int().positive(),deletedAt:instant.nullable(),originDeviceId:id.nullable(),
}).strict().superRefine((r,c)=>{
 const fail=(message:string)=>c.addIssue({code:'custom',message});
 if(r.id!==r.ruleId||r.selection.workspaceId!==r.workspaceId)fail('Inconsistent monitoring identity');
 if(r.accountId&&!r.selection.accountIds.includes(r.accountId))fail('Account outside selection');
 if(['PRICE_ABOVE','PRICE_BELOW','PRICE_CHANGE_PCT','DRAWDOWN'].includes(r.ruleType)&&(!r.assetId||r.config.threshold===null||!r.config.currency||!r.config.listing))fail('Explicit asset/threshold/currency/listing required');
 if(['PRICE_ABOVE','PRICE_BELOW'].includes(r.ruleType)&&r.config.threshold!==null&&r.config.threshold<=0)fail('Positive price required');
 if(r.ruleType==='DRAWDOWN'&&(r.config.threshold===null||r.config.threshold<=0||r.config.threshold>100))fail('Drawdown requires positive percentage');
 if(['TARGET_REACHED','INVALIDATION_CONDITION','THESIS_WEAKENING','THESIS_REVIEW_DUE','CATALYST_EVENT'].includes(r.ruleType)&&!r.thesisId)fail('Thesis required');
 if(['TARGET_REACHED','INVALIDATION_CONDITION','CATALYST_EVENT','SAVED_OPPORTUNITY_CHANGED'].includes(r.ruleType)&&!r.config.referenceId)fail('Explicit reference required');
 if(r.ruleType==='THESIS_REVIEW_DUE'&&!r.config.dueAt)fail('Review date required');
});
export type MonitoringRule = z.infer<typeof monitoringRuleSchema>;
export const monitoringEvidenceSchema=z.object({id:z.string().min(1).max(240),source:z.string().min(1).max(160),reference:z.string().min(1).max(240),effectiveAt:instant.nullable(),retrievedAt:instant,origin:z.enum(['LIVE_DATA','CACHED_LIVE_DATA','MOCK_TEST_DATA','UNAVAILABLE','USER_REPORTED','LOCAL_LEDGER']),freshness:z.enum(['READY','PARTIAL','UNAVAILABLE','STALE']),adjustment:z.enum(['ADJUSTED','UNADJUSTED','UNKNOWN']).optional(),value:z.number().finite().nullable(),unit:z.string().max(80).nullable(),currency:z.string().max(8).nullable(),listing:z.string().max(80).nullable()}).strict();
export type MonitoringEvidence=z.infer<typeof monitoringEvidenceSchema>;
export const monitoringContextSchema=z.object({policy:investmentRiskPolicySchema.nullable(),navMinor:z.string().max(80).nullable(),cashMinor:z.string().max(80).nullable(),hardRules:z.array(z.string().max(240)).max(500),thesisHeadId:id.nullable(),conditions:z.array(thesisConditionSchema).max(30),target:thesisTargetSchema.nullable()}).strict();
export type MonitoringContext=z.infer<typeof monitoringContextSchema>;
export const monitoringOutcomeSchema=z.object({state:z.enum(['TRIGGERED','NOT_TRIGGERED','UNAVAILABLE','STALE','REQUIRES_USER_REVIEW']),reason:z.string().min(1).max(1000),context:monitoringContextSchema.nullable().default(null),evidence:z.array(monitoringEvidenceSchema).max(100),effectiveAt:instant.nullable(),value:z.number().finite().nullable(),capability:z.enum(['AVAILABLE','PARTIAL','UNAVAILABLE'])}).strict();
export type MonitoringOutcome=z.infer<typeof monitoringOutcomeSchema>;
export const monitoringEventBodySchema=z.object({schemaVersion:z.literal(1),eventId:id,ruleId:id,ruleSnapshot:monitoringRuleSchema,ruleVersion:z.number().int().positive(),workspaceId:id,assetId:id.nullable(),thesisId:id.nullable(),accountId:id.nullable(),selection:brokerageSelectionSchema,eventType:z.enum(MONITORING_RULE_TYPES),transition:z.enum(['TRIGGERED','RESOLVED','TRIGGERED_AGAIN']),episode:z.number().int().positive(),detectedAt:instant,effectiveAt:instant.nullable(),context:monitoringContextSchema.nullable().default(null),evidenceRefs:z.array(monitoringEvidenceSchema).max(100),previousState:z.enum(['UNKNOWN','NOT_TRIGGERED','TRIGGERED']),currentState:z.enum(['NOT_TRIGGERED','TRIGGERED']),severity:monitoringSeveritySchema,actionability:z.enum(['REVIEW','INFORMATION_ONLY']),freshness:z.enum(['READY','PARTIAL','UNAVAILABLE','STALE']),dedupeKey:z.string().min(1).max(300),reason:z.string().min(1).max(1000),initialObservation:z.boolean()}).strict();
export type MonitoringEventBody=z.infer<typeof monitoringEventBodySchema>;
export const monitoringEventStateSchema=z.object({eventId:id,status:z.enum(['NEW','SEEN','ACKNOWLEDGED','RESOLVED','DISMISSED','EXPIRED']),readAt:instant.nullable(),acknowledgedAt:instant.nullable(),dismissedAt:instant.nullable(),manuallyResolvedAt:instant.nullable(),updatedAt:instant,version:z.number().int().positive()}).strict();
export type MonitoringEventState=z.infer<typeof monitoringEventStateSchema>;
export const monitoringCommitSchema=z.object({rule:monitoringRuleSchema,expectedVersion:z.number().int().nonnegative()}).strict();
export const monitoringInterpretationSchema=z.object({summary:z.string().min(1).max(2000),evidenceRefs:z.array(z.string()).min(1).max(30),uncertainties:z.array(z.string().max(500)).max(10),nextSteps:z.array(z.enum(['REVIEW_RESEARCH','REVIEW_THESIS','REVIEW_PORTFOLIO','CHECK_DATA'])).max(4)}).strict();
