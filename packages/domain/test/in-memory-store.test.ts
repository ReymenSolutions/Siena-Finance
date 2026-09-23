import { InMemoryStore, runLedgerStoreContract } from '../src/testing';

runLedgerStoreContract('InMemoryStore', async () => {
  const store = new InMemoryStore();
  return { identity: store, store };
});
