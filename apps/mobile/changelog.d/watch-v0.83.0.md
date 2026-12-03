### Changed

- Import upstream mobile changes v0.82.0..v0.83.0 (1183 entries). The fork's look is unchanged: ColorOS toggle and frost, zoom open, predictive Back, avatars. Icon weight stays at strokeWidth 2.
- versionName 1.4.16 / versionCode 10444.
- Fix the Android build for the new browser-keys module: rename the view property `enabled` to `keysEnabled` because it clashes with the Android `View.setEnabled` method. The JavaScript prop name stays `enabled`.
- Take upstream's lucide-react-native patch so the bundler finds the `lucide-react-native/context` export. The patch adds only the export entry.
- Fix a duplicate Button import in the browser screen and the chat message list: keep the fork's shared Button and drop Button from the heroui-native import in both files.

### Added

- Chrome extension sign-in screen: sign in with the app by tapping the matching number.
- Search inside one thread: pick a target agent, then search only that thread.
- Voice conversations continue across screens with a floating tab; on iPhone they continue in the Dynamic Island and on the Lock Screen.
- Android tablets and open foldables show the iPad layout in portrait and landscape.
- Thai language support.
- Android Live Updates in the status bar and on the lock screen.
