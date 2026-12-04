### Fixed

- Fix a crash when a long press opens the message menu. The menu now uses the `branchable` prop instead of a field the shared row object no longer has.
- Make frosted blur clear instead of smoky on Android. Lighter tints, higher intensity, and blur only the target region on the menu, composer, home pill, search results, header, and dialog. The expo-blur patch no longer adds noise or an overlay tint. The ColorOS toggle and the two-blur budget are unchanged.
- Start the local engine first at app start and defer the other preference reads to the next frame, so the first screen appears sooner.
- Make the chat open and close faster with shorter times, one shared close easing, and earlier content fade-in. The zoom now starts from the measured row.
- Fix the engine reset to wait until the service stops, clean up predictive Back callbacks and chat motion timers, and fix a menu race where a cancelled action could still run.
