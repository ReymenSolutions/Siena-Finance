import { useLocalSearchParams } from 'expo-router';
import { cleanParams } from '../../features/params';
import { TransactionForm } from '../../features/transaction-form';

export default function NewIncome() {
  return <TransactionForm kind="INCOME" initial={cleanParams(useLocalSearchParams())} />;
}
