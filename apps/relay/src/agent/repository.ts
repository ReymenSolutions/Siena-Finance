import type { AgentRun, InvestmentProposal, ResearchRun, ResearchReport } from '@siena/domain';
import { agentRunSchema, researchRunSchema, versionedAgentRunSchema, DomainError, investmentProposalSchema } from '@siena/domain';
import type { RelayStore } from '../store';
import { PersonalAccountDataSource } from './account-data-source';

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
    return run;
  }
  listResearch(assetId: string, selection: ResearchReport['selection']): ResearchReport[] {
    new PersonalAccountDataSource(this.store, this.ownerId, (body) => this.cipher.open(body)).validateSelection(selection, assetId);
    return this.store.agentRecentRuns(this.ownerId).flatMap((row) => {
      const run = versionedAgentRunSchema.parse(JSON.parse(this.cipher.open(row.body)));
      this.owner(run.userId);
      return 'schemaVersion' in run && run.assetId === assetId && JSON.stringify(run.selection) === JSON.stringify(selection) ? [run.validatedOutput] : [];
    }).slice(0, 10);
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
      const old = this.decodeProposal(duplicate.body);
      if (JSON.stringify(old) !== JSON.stringify(proposal)) throw new DomainError('CONFLICT', 'Evento ya tiene propuesta');
      return old;
    }
    this.store.insertAgentProposal(this.ownerId, proposal.id, proposal.runId, proposal.idempotencyKey, proposal.createdAt, proposal.expiresAt, this.cipher.seal(JSON.stringify(proposal)));
    return proposal;
  }
  listProposals(): InvestmentProposal[] {
    return this.store.agentProposals(this.ownerId).map((r) => this.decodeProposal(r.body));
  }
  decide(id: string, decision: 'ACCEPTED' | 'REJECTED', at: string): InvestmentProposal {
    const row = this.store.agentProposal(this.ownerId, id);
    if (!row) throw new DomainError('NOT_FOUND', 'Propuesta no encontrada');
    const current = this.decodeProposal(row.body);
    if (current.status === decision) return current;
    if (current.status !== 'PENDING') throw new DomainError('CONFLICT', 'Propuesta ya resuelta');
    if (Date.parse(current.expiresAt) <= Date.parse(at)) throw new DomainError('CONFLICT', 'Propuesta vencida');
    const parsed = investmentProposalSchema.safeParse({ ...current, status: decision, decisionAt: at });
    if (!parsed.success || Date.parse(at) < Date.parse(current.createdAt)) throw new DomainError('VALIDATION_FAILED', 'Fecha de decisión inválida');
    if (!this.store.decideAgentProposal(this.ownerId, id, decision, at, this.cipher.seal(JSON.stringify(parsed.data)))) throw new DomainError('CONFLICT', 'Propuesta ya resuelta');
    // This changes intention only: never calls InvestmentService or any broker.
    return parsed.data;
  }
  private decodeProposal(body: string): InvestmentProposal {
    const proposal = investmentProposalSchema.parse(JSON.parse(this.cipher.open(body)));
    this.owner(proposal.userId);
    return proposal;
  }
}
