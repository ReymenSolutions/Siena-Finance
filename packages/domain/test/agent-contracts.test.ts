import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UnconfiguredAgentAIProvider, agentBudgetSchema, brokerageSelectionSchema, proposalOutputSchema, proposalSnapshotSchema, strategyInputSchema } from '../src';

describe('separate Siena Agent contracts', () => {
  it('requires explicit unique brokers and a supported base currency', () => {
    expect(brokerageSelectionSchema.safeParse({ workspaceId: 'w', accountIds: [], baseCurrency: 'USD' }).success).toBe(false);
    expect(brokerageSelectionSchema.safeParse({ workspaceId: 'w', accountIds: ['a', 'a'], baseCurrency: 'USD' }).success).toBe(false);
    expect(brokerageSelectionSchema.safeParse({ workspaceId: 'w', accountIds: ['a'], baseCurrency: 'ZZZ' }).success).toBe(false);
  });
  it('restricts unbound strategy to WATCHLIST and validates limits/ranges', () => {
    const base = { accountId: null, assetId: 'a', strategy: 'WATCHLIST', timeHorizon: { value: 8, unit: 'WEEKS' }, targetReturn: null, maxPositionSizeBps: 800, riskLevel: 'MODERATE' };
    expect(strategyInputSchema.safeParse(base).success).toBe(true);
    expect(strategyInputSchema.safeParse({ ...base, strategy: 'SWING' }).success).toBe(false);
    expect(strategyInputSchema.safeParse({ ...base, maxPositionSizeBps: 11000 }).success).toBe(false);
    expect(strategyInputSchema.safeParse({ ...base, targetReturn: { minBps: 2000, maxBps: 1000 } }).success).toBe(false);
  });
  it('rejects arbitrary secrets/snapshot fields and model-invented confidence', () => {
    expect(proposalSnapshotSchema.safeParse({ apiKey: 'not-a-real-key' }).success).toBe(false);
    expect(proposalOutputSchema.shape).not.toHaveProperty('confidence');
    expect(proposalOutputSchema.safeParse({ action: 'EXECUTE_BUY', confidence: 99 }).success).toBe(false);
  });
  it('fails closed without credentials and validates separate budgets', async () => {
    expect(agentBudgetSchema.safeParse({ inputTokenBudget: 100, outputTokenBudget: 100, contextBudget: 101 }).success).toBe(false);
    const p = new UnconfiguredAgentAIProvider();
    await expect(p.generateStructured({ operation: 'quickQuestion', promptVersion: 'test-v1', system: '', context: '', budget: { inputTokenBudget: 100, outputTokenBudget: 100, contextBudget: 50 }, outputSchema: z.object({ answer: z.string() }) })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});
