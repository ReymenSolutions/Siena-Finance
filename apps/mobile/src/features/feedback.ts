import Constants from 'expo-constants';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { authCall } from './shortcuts-relay';

/**
 * «Enviar comentario»: a bug or a suggestion for whoever runs this Siena,
 * with an optional screenshot. Nothing financial is attached by itself: only
 * what the person writes and the picture they choose.
 */

export type FeedbackKind = 'BUG' | 'IDEA' | 'OTHER';

export interface Screenshot {
  /** For the preview. */
  readonly uri: string;
  readonly type: 'image/jpeg' | 'image/png';
  readonly base64: string;
  /** Width / height, to show it at its own shape. */
  readonly aspect: number;
}

/** What the server accepts (≈3.6 MB of picture). */
const MAX_BASE64 = 4_800_000;
/** Screenshots are shrunk to this many pixels on the long side (enough to read any screen). */
const MAX_SIDE = 1600;

/** On the web, a phone screenshot (PNG, several MB) becomes a lighter JPEG before sending. */
async function shrinkOnWeb(uri: string): Promise<{ base64: string; type: 'image/jpeg' } | null> {
  if (typeof document === 'undefined') return null;
  const img = new window.Image();
  img.src = uri;
  await img.decode();
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL('image/jpeg', 0.72);
  return { base64: data.slice(data.indexOf(',') + 1), type: 'image/jpeg' };
}

/** Lets the person choose a screenshot from their photos. Null when cancelled. */
export async function pickScreenshot(): Promise<Screenshot | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, base64: true, allowsEditing: false });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  let base64 = asset.base64 ?? '';
  let type: Screenshot['type'] = asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  if (Platform.OS === 'web') {
    const small = await shrinkOnWeb(asset.uri).catch(() => null);
    if (small) ({ base64, type } = small);
  }
  if (!base64) throw new Error('No se pudo leer la imagen.');
  if (base64.length > MAX_BASE64) throw new Error('La captura es muy pesada. Prueba con otra o recórtala.');
  return { uri: asset.uri, type, base64, aspect: asset.width && asset.height ? asset.width / asset.height : 0.5 };
}

export function appVersion(): string {
  return Constants.expoConfig?.version ?? 'desconocida';
}

function platformLabel(): string {
  if (Platform.OS !== 'web') return `${Platform.OS} ${String(Platform.Version)}`;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const device = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'web';
  const installed = typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches;
  return `web · ${device}${installed ? ' · app instalada' : ''}`;
}

export function sendFeedback(input: { kind: FeedbackKind; message: string; screen?: string; image?: Screenshot | null }): Promise<{ id: string }> {
  return authCall<{ id: string }>('/feedback', {
    method: 'POST',
    body: {
      kind: input.kind,
      message: input.message.trim(),
      ...(input.screen?.trim() ? { screen: input.screen.trim().slice(0, 120) } : {}),
      appVersion: appVersion(),
      platform: platformLabel().slice(0, 60),
      ...(input.image ? { image: { type: input.image.type, data: input.image.base64 } } : {}),
    },
  });
}

export interface FeedbackItem {
  readonly id: string;
  readonly kind: FeedbackKind;
  readonly message: string;
  readonly screen: string | null;
  readonly appVersion: string | null;
  readonly platform: string | null;
  readonly hasImage: boolean;
  readonly status: 'NEW' | 'READ' | 'DONE';
  readonly createdAt: string;
  readonly from: { readonly name: string; readonly email: string } | null;
}

export const FEEDBACK_KIND_LABEL: Record<FeedbackKind, string> = { BUG: 'Fallo', IDEA: 'Sugerencia', OTHER: 'Otro' };
