import { researchReportSchema, researchRequestSchema } from '@siena/domain';
import type { ResearchReport } from '@siena/domain';
import { agentCall } from './shortcuts-relay';

export async function loadAssetResearch(selection: ResearchReport['selection'], assetId: string, analyze = false): Promise<ResearchReport> {
  const body = researchRequestSchema.parse({ selection, assetId });
  const response = await agentCall<{ report: unknown }>(analyze ? '/research/analyze' : '/research/preview', body);
  const report = researchReportSchema.parse(response.report);
  if (report.identity.assetId !== assetId || JSON.stringify(report.selection) !== JSON.stringify(selection)) throw new Error('Research de otro activo o selección');
  // A normal client never displays test fixtures, even if a misconfigured server sends them.
  if (Object.values(report.sections).some((s) => s.meta.origin === 'MOCK_TEST_DATA')) throw new Error('Datos de prueba rechazados en Research');
  return report;
}
