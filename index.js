/**
 * Host half of the background bundle.
 *
 * The capability is entirely visual and browser-owned: the Client module paints
 * the wallpaper, keeps the definitions in this browser's storage, and renders
 * the configuration page. The Host row exists so the Client bundle is composed
 * and served; it registers nothing and asks the model for nothing.
 */
export function apply() {}
