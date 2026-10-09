import { portfolioReportSchema, versionedInvestmentProposalSchema, selectionKey } from '@siena/domain';
import type { PortfolioReport } from '@siena/domain';
import { agentCall } from './shortcuts-relay';
export async function loadPortfolio(selection: PortfolioReport['selection'], analyze = false): Promise<PortfolioReport> {
  const response = await agentCall<{ report: unknown }>(analyze ? '/portfolio/analyze' : '/portfolio/preview', { selection });
  const report = portfolioReportSchema.parse(response.report);
  if (selectionKey(report.selection) !== selectionKey(selection) || report.positions.some((p) => p.priceOrigin === 'MOCK_TEST_DATA') || report.aiOrigin === 'MOCK_TEST_DATA') throw new Error('Portfolio de otra selección o datos de prueba');
  return report;
}
export async function createPortfolioProposal(report: PortfolioReport, assetId: string, accountId: string) {
  const response = await agentCall<{ proposal: unknown }>('/portfolio/proposals', { selection: report.selection, runId: report.id, assetId, accountId, idempotencyKey: `${report.id}:${accountId}:${assetId}` });
  return versionedInvestmentProposalSchema.parse(response.proposal);
}
export async function portfolioProposals(selection: PortfolioReport['selection']) {
  const response = await agentCall<{ proposals: unknown[] }>('/proposals?schemaVersion=3', null, 'GET');
  return response.proposals.map((p) => versionedInvestmentProposalSchema.parse(p)).filter((p) => selectionKey(p.selection) === selectionKey(selection));
}
export async function decidePortfolioProposal(id: string, decision: 'ACCEPTED' | 'REJECTED') {
  const response = await agentCall<{ proposal: unknown }>(`/proposals/${id}/decision`, { decision });
  return versionedInvestmentProposalSchema.parse(response.proposal);
}
