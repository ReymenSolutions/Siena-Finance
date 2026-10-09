import { z } from 'zod';
import { brokerageSelectionSchema } from '../investments/intelligence/schemas';

export const CHAT_DOMAINS = ['GENERAL_INVESTMENTS','ASSET_RESEARCH','PORTFOLIO','THESIS','OPPORTUNITIES','MONITORING','PROPOSALS','EDUCATION','NAVIGATION'] as const;
export const CHAT_SOURCES = ['HOME','INVESTMENTS','ASSET','RESEARCH','PORTFOLIO','THESIS','OPPORTUNITY','MONITORING_EVENT'] as const;
const id = z.string().min(1).max(100);
export const agentEntrySchema = z.object({mode:z.enum(CHAT_DOMAINS).default('GENERAL_INVESTMENTS'),source:z.enum(CHAT_SOURCES),workspaceId:id.optional(),assetId:id.optional(),thesisId:id.optional(),opportunityId:id.optional(),opportunityRunId:id.optional(),monitoringEventId:id.optional(),accountIds:z.array(id).max(30).optional(),initialPrompt:z.string().max(4000).optional()}).strict();
export const conversationContextSchema = z.object({entry:agentEntrySchema,selection:brokerageSelectionSchema.nullable()}).strict();
export type ConversationContext = z.infer<typeof conversationContextSchema>;
export const chatIntentSchema=z.object({domain:z.enum(CHAT_DOMAINS),intent:z.enum(['INFORMATIONAL','ANALYTICAL','ACTION_REQUEST']),recommendationRequested:z.boolean(),clarification:z.string().max(500).nullable()}).strict();
export type ChatIntent=z.infer<typeof chatIntentSchema>;
export const READ_TOOLS=['getPortfolio','getPosition','getPortfolioAllocation','getPortfolioRisk','getAssetResearch','getMarketQuote','getHistoricalPrices','getTechnicalAnalysis','getFundamentals','getInvestmentThesis','getThesisHistory','getRecentResearch','getOpportunity','getSavedOpportunities','getMonitoringEvents','getMonitoringRules','getInvestmentProposals'] as const;
export const WRITE_TOOLS=['createInvestmentProposal','createPriceAlert','createMonitoringRule','saveOpportunity','acceptValidatedThesisSuggestion'] as const;
export const toolInputSchema=z.object({handle:id.optional(),limit:z.number().int().min(1).max(30).default(10)}).strict();
export const toolRequestSchema=z.object({name:z.enum(READ_TOOLS),input:toolInputSchema}).strict();
export const chatEvidenceSchema=z.object({id,source:z.string().max(100),reference:z.string().max(300),timestamp:z.string().datetime().nullable(),freshness:z.enum(['READY','PARTIAL','STALE','UNAVAILABLE']),origin:z.enum(['LIVE_DATA','CACHED_LIVE_DATA','LOCAL_LEDGER','USER_REPORTED','UNAVAILABLE'])}).strict();
export const pendingTypes=['CREATE_PROPOSAL','CREATE_ALERT','CREATE_MONITORING_RULE','SAVE_OPPORTUNITY','UPDATE_THESIS'] as const;
export const chatResponseSchema=z.object({schemaVersion:z.literal(1),text:z.string().max(6000),sections:z.array(z.object({title:z.string().max(100),text:z.string().max(4000)}).strict()).max(12),evidenceRefs:z.array(chatEvidenceSchema).max(40),dataQualityState:z.enum(['READY','PARTIAL_DATA','STALE_DATA','PROVIDER_ERROR','INSUFFICIENT_DATA']),aiState:z.enum(['NOT_REQUESTED','READY','AI_UNAVAILABLE','ERROR']),recommendation:z.enum(['FAVORABLE','MIXED','UNFAVORABLE','RECOMMENDATIONS_AVAILABLE','NO_RECOMMENDATION']).optional(),recommendationReason:z.string().max(1000).optional(),missingCriticalData:z.array(z.string().max(300)).max(20),suggestedActions:z.array(z.discriminatedUnion('type',[z.object({type:z.literal('NAVIGATE'),destination:z.enum(['RESEARCH','PORTFOLIO','THESIS','OPPORTUNITIES','MONITORING','PROPOSALS']),label:z.string().max(100)}).strict(),z.object({type:z.literal('PENDING_ACTION'),actionId:id,previewHash:z.string().length(64),label:z.string().max(100)}).strict(),z.object({type:z.literal('DRAFT'),text:z.string().max(1000),label:z.string().max(100)}).strict()])).max(10),warnings:z.array(z.string().max(500)).max(20),toolResultsSummary:z.array(z.object({name:z.enum(READ_TOOLS),state:z.enum(['READY','PARTIAL','UNAVAILABLE','ERROR']),handle:id.nullable(),summary:z.string().max(500)}).strict()).max(6),followUpSuggestions:z.array(z.string().max(200)).max(6)}).strict();
export type ChatResponse=z.infer<typeof chatResponseSchema>;
export const chatStepSchema=z.discriminatedUnion('kind',[z.object({kind:z.literal('TOOLS'),tools:z.array(toolRequestSchema).min(1).max(6)}).strict(),z.object({kind:z.literal('FINAL'),text:z.string().max(4000),evidenceIds:z.array(id).max(40)}).strict()]);
export const chatRunSchema=z.object({schemaVersion:z.literal(7),kind:z.literal('CHAT_TURN'),id,userId:id,conversationId:id,turnId:id,intent:chatIntentSchema,contextVersion:z.number().int().nonnegative(),tools:z.array(z.object({name:z.enum(READ_TOOLS),inputHash:z.string().length(64),outputHash:z.string().length(64),state:z.string().max(50)}).strict()).max(6),domainRunRefs:z.array(id).max(10),provider:z.string().max(100).nullable(),model:z.string().max(120).nullable(),promptVersion:z.string().max(80),inputTokens:z.number().int().nonnegative().nullable(),outputTokens:z.number().int().nonnegative().nullable(),cachedTokens:z.number().int().nonnegative().nullable(),estimatedCostUsd:z.number().nonnegative().nullable(),validation:z.string().max(100),riskOverrides:z.array(z.string().max(500)).max(100),finalResponse:chatResponseSchema,pendingActions:z.array(id).max(10),error:z.string().max(100).nullable(),cancelled:z.boolean(),createdAt:z.string().datetime(),completedAt:z.string().datetime()}).strict();

