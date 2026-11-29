### Changed

- Engine: rebase the six local patches onto upstream 0.81.2. All six apply clean with no conflicts. Upstream adds one capability, provider-many-accounts-v2, at V10 only, so protocol-9 stays exactly 256 and no trim is needed.
- App: import upstream 0.81.2 over v0.81.1 (106 files). Upstream now ships the features the fork had forward-ported (go-away, resume-from, ingress routes, listed owner transfers, host-waiting capabilities, account access tokens), so those files now match upstream exactly. The fork look stays: ColorOS toggle and frost, zoom open, predictive Back, Back handling, and avatars. Upstream changes are logic and safe-area only: short access tokens for account requests, steady composer field while typing, Android dictation that runs until Stop, plan-limit rows for accounts with no usage reading, and iPad corner-safe-area bars.
- App: raise Android versionCode to 10441. Upstream mobile version stays 1.4.15.
