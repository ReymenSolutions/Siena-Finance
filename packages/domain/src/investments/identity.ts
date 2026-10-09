import { z } from 'zod';
import type { Asset } from './model';
import type { Account } from '../ledger/model';
import { DomainError } from '../shared/errors';
import { isSupportedCurrency } from '../shared/money';

const currency = z.string().refine(isSupportedCurrency);
const symbol = z.string().trim().toUpperCase().pipe(z.string().min(1).max(32).regex(/^[A-Z0-9][A-Z0-9.-]*$/));
const market = z.string().trim().toUpperCase().pipe(z.string().min(1).max(20).refine((v) => v !== 'SIC', 'SIC is a holding venue, not an original exchange'));
export const assetIdentitySchema = z.object({
  originalMarket: market, originalTicker: symbol, underlyingCurrency: currency,
  isin: z.string().regex(/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/).nullable(),
  /** Explicit mappings; no symbol matching or external inference. */
  providerMappings: z.array(z.object({
    provider: z.string().min(1).max(40), symbol,
    representation: z.enum(['ORIGINAL', 'LOCAL']), market: market.nullable(), currency,
    verifiedAt: z.iso.datetime({ offset: true }), evidence: z.string().min(1).max(500),
  }).strict()).max(10),
  /** Account-specific venue, independent of underlying listing and portfolio base currency. */
  holdings: z.array(z.object({
    accountId: z.string().min(1).max(64), venue: z.enum(['DIRECT', 'SIC', 'OTHER']),
    localSymbol: symbol.nullable(), quoteCurrency: currency,
  }).strict()).max(50),
}).strict().superRefine((r, ctx) => {
  if (new Set(r.holdings.map((h) => h.accountId)).size !== r.holdings.length) ctx.addIssue({ code: 'custom', path: ['holdings'], message: 'Duplicate account venue' });
  const keys = r.providerMappings.map((m) => `${m.provider}:${m.representation}:${m.market ?? ''}:${m.currency}`);
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: 'custom', path: ['providerMappings'], message: 'Duplicate provider mapping' });
  for (const m of r.providerMappings) if (m.representation === 'ORIGINAL' && (m.market !== r.originalMarket || m.currency !== r.underlyingCurrency)) ctx.addIssue({ code: 'custom', path: ['providerMappings'], message: 'Original mapping differs from underlying' });
});
export type AssetIdentity = z.infer<typeof assetIdentitySchema>;

/** Persistence invariant, shared by memory/SQLite and authorized services. Legacy null stays unresolved. */
export function validateAssetIdentity(asset: Asset, accounts: readonly Account[], personal: boolean): void {
  if (!asset.identity) return;
  const parsed = assetIdentitySchema.safeParse(asset.identity);
  if (!parsed.success) throw new DomainError('VALIDATION_FAILED', 'Identidad de activo inválida');
  if (!personal) throw new DomainError('FORBIDDEN', 'Identidad Intelligence solo en espacios personales');
  const identity = parsed.data;
  if (asset.exchange !== identity.originalMarket || asset.isin !== identity.isin) throw new DomainError('VALIDATION_FAILED', 'Listado original inconsistente');
  for (const h of identity.holdings) {
    const account = accounts.find((a) => a.id === h.accountId && a.workspaceId === asset.workspaceId);
    if (!account || account.type !== 'BROKERAGE') throw new DomainError('FORBIDDEN', 'Venue de otra cuenta o cuenta no brokerage');
    if (h.quoteCurrency !== asset.currency || account.currency !== h.quoteCurrency) throw new DomainError('CURRENCY_MISMATCH', 'Moneda local distinta al activo/cuenta');
  }
  if (identity.providerMappings.some((m) => m.representation === 'LOCAL' && m.currency !== asset.currency)) throw new DomainError('CURRENCY_MISMATCH', 'Mapping local en otra moneda');
}
