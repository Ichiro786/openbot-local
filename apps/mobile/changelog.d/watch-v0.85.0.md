### Changed

- Import upstream mobile changes v0.84.0..v0.85.0 (497 entries). The fork's look is unchanged: ColorOS toggle and frost, zoom open, predictive Back, avatars. Icon weight stays at strokeWidth 2.
- versionName 1.4.16 / versionCode 10446.
- The fork reply-playback tick is kept as-is; the fork settle-wait chat glide is kept over upstream's direct scroll. The fork hoisted activitySpec guard is kept. The TurnFailure notice keeps the fork entrance animation and gains the upstream retry props.

### Added

- Retry button on a failed turn, with a "Retry on..." backup model choice. The server must also be on the new version.
- Agent requests in one card above the message box.
- Prompt cache hit rate below the token total and for each model in the agent usage report.
- Direct native team transport, with no hidden web page per server. It uses less memory with many servers, and the first data of a server can show sooner.
- Message search in a worker thread.
- Live Activity pushes over the host live socket.
- Server list on the account connection that it keeps open, so it sends fewer requests to the account service.

### Fixed

- After you send a message, it no longer disappears for a moment and shows again with a second scroll. When an agent's reply starts, its bubble shows at once. When a reply is complete, the chat no longer jumps down.
- An old message that you sent no longer stays at the bottom of an agent chat as if you just sent it.
- With the sort "Unread in a group", an unread chat in a folder now stays in its folder.
- The agent list on Home keeps its order while your finger is on it and while it scrolls.
- An app or provider sign-in now accepts a pasted address that starts without `http://`.
- On the "Backup models" screen of a "Workspace only" agent, a backup model that cannot run with this setting now shows "Does not work with Workspace only · skipped".
- When the server does not open a popup window from a page in the agent's browser, the browser screen now tells you why.
- The chat stays in place after a click while an agent works.
