export function isComposingKey(event: KeyboardEvent): boolean {
  // Safari can clear isComposing before the keydown that confirms composition.
  return event.isComposing || event.keyCode === 229;
}
