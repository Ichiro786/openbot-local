### Changed

- Engine: rebase the six local patches onto upstream 0.82.0. Patch 0003 needed 4 hunks resolved (adjacent upstream insertions in acp-client, antigravity flavor, drain-scheduler); the other five apply clean. Upstream adds 28 capabilities, all since-10, so protocol-9 stays exactly 256 and no trim is needed.
- App: import upstream 0.82.0 over v0.81.3 (1405 entries: 863 taken as-is, 38 merged, 485 added, 5 deleted, 14 files with conflicts resolved). Upstream ships mobile v1.4.16: Wear OS app, voice shortcuts and voice model settings, workflow editor, live-updates settings text. The fork keeps its chat props and wrappers, ColorOS page animation, predictive Back, and the local engine start; upstream additions land behind the same rules. The fork look stays: ColorOS toggle and frost, zoom open, predictive Back, Back handling, and avatars.
- App: raise Android versionCode to 10443. Upstream mobile version moves to 1.4.16.
