### Fixed

- Fix a crash when a long press opens the message menu. The menu read `branchPoints` from the shared row object, which no longer has that field. The menu now uses the `branchable` prop, which already guards the other branch action.
- Make frosted blur clear instead of smoky. Lighter tints on the menu, composer, home pill, search results, header, and dialog; higher blur intensity; smaller blur reduction; blur only the target region. Turn off the noise and the overlay tint in the expo-blur patch. The two-blur budget and the ColorOS toggle are unchanged.
- Start the local engine first at app start, then load the first screen. Defer the other preference reads and model checks to the next frame. The engine still starts only after the app is in the foreground. Replace InteractionManager with requestAnimationFrame and setTimeout because React Native 0.88.1 has no InteractionManager.
- Make the chat open and close faster. Shorter open and close times, one shared close easing, and the chat content fades in earlier. The zoom now starts from the measured row instead of a full-width strip.
- Fix the engine reset: wait until the service stops instead of a fixed delay. Clean up predictive Back callbacks and chat motion timers on unmount. Fix a menu race where a cancelled action could still run after a replacement menu opened.

### Changed

- Dialog and capsule frost fills now both read from the motion tokens. The dialog uses the composer frost fill (0.24 dark / 0.34 light); the capsule uses the pill fill (0.18 dark / 0.28 light) when frost is shown. The values differ by surface by design.
