import { Image } from 'react-native';
import sienaDark from '../../assets/brand/siena-icon-dark.png';
import sienaLight from '../../assets/brand/siena-icon-light.png';
import sienaMain from '../../assets/brand/siena-icon-main.png';
import { usePalette } from './theme';

/**
 * Siena logo. `main` (lime tile) is the brand mark shown when the app opens
 * (app icon, splash, loader, login); `theme` follows the colour scheme: the
 * white tile in light mode, the dark glowing tile in dark mode.
 */
export function SienaLogo({ variant = 'theme', size = 44 }: { variant?: 'theme' | 'main'; size?: number }) {
  const p = usePalette();
  const source = variant === 'main' ? sienaMain : p.scheme === 'dark' ? sienaDark : sienaLight;
  return <Image source={source} style={{ width: size, height: size }} accessibilityLabel="Siena" accessibilityIgnoresInvertColors />;
}
