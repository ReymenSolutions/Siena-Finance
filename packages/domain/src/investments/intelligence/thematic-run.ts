import { z } from 'zod';
import { brokerageSelectionSchema } from './schemas';
import { thematicInputSchema, thematicReportSchema } from './thematic-schemas';
import { marketInstantSchema } from '../../market/intelligence-provider';
export const thematicRunSchema=z.object({schemaVersion:z.literal(4),kind:z.literal('THEMATIC_RESEARCH_RUN'),id:z.string(),userId:z.string(),selection:brokerageSelectionSchema,input:thematicInputSchema,inputReport:thematicReportSchema,validatedOutput:thematicReportSchema,promptVersion:z.string(),provider:z.string(),model:z.string().nullable(),usage:z.object({inputTokens:z.number().int().nonnegative(),outputTokens:z.number().int().nonnegative(),cachedTokens:z.number().int().nonnegative(),estimatedCostUsd:z.number().nullable()}).nullable(),createdAt:marketInstantSchema}).strict();
