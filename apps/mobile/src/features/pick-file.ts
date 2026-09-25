import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

/** Lets the user choose a file and returns its text, or null if cancelled. */
export async function pickTextFile(mimeTypes: string[] = ['application/json', 'text/plain', '*/*']): Promise<{ name: string; text: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: mimeTypes, copyToCacheDirectory: true, multiple: false });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  if (Platform.OS === 'web' && asset.file) return { name: asset.name, text: await asset.file.text() };
  return { name: asset.name, text: await new File(asset.uri).text() };
}
