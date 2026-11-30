### Changed

- Engine: rebase the six local patches onto upstream 0.81.3. All six apply clean with no conflicts. Upstream adds no new capability, so protocol-9 stays exactly 256 and no trim is needed.
- App: import upstream 0.81.3 over v0.81.2 (79 entries: 53 taken as-is, 15 merged, 9 added, 2 files with conflicts resolved). Upstream adds a "Keep working" button on plan-stopped rows. The fork keeps its own chat props and wrappers and adds the upstream callback and row id to them. The button uses the fork look: HeroUI tertiary button, catalog text, no new blur. The fork look stays: ColorOS toggle and frost, zoom open, predictive Back, Back handling, and avatars.
- App: raise Android versionCode to 10442. Upstream mobile version stays 1.4.15.
