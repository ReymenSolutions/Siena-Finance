import { router } from 'expo-router';

/**
 * Back after saving. A screen opened directly (deep link, Shortcut, reload)
 * has nothing to go back to; staying on a form that was just saved invites a
 * second, duplicate save, so go home instead.
 */
export function goBack(): void {
  const exit = currentExit;
  const go = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // The screen on top slides out first (web), then the navigation follows.
  if (exit) void exit().then(go);
  else go();
}

let currentExit: (() => Promise<void>) | null = null;

/** The screen on top registers how it leaves (an animation); returns the way to unregister. */
export function registerExit(exit: () => Promise<void>): () => void {
  currentExit = exit;
  return () => {
    if (currentExit === exit) currentExit = null;
  };
}
