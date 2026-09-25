// Static images bundled by Metro (import logo from '…/logo.png').
declare module '*.png' {
  import type { ImageSourcePropType } from 'react-native';
  const source: ImageSourcePropType;
  export default source;
}
