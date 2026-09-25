import { useLocalSearchParams } from 'expo-router';
import { cleanParams } from '../../features/params';
import { TradeForm } from '../../features/trade-form';

export default function Sell() {
  return <TradeForm side="SELL" initial={cleanParams(useLocalSearchParams())} />;
}
