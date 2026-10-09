import { opportunityRunSchema, savedOpportunitySchema, portfolioRunSchema, portfolioProposalSchema, versionedInvestmentProposalSchema, selectionKey } from '@siena/domain';
import type { VersionedInvestmentProposal, PortfolioProposal } from '@siena/domain';
import type { AgentRun, InvestmentProposal, ResearchRun, ResearchReport } from '@siena/domain';
import { agentRunSchema, researchRunSchema, versionedAgentRunSchema, DomainError, investmentProposalSchema } from '@siena/domain';
import type { RelayStore } from '../store';
import { inPersonalScope, PersonalAccountDataSource } from './account-data-source';

export interface EvidenceCipher { seal(plain: string): string; open(body: string): string }

/** Server-owned repository. The HTTP boundary supplies the authenticated account, never request userId.
 * No generation endpoint is exposed by Foundation. Internal insertion must be wired only after Phase 2 guardrails.
 */
export class AgentEvidenceRepository {
  constructor(private readonly store: RelayStore, private readonly ownerId: string, private readonly cipher: EvidenceCipher) {
    const user = store.user(ownerId);
    if (!user || user.disabled_at) throw new DomainError('FORBIDDEN', 'Cuenta no disponible');
  }
  private owner(userId: string): void {
    if (userId !== this.ownerId) throw new DomainError('FORBIDDEN', 'Evidencia de otra cuenta');
  }
  insertRun(raw: unknown): AgentRun {
    const parsed = agentRunSchema.safeParse(raw);
    if (!parsed.success) throw new DomainError('VALIDATION_FAILED', 'Ejecución de Agent inválida');
    const run = parsed.data; this.owner(run.userId);
    new PersonalAccountDataSource(this.store, this.ownerId, (body) => this.cipher.open(body)).validateSelection(run.selection);
    const existing = this.store.agentRun(this.ownerId, run.id);
    if (existing) {
      const old = agentRunSchema.parse(JSON.parse(this.cipher.open(existing.body)));
      if (JSON.stringify(old) !== JSON.stringify(run)) throw new DomainError('CONFLICT', 'La evidencia es inmutable');
      return old;
    }
    this.store.insertAgentRun(this.ownerId, run.id, run.createdAt, this.cipher.seal(JSON.stringify(run)));
    return run;
  }
  insertResearchRun(raw: unknown): ResearchRun {
    const run = researchRunSchema.parse(raw);
    this.owner(run.userId);
    new PersonalAccountDataSource(this.store, this.ownerId, (body) => this.cipher.open(body)).validateSelection(run.selection, run.assetId);
    const old = this.store.agentRun(this.ownerId, run.id);
    if (old) {
      if (JSON.stringify(JSON.parse(this.cipher.open(old.body))) !== JSON.stringify(run)) throw new DomainError('CONFLICT', 'La evidencia es inmutable');
      return run;
    }
    this.store.insertAgentRun(this.ownerId, run.id, run.createdAt, this.cipher.seal(JSON.stringify(run)));
    this.store.monitoring.wake(this.ownerId,run.createdAt);
    return run;
  }
  listResearch(assetId: string, selection: ResearchReport['selection']): ResearchReport[] {
    new PersonalAccountDataSource(this.store, this.ownerId, (body) => this.cipher.open(body)).validateSelection(selection, assetId);
    return this.store.agentRecentRuns(this.ownerId).flatMap((row) => {
      const run = versionedAgentRunSchema.parse(JSON.parse(this.cipher.open(row.body)));
      this.owner(run.userId);
      return 'schemaVersion' in run && run.kind === 'ASSET_RESEARCH' && run.assetId === assetId && selectionKey(run.selection) === selectionKey(selection) ? [run.validatedOutput] : [];
    }).slice(0, 10);
  }
  insertPortfolioRun(raw: unknown) {
    const run = portfolioRunSchema.parse(raw); this.owner(run.userId);
    new PersonalAccountDataSource(this.store, this.ownerId, (s) => this.cipher.open(s)).validateSelection(run.selection);
    const old = this.store.agentRun(this.ownerId, run.id);
    if (old) { if (JSON.stringify(JSON.parse(this.cipher.open(old.body))) !== JSON.stringify(run)) throw new DomainError('CONFLICT', 'La evidencia es inmutable'); return run; }
    this.store.insertAgentRun(this.ownerId, run.id, run.createdAt, this.cipher.seal(JSON.stringify(run))); return run;
  }
  private validatePortfolioFreshness(proposal: PortfolioProposal, at: string): void {
    new PersonalAccountDataSource(this.store, this.ownerId, (s) => this.cipher.open(s)).validateSelection(proposal.selection, proposal.assetId);
    const snapshot = proposal.dataSnapshot;
    if (snapshot.cursor !== this.store.accountLedgerCursor(this.ownerId) || Date.parse(at) < Date.parse(snapshot.createdAt) || Date.parse(at) - Date.parse(snapshot.createdAt) > 15 * 60000) throw new DomainError('CONFLICT', 'PortfolioRun stale o ledger modificado; analiza nuevamente');
    const positions = snapshot.positions.filter((p) => p.quantity !== '0' || p.assetId === proposal.assetId);
    const increase = proposal.output.action === 'BUY' || proposal.output.action === 'ADD';
    const relevant = increase ? positions : positions.filter((p) => p.assetId === proposal.assetId && p.accountId === proposal.accountId);
    if (relevant.some((p) => !p.executableQuote || !p.identityVerified || !p.priceTimestamp || Date.parse(at) - Date.parse(p.priceTimestamp) > 36 * 3600000 || Date.parse(p.priceTimestamp) > Date.parse(at))) throw new DomainError('CONFLICT', 'Precio compatible vigente requerido; EOD no certifica intradía');
    const values = [...(increase ? snapshot.cash.map((c) => c.value) : []), ...relevant.flatMap((p) => p.value ? [p.value] : [])];
    if (values.some((v) => v.fxState !== 'READY' || v.convertedMinor === null || v.currency !== v.valuationCurrency && (!v.fxTimestamp || Date.parse(at) - Date.parse(v.fxTimestamp) > 36 * 3600000 || v.fxSource?.includes('PROVIDER')))) throw new DomainError('CONFLICT', 'FX stale/no verificable');
  }
  insertPortfolioProposal(raw: unknown) {
    const proposal = portfolioProposalSchema.parse(raw); this.owner(proposal.userId);
    if (proposal.status !== 'PENDING') throw new DomainError('VALIDATION_FAILED', 'Solo propuestas pendientes nuevas');
    const row = this.store.agentRun(this.ownerId, proposal.runId); if (!row) throw new DomainError('NOT_FOUND', 'Run no encontrado');
    const run = portfolioRunSchema.parse(JSON.parse(this.cipher.open(row.body)));
    const action = run.validatedOutput.decision?.proposedActions.find((a) => a.assetId === proposal.assetId && a.accountId === proposal.accountId);
    if (!action || JSON.stringify(action) !== JSON.stringify(proposal.output) || JSON.stringify(run.validatedOutput) !== JSON.stringify(proposal.dataSnapshot) || selectionKey(run.selection) !== selectionKey(proposal.selection)) throw new DomainError('VALIDATION_FAILED', 'Propuesta distinta a su evidencia');
    this.validatePortfolioFreshness(proposal, proposal.createdAt);
    this.store.insertAgentProposal(this.ownerId, proposal.id, proposal.runId, proposal.idempotencyKey, proposal.createdAt, proposal.expiresAt, this.cipher.seal(JSON.stringify(proposal))); return proposal;
  }

