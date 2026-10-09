import { InMemoryStore, runIntelligenceStoreContract } from '../src/testing';
runIntelligenceStoreContract('InMemoryStore', async () => { const s = new InMemoryStore(); return { store: s, identity: s }; });
