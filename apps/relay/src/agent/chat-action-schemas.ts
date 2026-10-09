import { z } from 'zod';
import { monitoringCommitSchema, pendingTypes } from '@siena/domain';
const id=z.string().min(1).max(64);
export const prepareChatActionSchema=z.discriminatedUnion('type',[
 z.object({type:z.literal('CREATE_ALERT'),direction:z.enum(['PRICE_ABOVE','PRICE_BELOW']),threshold:z.number().finite().positive(),currency:z.string().max(8),listing:z.string().max(80)}).strict(),
 z.object({type:z.literal('CREATE_MONITORING_RULE'),commit:monitoringCommitSchema}).strict(),
 z.object({type:z.literal('CREATE_PROPOSAL'),runId:id,assetId:id,accountId:id}).strict(),
 z.object({type:z.literal('SAVE_OPPORTUNITY'),note:z.string().max(2000).default('')}).strict(),
 z.object({type:z.literal('UPDATE_THESIS'),runId:id,reason:z.string().min(1).max(4000)}).strict(),
]);
export const pendingChatActionSchema=z.object({id:z.string(),conversationId:z.string(),type:z.enum(pendingTypes),params:z.record(z.string(),z.unknown()),expected:z.record(z.string(),z.unknown()),evidence:z.array(z.string()),previewHash:z.string().length(64),expiresAt:z.string().datetime(),idempotencyKey:z.string(),createdAt:z.string().datetime(),status:z.enum(['PENDING','ACCEPTED','REJECTED']),result:z.unknown()}).strict();
