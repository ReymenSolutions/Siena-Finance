import type { PortfolioReport } from './portfolio-schemas';
/** No recommended size without an explicit target; all money arithmetic is bigint. */
export function constrainPositionSize(boundary: PortfolioReport['risk']['boundaries'][number], requestedSizeMinor: string | null): string | null {
  if (boundary.blocked || requestedSizeMinor === null) return null;
  const requested = BigInt(requestedSizeMinor), max = BigInt(boundary.maxAllowedSizeMinor);
  return (requested < max ? requested : max).toString();
}
