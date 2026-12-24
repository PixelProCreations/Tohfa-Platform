/**
 * Which `KeyboardAvoidingView` behaviour every farmer form uses -- the one shared place, instead
 * of the per-screen `Platform.OS === 'ios' ? 'padding' : undefined` each form used to repeat.
 * (Kept in the farmer role rather than @tohfa/mobile-ui so the many tests that mock that package
 * wholesale need no change.)
 *
 * Why Android is not `undefined` any more: the app runs edge-to-edge (RN 0.88,
 * `edgeToEdgeEnabled=true`, targetSdk 36). On Android 15+ an edge-to-edge window is never
 * resized for the soft keyboard, so `android:windowSoftInputMode="adjustResize"` in the manifest
 * does nothing and a form wrapped in `behavior={Platform.OS === 'ios' ? 'padding' : undefined}`
 * had NO keyboard handling at all: the keyboard simply covered the last fields and the footer.
 *
 * 'padding' is safe on older Android too: KeyboardAvoidingView pads by how far the keyboard
 * overlaps its own frame, which is zero when the system already resized the window.
 */
export type FormKeyboardBehavior = 'padding' | 'height' | 'position';

export function formKeyboardBehavior(_platform: string): FormKeyboardBehavior {
  return 'padding';
}
