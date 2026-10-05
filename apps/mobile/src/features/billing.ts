import { Linking, Platform } from 'react-native';
import { authCall } from './shortcuts-relay';

/** What the server offers for Siena+ by card (Stripe) and where this account stands. */
export interface BillingInfo {
  /** Card payments are on at this server and at least one plan can be bought. */
  readonly available: boolean;
  /** The prices configured in Stripe, in MXN; null when that plan cannot be offered right now. */
  readonly prices: { readonly monthly: Price | null; readonly annual: Price | null };
  /** Siena+ is being paid by card right now. */
  readonly paying: boolean;
  /** The account has a customer in Stripe: payments, invoices and the card can be managed. */
  readonly canManage: boolean;
  /** How it can be paid: by card with Stripe (renews by itself) and/or Mercado Pago (card, OXXO, SPEI; one period at a time). */
  readonly methods?: { readonly card: boolean; readonly mercadopago: boolean };
  /** Paying once (no renewal): a month, a year or, when the server sets its price, for life. */
  readonly oneTime?: {
    readonly available: boolean;
    readonly prices: { readonly monthly: Price; readonly annual: Price; readonly lifetime: Price | null };
    readonly methods: { readonly card: boolean; readonly mercadopago: boolean };
  };
}
export interface Price {
  readonly amount: number;
  readonly currency: string;
}

export type BillingInterval = 'monthly' | 'annual' | 'lifetime';
export type BillingMethod = 'card' | 'mercadopago';

/** A server without payments (or an older one) just says «no»: the screen falls back to promo codes. */
export const billingInfo = (): Promise<BillingInfo | null> => authCall<BillingInfo>('/billing').catch(() => null);

/** Opens the payment page (Stripe or Mercado Pago). Nothing is granted here: the plan changes when the provider confirms the payment to the server. */
export async function startCheckout(interval: BillingInterval, method: BillingMethod = 'card', renew = method === 'card'): Promise<void> {
  const { url } = await authCall<{ url: string }>('/billing/checkout', { method: 'POST', body: { interval, method, renew } });
  await goTo(url);
}

/** Stripe's customer portal: change the card, cancel, see invoices. */
export async function openBillingPortal(): Promise<void> {
  const { url } = await authCall<{ url: string }>('/billing/portal', { method: 'POST' });
  await goTo(url);
}

async function goTo(url: string): Promise<void> {
  if (Platform.OS === 'web') window.location.assign(url);
  else await Linking.openURL(url);
}