export const CHAT_LIMITS={maxToolCalls:6,maxRounds:2,maxParallelReads:3,timeoutMs:90000,maxPayload:24*1024,maxTotalPayload:64*1024,maxInput:14000,maxOutput:4000,maxFastCalls:2,maxReasoningCalls:1} as const;
export const CHAT_BUDGETS={routing:{inputTokenBudget:1800,outputTokenBudget:250,contextBudget:1200},quick:{inputTokenBudget:4500,outputTokenBudget:900,contextBudget:3500}} as const;
export function routeChat(text:string,context:ConversationContext):ChatIntent {
 const t=text.toLowerCase();let domain:ChatIntent['domain']=context.entry.mode;
 const action=/\b(crea|crear|create|guarda|guardar|save|acepta|aceptar)\b/.test(t);
 const recommendation=/\b(compro|comprar|buy|add|vender|sell|reduce|exit|invertir)\b/.test(t);
 if(/\b(qué es|que es|qué significa|que significa|what is|define)\b/.test(t)&&!(/\b(mi|mis|my)\b/.test(t)))domain='EDUCATION';
 else if(/\b(alerta|alertas|monitoring|monitor|evento)\b/.test(t))domain='MONITORING';
 else if(/\b(tesis|thesis|revisión|revision)\b/.test(t))domain='THESIS';
 else if(/\b(propuesta|propuestas|proposal)\b/.test(t))domain='PROPOSALS';
 else if(/\b(oportunidad|oportunidades|opportunit|scout)\b/.test(t))domain='OPPORTUNITIES';
 else if(/\b(portafolio|portfolio|cartera|concentración|concentracion|allocation|riesgo)\b/.test(t))domain='PORTFOLIO';
 else if(context.entry.assetId||recommendation||/\b(acción|accion|activo|research|rsi|fundamental|valuación|valuation)\b/.test(t))domain='ASSET_RESEARCH';
 else if(/\b(abrir|abre|open|ir a)\b/.test(t))domain='NAVIGATION';
 const clarification=domain==='GENERAL_INVESTMENTS'&&!action?'¿Quieres una explicación general, investigar un activo o revisar tu portafolio?':null;
 return {domain,intent:action?'ACTION_REQUEST':domain==='EDUCATION'||domain==='NAVIGATION'||domain==='GENERAL_INVESTMENTS'?'INFORMATIONAL':'ANALYTICAL',recommendationRequested:recommendation,clarification};
}
export function educationalAnswer(text:string):string|null{
 if(/\brsi\b/i.test(text))return 'RSI es un indicador de momentum que compara movimientos alcistas y bajistas en un período. Un valor alto o bajo no constituye por sí solo una señal de compra o venta.';
 if(/\bp\s*\/\s*e\b|price.?earnings/i.test(text))return 'P/E compara el precio de una acción con sus ganancias por acción. Su interpretación depende del negocio, el crecimiento y la calidad de las ganancias; puede no ser significativo con pérdidas.';
 if(/drawdown/i.test(text))return 'Drawdown mide la caída desde un máximo previo hasta un mínimo posterior. No equivale a pérdida permanente ni permite estimar por sí solo el riesgo futuro.';
 return null;
}
