### Fixed

- Fix the pinned-agent open and close zoom so the animation starts from the cached tile rect, matches the measured frame size, and composites chat content without header overlap or a lower black bar.
- Restore the pure black AMOLED search page and keep the frosted blur search bar active when home search opens.
- Fix composer typing and word-wrap jumps by deduplicating line-wrap state updates, starting height transitions in layout effects, keeping TextInput height static during container resize, and memoizing ComposerFrost.
- Add monotonic transition sequence guards to liveZoom and LiveZoomScreen and defer chat mount past the initial zoom frames to prevent stutters and stale close callbacks under rapid open/close.