  insertProposal(raw: unknown): InvestmentProposal {
    const parsed = investmentProposalSchema.safeParse(raw);
    if (!parsed.success) throw new DomainError('VALIDATION_FAILED', 'Propuesta inválida');
    const proposal = parsed.data; this.owner(proposal.userId);
    const refs = new PersonalAccountDataSource(this.store, this.ownerId, (body) => this.cipher.open(body)).validateSelection(proposal.selection, proposal.assetId);
    if (refs.asset?.currency !== proposal.dataSnapshot.currency) throw new DomainError('CURRENCY_MISMATCH', 'Moneda distinta al activo');
    if (proposal.status !== 'PENDING' || proposal.decisionAt !== null) throw new DomainError('VALIDATION_FAILED', 'Solo propuestas pendientes nuevas');
    const runRow = this.store.agentRun(this.ownerId, proposal.runId);
    if (!runRow) throw new DomainError('NOT_FOUND', 'Ejecución no encontrada');
    const run = agentRunSchema.parse(JSON.parse(this.cipher.open(runRow.body)));
    if (run.state !== 'READY' || JSON.stringify(run.selection) !== JSON.stringify(proposal.selection) || JSON.stringify(run.validatedOutput) !== JSON.stringify(proposal.output) || JSON.stringify(run.inputSnapshot) !== JSON.stringify(proposal.dataSnapshot)) throw new DomainError('VALIDATION_FAILED', 'Propuesta distinta a su evidencia');
    const duplicate = this.store.agentProposalByKey(this.ownerId, proposal.idempotencyKey);
    if (duplicate) {
      const old = investmentProposalSchema.parse(JSON.parse(this.cipher.open(duplicate.body)));
      if (JSON.stringify(old) !== JSON.stringify(proposal)) throw new DomainError('CONFLICT', 'Evento ya tiene propuesta');
      return old;
    }
    this.store.insertAgentProposal(this.ownerId, proposal.id, proposal.runId, proposal.idempotencyKey, proposal.createdAt, proposal.expiresAt, this.cipher.seal(JSON.stringify(proposal)));
    return proposal;
  }
  listProposals(): VersionedInvestmentProposal[] {
    return this.store.agentProposals(this.ownerId).map((r) => this.decodeProposal(r.body));
  }
  recentPortfolio(selection: ResearchReport['selection']) {
    new PersonalAccountDataSource(this.store, this.ownerId, this.cipher.open).validateSelection(selection);
    return this.store.agentRecentRuns(this.ownerId).flatMap(row => {
      const run = portfolioRunSchema.safeParse(JSON.parse(this.cipher.open(row.body)));
      return run.success && run.data.userId === this.ownerId && selectionKey(run.data.selection) === selectionKey(selection) ? [run.data] : [];
    }).slice(0,10);
  }
  opportunity(runId: string, selection: ResearchReport['selection'], opportunityId?: string) {
    new PersonalAccountDataSource(this.store, this.ownerId, this.cipher.open).validateSelection(selection);
    const row = this.store.agentRun(this.ownerId, runId);
    if (!row) throw new DomainError('NOT_FOUND','Oportunidad no encontrada');
    const run = opportunityRunSchema.parse(JSON.parse(this.cipher.open(row.body)));
    if (run.userId !== this.ownerId || selectionKey(run.request.selection) !== selectionKey(selection)) throw new DomainError('FORBIDDEN','Oportunidad fuera de selección');
    if (opportunityId && !run.validatedOutput.results.some(r => r.opportunityId === opportunityId)) throw new DomainError('NOT_FOUND','Candidata no encontrada');
    return run;
  }
  saved(selection: ResearchReport['selection']) {
    new PersonalAccountDataSource(this.store, this.ownerId, this.cipher.open).validateSelection(selection);
    const rows=this.store.accountRowsForTable(this.ownerId,'savedOpportunities').filter(r=>!r.deleted);
    if(rows.length>500)throw new DomainError('VALIDATION_FAILED','Acota las oportunidades guardadas');
    return rows.map(r=>inPersonalScope(savedOpportunitySchema.parse(JSON.parse(this.cipher.open(r.body))),selection.workspaceId));
  }
  savePreparedOpportunity(selection: ResearchReport['selection'], raw: unknown, expectedVersion: number) {
    const saved=savedOpportunitySchema.parse(raw);
    new PersonalAccountDataSource(this.store,this.ownerId,this.cipher.open).validateSelection(selection,saved.assetId);
    if(saved.workspaceId!==selection.workspaceId)throw new DomainError('FORBIDDEN','Oportunidad fuera de selección');
    if(saved.sourceRunId)this.opportunity(saved.sourceRunId,selection,saved.sourceOpportunityId??undefined);
    this.store.accountRowsPut(this.ownerId,[{tbl:'savedOpportunities',rowId:saved.id,updatedAt:saved.updatedAt,deleted:false,body:this.cipher.seal(JSON.stringify(saved))}],()=>{
      const old=this.saved(selection).find(s=>s.assetId===saved.assetId&&s.category===saved.category);
      if((old?.version??0)!==expectedVersion||old&&old.id!==saved.id)throw new DomainError('CONFLICT','Oportunidad guardada cambió');
    });
    return saved;
  }
  decide(id: string, decision: 'ACCEPTED' | 'REJECTED', at: string): VersionedInvestmentProposal {
    const row = this.store.agentProposal(this.ownerId, id);
    if (!row) throw new DomainError('NOT_FOUND', 'Propuesta no encontrada');
    const current = this.decodeProposal(row.body);
    if (current.status === decision) return current;
    if (current.status !== 'PENDING') throw new DomainError('CONFLICT', 'Propuesta ya resuelta');
    if (Date.parse(current.expiresAt) <= Date.parse(at)) throw new DomainError('CONFLICT', 'Propuesta vencida');
    if ('schemaVersion' in current && decision === 'ACCEPTED') this.validatePortfolioFreshness(current, at);
    const parsed = versionedInvestmentProposalSchema.safeParse({ ...current, status: decision, decisionAt: at });
    if (!parsed.success || Date.parse(at) < Date.parse(current.createdAt)) throw new DomainError('VALIDATION_FAILED', 'Fecha de decisión inválida');
    if (!this.store.decideAgentProposal(this.ownerId, id, decision, at, this.cipher.seal(JSON.stringify(parsed.data)))) throw new DomainError('CONFLICT', 'Propuesta ya resuelta');
    // This changes intention only: never calls InvestmentService or any broker.
    return parsed.data;
  }
  private decodeProposal(body: string): VersionedInvestmentProposal {
    const proposal = versionedInvestmentProposalSchema.parse(JSON.parse(this.cipher.open(body)));
    this.owner(proposal.userId);
    return proposal;
  }
}
