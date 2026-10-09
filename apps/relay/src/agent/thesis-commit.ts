import { z } from 'zod';
import { brokerageSelectionSchema, investmentThesisRowSchema, investmentStrategyRowSchema, thesisRevisionSchema, legacyThesisStatus, projectThesisContent, thematicRunSchema, researchRunSchema, validateThesisTransition, DomainError } from '@siena/domain';
import type { RelayStore } from '../store';
import type { EvidenceCipher } from './repository';
import { inPersonalScope, PersonalAccountDataSource } from './account-data-source';
export const thesisRelayCommitSchema = z.object({ selection: brokerageSelectionSchema, expectedHeadRevisionId: z.string().nullable(), thesis: investmentThesisRowSchema, revision: thesisRevisionSchema, reactivate: z.boolean().default(false) }).strict();
/** Author-authored records; never LWW. Guard and both writes share BEGIN IMMEDIATE. */
export function commitThesisRevision(store: RelayStore, owner: string, cipher: EvidenceCipher, raw: unknown, verifiedAI = false, afterWrite?: () => void) {
  const input = thesisRelayCommitSchema.parse(raw), row = input.thesis, revision = input.revision;
  const source = new PersonalAccountDataSource(store, owner, cipher.open); const authorized=source.validateSelection(input.selection, row.assetId); if(authorized.asset?.currency!==row.currency)throw new DomainError('CURRENCY_MISMATCH','Moneda incompatible con activo');
  if (row.workspaceId !== input.selection.workspaceId || row.accountId && !input.selection.accountIds.includes(row.accountId)) throw new DomainError('FORBIDDEN', 'Tesis fuera de selección');
  const strategyStored = store.accountRow(owner, 'investmentStrategies', row.strategyId);
  if (!strategyStored || strategyStored.deleted) throw new DomainError('NOT_FOUND', 'Estrategia no encontrada');
  const strategy = inPersonalScope(investmentStrategyRowSchema.parse(JSON.parse(cipher.open(strategyStored.body))), row.workspaceId);
  if (strategy.workspaceId !== row.workspaceId || strategy.assetId !== row.assetId || strategy.accountId !== row.accountId) throw new DomainError('FORBIDDEN', 'Estrategia incompatible');
  if (revision.workspaceId !== row.workspaceId || revision.thesisId !== row.id || !row.thesisDetails || row.thesisDetails.headRevisionId !== revision.id || row.thesisDetails.contentVersion !== revision.newVersion || JSON.stringify(row.thesisDetails.content) !== JSON.stringify(revision.newContent) || row.status !== legacyThesisStatus(revision.newContent) || row.deletedAt !== null) throw new DomainError('VALIDATION_FAILED', 'Head/revisión incompatibles');
  if(revision.newContent.thematicResearch?.input.sources.some((s)=>s.origin==='MOCK_TEST_DATA')||revision.newContent.thematicResearch?.candidates.some((c)=>c.researchEvidence?.origin==='MOCK_TEST_DATA'))throw new DomainError('VALIDATION_FAILED','Evidencia mock rechazada en runtime');
  const thematic=revision.newContent.thematicResearch;
  if(thematic){
    for(const assetId of thematic.input.assetIds)source.validateSelection(input.selection,assetId);
    if(thematic.input.sources.some((s)=>s.verification==='VERIFIED'))throw new DomainError('VALIDATION_FAILED','Citas manuales no verificadas independientemente');
    if(thematic.aiState==='READY'){
      const stored=thematic.auditRunId?store.agentRun(owner,thematic.auditRunId):null,run=stored?thematicRunSchema.safeParse(JSON.parse(cipher.open(stored.body))):null;
      if(!run?.success||run.data.userId!==owner||JSON.stringify(run.data.validatedOutput)!==JSON.stringify(thematic))throw new DomainError('VALIDATION_FAILED','AI temática requiere evidencia server-side');
    }
    for(const candidate of thematic.candidates){
      if(!thematic.input.assetIds.includes(candidate.assetId))throw new DomainError('VALIDATION_FAILED','Candidata fuera de selección');
      if(Object.keys(candidate.fundamentalMetrics).length||Object.keys(candidate.peerMedians).length){
        const stored=candidate.researchEvidence?store.agentRun(owner,candidate.researchEvidence.reportId):null,run=stored?researchRunSchema.safeParse(JSON.parse(cipher.open(stored.body))):null;
        if(!run?.success||run.data.selection.workspaceId!==row.workspaceId||run.data.assetId!==candidate.assetId||JSON.stringify(candidate.fundamentalMetrics)!==JSON.stringify(run.data.validatedOutput.sections.fundamentals.data?.metrics)||JSON.stringify(candidate.peerMedians)!==JSON.stringify(run.data.validatedOutput.sections.fundamentals.data?.peerMedians??{}))throw new DomainError('VALIDATION_FAILED','Métricas temáticas requieren Research propio inmutable');
      }
    }
  }
  const projection=projectThesisContent(revision.newContent,row.currency);
  if(Object.entries(projection).some(([k,v])=>JSON.stringify(row[k as keyof typeof row])!==JSON.stringify(v)))throw new DomainError('VALIDATION_FAILED','Proyección legacy incompatible');
  const duplicate = store.accountRow(owner, 'investmentThesisRevisions', revision.id);
  if (duplicate) { if (JSON.stringify(JSON.parse(cipher.open(duplicate.body))) !== JSON.stringify(revision)) throw new DomainError('CONFLICT', 'Revisión inmutable'); return { thesis: investmentThesisRowSchema.parse(JSON.parse(cipher.open(store.accountRow(owner, 'investmentTheses', row.id)!.body))), revision }; }
  if ((revision.aiInvolvement !== 'NONE'||revision.changeOrigin==='AI_SUGGESTED') && !verifiedAI) throw new DomainError('FORBIDDEN', 'Revisión AI requiere aceptación server-side');
  store.accountRowsPut(owner, [{ tbl: 'investmentTheses', rowId: row.id, updatedAt: row.updatedAt, deleted: false, body: cipher.seal(JSON.stringify(row)) }, { tbl: 'investmentThesisRevisions', rowId: revision.id, updatedAt: revision.createdAt, deleted: false, body: cipher.seal(JSON.stringify(revision)) }], () => {
    const old = store.accountRow(owner, 'investmentTheses', row.id);
    const previous = old ? investmentThesisRowSchema.parse(JSON.parse(cipher.open(old.body))) : null;
    if ((previous?.thesisDetails?.headRevisionId ?? null) !== input.expectedHeadRevisionId || revision.parentRevisionId !== input.expectedHeadRevisionId) throw new DomainError('CONFLICT', 'Head cambió; conserva borrador, refresca y compara');
    if(!previous&&(row.thesisDetails!.originalKind!=='USER_CREATED'||revision.changeOrigin!=='USER_EDIT'||revision.newContent.lifecycleStatus!=='ACTIVE'||revision.newContent.lastAcceptedAssessment!==null||JSON.stringify(row.thesisDetails!.originalThesis)!==JSON.stringify(revision.newContent)))throw new DomainError('VALIDATION_FAILED','Nueva tesis requiere original ACTIVE sin assessment');
    if (previous && (previous.deletedAt !== null || previous.strategyId !== row.strategyId || previous.assetId !== row.assetId || previous.accountId !== row.accountId || previous.currency !== row.currency)) throw new DomainError('CONFLICT', 'No cambiar identidad de tesis');
    if (revision.previousVersion !== (previous?.thesisDetails?.contentVersion ?? 0) || JSON.stringify(revision.previousContent) !== JSON.stringify(previous?.thesisDetails?.content ?? null)) throw new DomainError('CONFLICT', 'Previous content no coincide');
    if(previous && !previous.thesisDetails && (row.thesisDetails!.originalKind!=='LEGACY_IMPORT'||revision.changeOrigin!=='LEGACY_IMPORT'||revision.newContent.summary!==(previous.investmentReasons.join('\n')||previous.notes||'Primer estado conocido de tesis legacy')||revision.newContent.bullCase!==previous.bullCase||revision.newContent.baseCase!==previous.baseCase||revision.newContent.bearCase!==previous.bearCase)) throw new DomainError('CONFLICT','Baseline debe conservar primer contenido conocido');
    if(previous&&!previous.thesisDetails){
      const projected=projectThesisContent(revision.newContent,row.currency);
      for(const key of ['status','risks','invalidationConditions','targetPrices','reviewEvents'] as const)if(JSON.stringify(projected[key])!==JSON.stringify(previous[key]))throw new DomainError('CONFLICT','Baseline legacy debe conservar estado, riesgos, condiciones y targets');
      if(JSON.stringify(row.thesisDetails!.originalThesis)!==JSON.stringify(revision.newContent))throw new DomainError('CONFLICT','Original legacy incompatible');
    }
    if (previous?.thesisDetails && (JSON.stringify(previous.thesisDetails.originalThesis) !== JSON.stringify(row.thesisDetails!.originalThesis) || previous.thesisDetails.originalKind !== row.thesisDetails!.originalKind)) throw new DomainError('CONFLICT', 'Original inmutable');
    validateThesisTransition(previous?.thesisDetails?.content ?? null, revision.newContent, input.reactivate);
  }, afterWrite);
  store.audit('THESIS_REVISION_CONFIRMED', row.updatedAt, { userId: owner }); return { thesis: row, revision };
}
