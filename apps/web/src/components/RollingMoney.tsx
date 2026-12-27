import { money } from '../lib/money';
import { useCountTo } from '../lib/motion';

/** An amount that counts to its new value when something changes the price. */
export function RollingMoney({ value, currency }: { value: number; currency: string }) {
  const shown = useCountTo(value);
  return <>{money(shown === value ? value : Math.round(shown), currency)}</>;
}
