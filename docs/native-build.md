# App nativa (iPhone / Android) con EAS

Expo Go sirve para probar, pero algunas funciones necesitan la app compilada: **notificaciones push** (compras de Apple Pay, alertas), ícono y pantalla de arranque propios, y en el futuro widgets y Siri. El proyecto ya está preparado; solo falta tu cuenta.

## Lo que ya está listo

- `apps/mobile/eas.json` con tres perfiles:
  - `development`: app de desarrollo (incluye `expo-dev-client`) para instalar en tu iPhone.
  - `preview`: build interna para probar como la versión final.
  - `production`: para TestFlight / App Store (número de build automático).
- Ícono, ícono adaptable de Android y pantalla de arranque con el logo de Siena, en claro y oscuro (`expo-splash-screen`).
- Permisos con texto en español: Face ID, cámara (recibos y QR de invitaciones), fotos.
- Notificaciones: ícono monocromo y color de acento en Android. El registro del token push ya está en la app (`features/inbox-sync.tsx`) y las notificaciones son **discretas por defecto**.
- `bundleIdentifier` / `package`: `app.siena.finance` (cámbialo si prefieres otro antes del primer build).

## Pasos (en tu computadora)

Requisitos: cuenta de Expo (gratis) y, para iPhone, **Apple Developer Program** (99 USD/año).

```sh
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest init              # crea el proyecto y escribe extra.eas.projectId en app.json
npx eas-cli@latest build --profile development --platform ios
```

EAS te pedirá iniciar sesión con tu Apple ID y creará certificados y perfiles solo. Al terminar, abre el enlace en el iPhone para instalar la app (activa «Modo de desarrollador» en Ajustes → Privacidad y seguridad si iOS lo pide). Luego:

```sh
npx expo start --dev-client           # en la misma red que el iPhone
```

Para TestFlight:

```sh
npx eas-cli@latest build --profile production --platform ios
npx eas-cli@latest submit --platform ios
```

## Cifrado y App Store

Siena usa HTTPS y además cifrado propio de extremo a extremo para la sincronización (XChaCha20-Poly1305, PBKDF2) con bibliotecas estándar. En App Store Connect, en **Cumplimiento de exportación**, responde según esa descripción; por eso `ITSAppUsesNonExemptEncryption` no se fija en `app.json` (lo decides tú al publicar).

## Después (requiere la app compilada)

- **Widgets** (saldo seguro para gastar en la pantalla de inicio) y **Siri / App Intents** («Oye Siri, registra un gasto en Siena»): necesitan un *target* nativo adicional (por ejemplo con `@bacons/apple-targets`). Se agregarán cuando exista el primer build de desarrollo, para poder probarlos en el iPhone.
