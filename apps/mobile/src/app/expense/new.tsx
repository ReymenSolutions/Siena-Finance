import { useLocalSearchParams } from 'expo-router';
import { cleanParams } from '../../features/params';
import { TransactionForm } from '../../features/transaction-form';

/** siena://expense/new?amount=340&merchant=Pemex — opens a pre-filled form, never saves by itself (spec §192). */
export default function NewExpense() {
  return <TransactionForm kind="EXPENSE" initial={cleanParams(useLocalSearchParams())} />;
}
