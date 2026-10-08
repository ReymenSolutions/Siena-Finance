import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AgentProviderError, marketDecimalSchema, isLocalDate } from '@siena/domain';
import type { HistoricalSeries, IntelligenceMarketDataProvider, MarketCapability } from '@siena/domain';
import type { Fetcher } from '../market';
import type { RelayStore } from '../store';

const identitySchema = z.object({
  assetId: z.string().min(1).max(64), providerSymbol: z.string().regex(/^[A-Z0-9.-]{1,32}$/),
  originalMarket: z.enum(['NASDAQ', 'NYSE', 'NYSE_AMERICAN']), currency: z.literal('USD'),
  representation: z.literal('ORIGINAL').optional(), providerMarket: z.string().nullable().optional(),
}).strict().refine((i) => i.providerMarket === undefined || i.providerMarket === i.originalMarket, 'Provider mapping must identify the original listing');
export type DevelopmentInstrument = z.infer<typeof identitySchema>;
export interface DevelopmentResult<T> {
  readonly data: T;
  readonly state: 'READY' | 'STALE_DATA';
  readonly retrievedAt: string;
  readonly source: 'fmp-basic-development';
  readonly cached: boolean;
  readonly degradedReason: string | null;
}
export interface ReferenceProfile {
  readonly symbol: string; readonly name: string; readonly currency: 'USD';
  readonly originalMarket: DevelopmentInstrument['originalMarket']; readonly isin: string | null;
}
export interface EndOfDayPrices {
  readonly instrument: DevelopmentInstrument;
  /** Light EOD is a price series, NOT OHLCV. No synthetic open/high/low or adjustment inference. */
  readonly adjustment: 'UNKNOWN';
  readonly prices: readonly { date: string; price: string; volume: number }[];
}
interface CacheEntry { data: unknown; at: number }
interface Options {
  key: string;
  /** Persistent reservation is mandatory; memory-only quota would reset on restart. */
  reserve: (scope: string, limit: number, at: number) => boolean;
  fetcher?: Fetcher; now?: () => number; dailyLimit?: number;
  /** Conservative local burst policy, not a claim about FMP's minute quota. */
  callsPerMinute?: number; timeoutMs?: number;
}
const eodRows = z.array(z.object({ symbol: z.string(), date: z.string().refine(isLocalDate), price: z.number().finite().positive().max(1e15), volume: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER) })).max(10000);
const profileRows = z.array(z.object({ symbol: z.string(), companyName: z.string().min(1).max(240), currency: z.literal('USD'), exchange: z.string().min(1).max(40), isin: z.string().min(1).max(32).nullable().optional() })).max(1);
function decimal(n: number): string { return n.toFixed(8).replace(/\.?0+$/, ''); }
function market(exchange: string): DevelopmentInstrument['originalMarket'] | null {
  if (exchange === 'NASDAQ' || exchange === 'NYSE') return exchange;
  return exchange === 'AMEX' || exchange === 'NYSE American' || exchange === 'NYSE_AMERICAN' ? 'NYSE_AMERICAN' : null;
}
/** Evaluation only. Not connected to commercial display, Agent generation or legacy quotes.
 * Stable API endpoint contracts are fixture-tested; live Basic entitlements remain unverified.
 */
