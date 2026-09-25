import { Redirect, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../data/session';
import { LockGate } from '../features/lock';
import { ToastProvider } from '../ui/feedback';
import { Loading, Text } from '../ui/primitives';
import { usePalette } from '../ui/theme';

function Gate() {
  const session = useSession();
  const p = usePalette();
  const path = usePathname();
  if (session.status === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg, justifyContent: 'center' }}>
        <Loading />
      </View>
    );
  }
  if (session.status === 'error') {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg, justifyContent: 'center', padding: 24 }}>
        <Text variant="heading">No pudimos abrir tus datos.</Text>
        <Text tone="muted">Tus datos no se modificaron. Detalle: {session.error}</Text>
      </View>
    );
  }
  if (session.status === 'onboarding' && path !== '/onboarding') return <Redirect href="/onboarding" />;
  return (
    <LockGate>
      <StatusBar style={p.scheme === 'dark' ? 'light' : 'dark'} />
      <ToastProvider>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
          {['expense/new', 'income/new', 'transfer/new', 'quick', 'investment/buy', 'investment/sell', 'investment/dividend', 'frequent'].map((name) => (
            <Stack.Screen key={name} name={name} options={{ presentation: 'modal' }} />
          ))}
        </Stack>
      </ToastProvider>
    </LockGate>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <Gate />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
