import { MonitoringForeground } from '../features/monitoring-foreground';
import "../polyfills";
import { Redirect, router, usePathname } from "expo-router";
import { Stack } from "expo-router/js-stack";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider, useSession } from "../data/session";
import { AppTabBar } from "../features/app-tab-bar";
import { LockGate } from "../features/lock";
import { AutoPostAgent } from "../features/auto-post";
import { InboxSync } from "../features/inbox-sync";
import { registerServiceWorker } from "../features/pwa";
import { installDiag } from "../features/diag";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { SyncAgent } from "../features/sync";
import { AccountSyncAgent } from "../features/account-sync-agent";
import { AppRefreshProvider } from "../features/app-refresh";
import { NotificationPopups } from "../features/notifications";
import { OfflineBar } from "../features/offline";
import { TourProvider } from "../features/tour";
import { ToastProvider } from "../ui/feedback";
import { Button, Text } from "../ui/primitives";
import { SienaLoader } from "../ui/SienaLoader";
import { usePalette } from "../ui/theme";

registerServiceWorker();
installDiag();

/** Sections opened from the tabs keep the bottom bar (Inversiones, Cuentas, Deudas…); forms and modals do not. */
const SECTIONS = /^\/(investments|watchlist|stock\/[^/]+|asset\/[^/]+|accounts|debts|goals|calendar|stats|recurring|safe-to-spend)(\/[^/]+)?$/;
const TAB_PATHS: Record<string, string> = { index: "/", movements: "/movements", budget: "/budget", more: "/more" };
const showsTabBar = (path: string) => SECTIONS.test(path) && !/\/(new|edit)$/.test(path);

function Gate() {
  const session = useSession();
  const p = usePalette();
  const path = usePathname();
  // The one outline color of fields and buttons on the web (see public/index.html).
  useEffect(() => {
    if (Platform.OS === "web") document.documentElement.style.setProperty("--siena-focus", p.accentInk);
  }, [p.accentInk]);
  if (session.status === "loading") {
    return <SienaLoader />;
  }
  if (session.status === "signedOut") {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: p.bg,
          justifyContent: "center",
          padding: 24,
        }}
      >
        <Text variant="heading">Inicia sesión para ver tus datos</Text>
        <Text tone="muted">
          No hay una sesión abierta en este dispositivo. Tus datos siguen
          guardados en tu cuenta.
        </Text>
        <View style={{ marginTop: 16, gap: 8 }}>
          <Button
            label="Iniciar sesión"
            onPress={() => window.location.replace("/login/")}
          />
          <Button kind="ghost" label="Reintentar" onPress={() => session.restart()} />
        </View>
      </View>
    );
  }
  if (session.status === "error") {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: p.bg,
          justifyContent: "center",
          padding: 24,
        }}
      >
        <Text variant="heading">No pudimos abrir tus datos.</Text>
        <Text tone="muted">
          Tus datos no se modificaron. Detalle: {session.error}
        </Text>
        {Platform.OS === "web" ? (
          <Text variant="caption" tone="faint" style={{ marginTop: 8 }}>
            Si Siena está abierta en otra pestaña o ventana, ciérrala y vuelve a
            intentar.
          </Text>
        ) : null}
        <View style={{ marginTop: 16 }}>
          <Button label="Reintentar" onPress={() => session.restart()} />
        </View>
      </View>
    );
  }
  if (session.status === "onboarding" && path !== "/onboarding")
    return <Redirect href="/onboarding" />;
  return (
    <LockGate>
      <StatusBar style={p.scheme === "dark" ? "light" : "dark"} />
      <ToastProvider aboveTabBar={showsTabBar(path) || Object.values(TAB_PATHS).includes(path)}>
        <AppRefreshProvider>
          <TourProvider>
          <View style={{ flex: 1 }}>
          <View style={{ flex: 1 }}>
          <Stack
            screenOptions={{
              headerShown: false,
              // flex + overflow: on the web, when the stack fills the whole page (the PWA on iPhone) the JS
              // stack would otherwise let each screen grow to its content and hand scrolling to <body>,
              // which never scrolls here, so nothing below the fold could be reached.
              cardStyle: { backgroundColor: p.bg, flex: 1, overflow: "hidden" },
              // Every screen glides in from the right and back out again; modals rise from the bottom.
              // On the web the screens move with CSS (ui/MotionCard); the native app uses the stack's own motion.
              animation: Platform.OS === "web" ? "none" : "slide_from_right",
              detachPreviousScreen: Platform.OS !== "web",
              gestureEnabled: true,
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="onboarding"
              options={{ gestureEnabled: false, animation: "fade" }}
            />
            {[
              "expense/new",
              "income/new",
              "transfer/new",
              "quick",
              "gasto-rapido",
              "ingreso-rapido",
              "investment/buy",
              "investment/sell",
              "investment/dividend",
              "frequent",
              "frequent-edit",
            ].map((name) => (
              <Stack.Screen
                key={name}
                name={name}
                options={{ presentation: "modal", animation: Platform.OS === "web" ? "none" : "slide_from_bottom" }}
              />
            ))}
          </Stack>
          </View>
          {showsTabBar(path) ? <AppTabBar active={null} tour={false} onSelect={(name) => router.navigate(TAB_PATHS[name] as never)} /> : null}
          </View>
          </TourProvider>
        </AppRefreshProvider>
        <NotificationPopups />
        <OfflineBar />
        <InboxSync />
        <MonitoringForeground />
        <SyncAgent />
        <AccountSyncAgent />
        <AutoPostAgent />
      </ToastProvider>
    </LockGate>
  );
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <SessionProvider>
          <Gate />
        </SessionProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
