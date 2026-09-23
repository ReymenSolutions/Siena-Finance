import type { IdGenerator } from '../shared/ids';
import type { Clock } from '../shared/sync';
import type { LedgerStore } from './repositories';

export interface LedgerServiceDeps {
  readonly store: LedgerStore;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}
