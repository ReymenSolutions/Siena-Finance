import type { ErrorInfo, ReactNode } from 'react';
import { Component } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { reportClientError } from '../features/client-log';
import { diag } from '../features/diag';

/**
 * Last line of defense: an error while drawing a screen shows what happened
 * and a way out, instead of a blank (black) page. Plain components only: the
 * theme or the session may be what failed.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportClientError('boundary', error);
    diag('error al dibujar', `${error.name}: ${error.message} ${info.componentStack?.split('\n').slice(0, 3).join(' ') ?? ''}`);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <View style={{ flex: 1, backgroundColor: '#0B0D0E', justifyContent: 'center', padding: 24, gap: 12 }}>
        <Text style={{ color: '#F5F5F5', fontSize: 20, fontWeight: '700' }}>Algo falló al mostrar Siena.</Text>
        <Text style={{ color: '#A1A1AA', fontSize: 14 }}>Tus datos no se modificaron. Detalle: {error.name}: {error.message}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => (Platform.OS === 'web' ? window.location.reload() : this.setState({ error: null }))}
          style={{ backgroundColor: '#B8F23A', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 8 }}
        >
          <Text style={{ color: '#0B0D0E', fontSize: 16, fontWeight: '700' }}>Recargar</Text>
        </Pressable>
        {Platform.OS === 'web' ? <Text style={{ color: '#71717A', fontSize: 12 }}>Registro de diagnóstico: siena.reymen.mx/diag.html</Text> : null}
      </View>
    );
  }
}
