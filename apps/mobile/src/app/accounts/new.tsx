import type { AccountType } from '@siena/domain';
import { useLocalSearchParams } from 'expo-router';
import { AccountForm } from '../../features/account-form';

export default function NewAccount() {
  const { type } = useLocalSearchParams<{ type?: AccountType }>();
  return <AccountForm initialType={type} />;
}
