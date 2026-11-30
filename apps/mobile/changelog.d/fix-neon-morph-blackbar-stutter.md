### Fixed

- Fix the pinned-agent open and close zoom so the animation starts from the cached tile rect, matches the measured frame size, and composites chat content without header overlap or a lower black bar.
- Add monotonic transition sequence guards to liveZoom and LiveZoomScreen and defer chat mount past the initial zoom frames to prevent stutters and stale close callbacks under rapid open/close.
