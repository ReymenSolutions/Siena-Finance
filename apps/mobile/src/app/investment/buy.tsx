import { useLocalSearchParams } from 'expo-router';
import { cleanParams } from '../../features/params';
import { TradeForm } from '../../features/trade-form';

/** siena://investment/buy?symbol=NBIS&quantity=1&price=239 */
export default function Buy() {
  return <TradeForm side="BUY" initial={cleanParams(useLocalSearchParams())} />;
}
