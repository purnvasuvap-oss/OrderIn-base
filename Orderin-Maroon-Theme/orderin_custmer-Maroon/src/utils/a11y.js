// GENERATED from shared/ui/a11y.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Keyboard access for clickable things that are not <button>s (cards, nav
 * icons, tabs): Enter or Space does what a click does.
 *   <div role="button" tabIndex={0} onClick={open} onKeyDown={activateOnKey}>
 */
export function activateOnKey(event) {
  if (event.target !== event.currentTarget) return; // a real control inside handles its own keys
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.currentTarget.click();
  }
}
