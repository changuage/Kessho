/**
 * A live REC player can alternate a touch audition and physical voice keys
 * without clicking an unrelated control to reclaim focus. This exception is
 * intentionally limited to the exact audition button, never general buttons,
 * text/value inputs, modifier shortcuts, or dialogs.
 */
export function allowsArmedDrumAuditionShortcut(
  event: Pick<KeyboardEvent, 'target' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
  armed: boolean,
  voiceKey: boolean,
): boolean {
  if (!armed || !voiceKey || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  const { target } = event;
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, [contenteditable="true"], [role="slider"], dialog, [role="dialog"]')) return false;
  return Boolean(target.closest('.drum-root button.vc-trigger-sm[data-voice]:not(:disabled)'));
}
