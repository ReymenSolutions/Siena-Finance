import { useSyncExternalStore } from 'react';
import { formatTimeAgo } from '../data/format';
import { useSession } from '../data/session';
import { Banner, Button, Divider, Text } from '../ui/primitives';
import { accountSyncStatus, isLinked, lastAccountSyncAt, onAccountSyncStatus, syncNow } from './account-sync';

/** Settings › Tu cuenta: where the data lives and how the last sync went. */
export function AccountSyncStatusRow() {
  const session = useSession();
  const status = useSyncExternalStore(onAccountSyncStatus, accountSyncStatus, accountSyncStatus);
  if (!session.account || session.status !== 'ready' || session.workspace?.kind !== 'PERSONAL') return null;
  const last = status.lastSyncAt ?? lastAccountSyncAt();
  const linked = isLinked();
  return (
    <>
      <Divider />
      <Text variant="label" tone="muted">Tus datos</Text>
      <Text variant="caption" tone="muted">
        {linked
          ? `Se guardan en tu cuenta y en este dispositivo.${last ? ` Última sincronización: ${formatTimeAgo(last).toLowerCase()}.` : ''}`
          : 'Todavía solo están en este dispositivo: al abrir Siena te preguntamos si quieres guardarlos en tu cuenta.'}
      </Text>
      {status.state === 'offline' || status.state === 'error' ? <Banner tone={status.state === 'offline' ? 'warning' : 'negative'}>{status.message}</Banner> : null}
      {linked ? (
        <Button
          kind="secondary"
          label="Sincronizar ahora"
          busy={status.state === 'syncing'}
          onPress={() => {
            if (session.status !== 'ready' || !session.syncCtx || !session.workspace) return;
            void syncNow({ services: session.services, syncCtx: session.syncCtx, workspace: session.workspace, user: session.user }).then((n) => n > 0 && session.refresh());
          }}
        />
      ) : null}
    </>
  );
}