export class FmpBasicDevelopmentProvider implements IntelligenceMarketDataProvider {
  readonly id = 'fmp-basic-development';
  private readonly unavailable = new Set<MarketCapability>();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<DevelopmentResult<unknown>>>();
  private minute: number[] = [];
  private readonly now: () => number;
  private readonly fetcher: Fetcher;
  private readonly limit: number;
  private readonly burst: number;
  private readonly scope: string;
  private readonly timeout: number;
  constructor(private readonly options: Options) {
    this.now = options.now ?? Date.now; this.fetcher = options.fetcher ?? fetch as unknown as Fetcher;
    this.limit = options.dailyLimit ?? 250; this.burst = options.callsPerMinute ?? 6; this.timeout = options.timeoutMs ?? 6000;
    if (!Number.isInteger(this.limit) || this.limit < 1 || this.limit > 250 || !Number.isInteger(this.burst) || this.burst < 1 || this.burst > 6 || this.timeout < 1 || this.timeout > 30000) throw new Error('Invalid FMP development limits');
    this.scope = `market.fmp.basic.${createHash('sha256').update(options.key).digest('hex')}`;
  }
  get capabilities(): ReadonlySet<MarketCapability> {
    return new Set<MarketCapability>(this.options.key ? (['EOD_HISTORY', 'PROFILE'] as const).filter((c) => !this.unavailable.has(c)) : []);
  }
  capability(capability: MarketCapability): { available: boolean; reason: string; evidence: 'USER_DECLARED' | 'RUNTIME_DENIED' | 'NOT_CONFIGURED' | 'NOT_ENABLED' } {
    if (!this.options.key) return { available: false, reason: 'No development key', evidence: 'NOT_CONFIGURED' };
    if (this.unavailable.has(capability)) return { available: false, reason: 'Upstream denied this capability', evidence: 'RUNTIME_DENIED' };
    if (this.capabilities.has(capability)) return { available: true, reason: 'Basic evaluation capability; live contract not certified', evidence: 'USER_DECLARED' };
    return { available: false, reason: 'Not enabled in Basic evaluation adapter', evidence: 'NOT_ENABLED' };
  }
  getHistoricalSeries(_input: { symbol: string; from: string; to: string; signal?: AbortSignal }): Promise<HistoricalSeries> {
    // Basic EOD availability does not establish adjusted/full OHLCV entitlement.
    return Promise.reject(new AgentProviderError('UNSUPPORTED', this.id));
  }
  private instrument(raw: unknown): DevelopmentInstrument {
    const parsed = identitySchema.safeParse(raw);
    if (!parsed.success) throw new AgentProviderError('INVALID_DATA', this.id);
    return parsed.data;
  }
  async getProfile(raw: unknown, signal?: AbortSignal, beforeDispatch?:()=>boolean): Promise<DevelopmentResult<ReferenceProfile>> {
    const identity = this.instrument(raw);
    return this.request('PROFILE', identity, '/profile', {}, 86_400_000, signal, (body) => {
      const rows = profileRows.parse(body); const row = rows[0];
      if (!row || row.symbol !== identity.providerSymbol || market(row.exchange) !== identity.originalMarket) throw new Error('Profile identity mismatch');
      return { symbol: row.symbol, name: row.companyName, currency: row.currency, originalMarket: identity.originalMarket, isin: row.isin ?? null };
    },beforeDispatch);
  }
  async getEndOfDayPrices(raw: unknown, from: string, to: string, signal?: AbortSignal, beforeDispatch?:()=>boolean): Promise<DevelopmentResult<EndOfDayPrices>> {
    const identity = this.instrument(raw);
    if (!isLocalDate(from) || !isLocalDate(to) || from > to || to > new Date(this.now()).toISOString().slice(0, 10)) throw new AgentProviderError('INVALID_DATA', this.id);
    // Caller supplies an explicitly mapped original listing, never an inferred SIC/.MX symbol.
    return this.request('EOD_HISTORY', identity, '/historical-price-eod/light', { from, to }, 6 * 3_600_000, signal, (body) => {
      const rows = eodRows.parse(body);
      if (!rows.length || rows.some((r) => r.symbol !== identity.providerSymbol || r.date < from || r.date > to)) throw new Error('EOD identity/range mismatch');
      rows.sort((a, b) => a.date.localeCompare(b.date));
      if (rows.some((r, i) => i > 0 && r.date === rows[i - 1]!.date)) throw new Error('Duplicate EOD date');
      const prices = rows.map((r) => ({ date: r.date, price: marketDecimalSchema.parse(decimal(r.price)), volume: r.volume }));
      return { instrument: identity, adjustment: 'UNKNOWN' as const, prices };
    },beforeDispatch);
  }
  private async request<T>(capability: MarketCapability, identity: DevelopmentInstrument, path: string, params: Record<string, string>, ttl: number, signal: AbortSignal | undefined, normalize: (body: unknown) => T,beforeDispatch?:()=>boolean): Promise<DevelopmentResult<T>> {
    if (signal?.aborted) throw new AgentProviderError('CANCELLED', this.id);
    if (!this.options.key) throw new AgentProviderError('NOT_CONFIGURED', this.id);
    if (this.unavailable.has(capability)) throw new AgentProviderError('UNSUPPORTED', this.id);
    const cacheKey = JSON.stringify([capability, identity, params]);
    const cached = this.cache.get(cacheKey); const at = this.now();
    const result = (entry: CacheEntry, degradedReason: string | null): DevelopmentResult<T> => ({ data: structuredClone(entry.data) as T, state: degradedReason ? 'STALE_DATA' : 'READY', retrievedAt: new Date(entry.at).toISOString(), source: 'fmp-basic-development', cached: true, degradedReason });
    if (cached && at >= cached.at && at - cached.at < ttl) return result(cached, null);
    // Do not coalesce caller-owned cancellation with an independent request.
    const existing = signal ? undefined : this.inflight.get(cacheKey);
    if (existing) return await existing as DevelopmentResult<T>;
    const work = async (): Promise<DevelopmentResult<T>> => {
      try {
        if(beforeDispatch&&!beforeDispatch())throw new AgentProviderError('RATE_LIMITED',this.id);
        this.minute = this.minute.filter((t) => t > at - 60_000);
        let reserved = false;
        try { reserved = this.minute.length < this.burst && !this.minute.some((t) => t > at) && this.options.reserve(this.scope, this.limit, at); } catch { /* Quota storage failure is fail-closed. */ }
        if (!reserved) throw new AgentProviderError('RATE_LIMITED', this.id);
        this.minute.push(at);
        const timeout = AbortSignal.timeout(this.timeout);
        const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
        const url = new URL(`https://financialmodelingprep.com/stable${path}`);
        url.search = new URLSearchParams({ symbol: identity.providerSymbol, ...params, apikey: this.options.key }).toString();
        let response: Awaited<ReturnType<Fetcher>>;
        let body: unknown;
        try {
          response = await this.fetcher(url.toString(), { signal: combined, headers: { accept: 'application/json' } });
          if (response.status === 401) throw new AgentProviderError('NOT_CONFIGURED', this.id);
          if (response.status === 402 || response.status === 403) { this.unavailable.add(capability); throw new AgentProviderError('UNSUPPORTED', this.id); }
          if (response.status === 429) throw new AgentProviderError('RATE_LIMITED', this.id);
          if (!response.ok) throw new AgentProviderError('UNAVAILABLE', this.id);
          body = await response.json();
        } catch (error) {
          if (signal?.aborted) throw new AgentProviderError('CANCELLED', this.id);
          if (timeout.aborted) throw new AgentProviderError('TIMEOUT', this.id);
          if (error instanceof AgentProviderError) throw error;
          if (error instanceof SyntaxError) throw new AgentProviderError('INVALID_DATA', this.id);
          throw new AgentProviderError('UNAVAILABLE', this.id);
        }
        if (body && typeof body === 'object' && 'Error Message' in body) {
          const message = String((body as Record<string, unknown>)['Error Message']);
          if (/premium|subscription|special endpoint/i.test(message)) { this.unavailable.add(capability); throw new AgentProviderError('UNSUPPORTED', this.id); }
          if (/invalid api.?key/i.test(message)) throw new AgentProviderError('NOT_CONFIGURED', this.id);
          throw new AgentProviderError('UNAVAILABLE', this.id);
        }
        let data: T;
        try { data = normalize(body); } catch { throw new AgentProviderError('INVALID_DATA', this.id); }
        const entry = { data, at: this.now() };
        this.cache.delete(cacheKey); this.cache.set(cacheKey, entry);
        if (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
        return { ...result(entry, null), cached: false };
      } catch (error) {
        if (error instanceof AgentProviderError && ['RATE_LIMITED', 'TIMEOUT', 'UNAVAILABLE'].includes(error.code) && cached && at >= cached.at && at - cached.at <= ttl + 86_400_000) return result(cached, error.code);
        throw error;
      }
    };
    const pending = work();
    if (!signal) this.inflight.set(cacheKey, pending);
    try { return await pending; } finally { if (!signal) this.inflight.delete(cacheKey); }
  }
}
/** Explicit development-only factory. No public route or legacy quote-chain integration. */
export function developmentMarketFromEnv(env: NodeJS.ProcessEnv, store: RelayStore): FmpBasicDevelopmentProvider | null {
  if (env.SIENA_AGENT_MARKET_MODE !== 'development' || env.NODE_ENV === 'production') return null;
  return new FmpBasicDevelopmentProvider({ key: env.FMP_API_KEY || env.SIENA_MARKET_FMP_KEY || '', reserve: (scope, limit, at) => store.reserveMarketCall(scope, limit, at) });
}
