import type { z } from 'zod';
import type { AccountId, AssetId } from '../../shared/ids';
import type { SyncMetadata, WorkspaceOwned } from '../../shared/sync';
import type { investmentStrategyRowSchema, investmentThesisRowSchema } from './schemas';

type OwnedFields = keyof SyncMetadata | keyof WorkspaceOwned | 'accountId' | 'assetId';
export type InvestmentPositionStrategy = Omit<z.infer<typeof investmentStrategyRowSchema>, OwnedFields> & SyncMetadata & WorkspaceOwned & {
  readonly accountId: AccountId | null; readonly assetId: AssetId;
};
export type InvestmentThesis = Omit<z.infer<typeof investmentThesisRowSchema>, OwnedFields> & SyncMetadata & WorkspaceOwned & {
  readonly accountId: AccountId | null; readonly assetId: AssetId;
};
