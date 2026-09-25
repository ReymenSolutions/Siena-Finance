import { router } from 'expo-router';

/**
 * Back after saving. A screen opened directly (deep link, Shortcut, reload)
 * has nothing to go back to; staying on a form that was just saved invites a
 * second, duplicate save, so go home instead.
 */
export function goBack(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
