# Contributing to Prompt Terminal

Use Node 22. Install the locked dependencies with `npm ci`, then run `npm run check` to build, test and audit the release files.

For a manual check, copy the three files in `dist/` to `.obsidian/plugins/prompt-terminal/` in a disposable desktop vault and reload Obsidian. Use sample notes and a test provider. Check both the settings tab and `/settings` if you change controls.

Add regression tests for provider responses, permission changes and note edits. Verify that switching providers preserves the confirmation step, a cancelled request leaves notes unchanged, and applying and undoing an edit restores the original text.

In bug reports, include your OS, Obsidian and plugin versions, provider type, and the smallest set of steps that reproduce the issue. Remove credentials, note contents, local paths and chat transcripts before sharing logs.
