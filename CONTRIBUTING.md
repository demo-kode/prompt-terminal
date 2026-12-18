# Contributing to Prompt Terminal

Use Node 22. Install the locked dependencies with `npm ci`, then run `npm run check` to build, test and audit the release files.

For a manual check, copy the three files in `dist/` to `.obsidian/plugins/prompt-terminal/` in a disposable desktop vault and reload Obsidian. Use sample notes and a test provider. Check both the settings tab and `/settings` if you change controls.

Add regression tests for provider responses, permission changes and note edits. Verify that switching providers preserves the confirmation step, a cancelled request leaves notes unchanged, and applying and undoing an edit restores the original text.

In bug reports, include your OS, Obsidian and plugin versions, provider type, and the smallest set of steps that reproduce the issue. Remove credentials, note contents, local paths and chat transcripts before sharing logs.

## Release verification

Push a numeric tag matching the manifest version, such as `0.1.2`. The **Verify and attest plugin** workflow builds and tests the tag on Linux, then signs the release file digests. It does not publish a release.

Before attaching the three files from `dist/` to a GitHub release, verify each one with `gh attestation verify dist/main.js --repo demo-kode/prompt-terminal`, substituting `styles.css` and `manifest.json` for the other files. If verification fails, check the tag and rebuild from a clean checkout.
