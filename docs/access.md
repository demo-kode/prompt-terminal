# Connections and access

## Pick a provider

| Profile             | Setup                                                                                                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex               | Put `codex` on PATH with symlink support. Use a CLI with App Server and dynamic tools. Run `codex login` using file-based credential storage. The plugin starts `codex` with a temporary home and links the CLI login file. Model shell access is disabled. |
| Ollama              | Start Ollama with a downloaded model. Add a profile, keep `http://localhost:11434` for a local server and use `/list` to check installed models.                                                                                                            |
| OpenAI or Anthropic | Add a profile and save the provider's API key. Model lists and chat use the provider's API.                                                                                                                                                                 |
| OpenAI-compatible   | Enter the server's API base URL, including the version if required. Use HTTPS or loopback HTTP. Click **Save URL** before saving a key. Keep credentials out of URLs. Changing the URL disconnects the saved key.                                           |

Use the model dropdown or enter a model ID in settings. Remote services receive prompts, conversation context and requested note data under their own retention and pricing terms. Codex uses native lookup tools. Other models must follow a text request format. If a model cannot search reliably, attach a note explicitly. Each lookup may add another request.

## Control what the agent sees

- **On-demand vault search** applies to one profile and endpoint in this vault. The model can list Markdown paths, search locally across dates, and read notes in chunks. Search returns up to eight snippets per page. Hidden paths, linked folders, symbolic links and multiply linked files are excluded. The activity log identifies each shared path and the source of each snippet. It omits snippet text.
- **Active note** and **Vault search and mentions** are vault-wide settings. Active note shares the path. **Attach full active note** is a separate permission for each profile and endpoint. It includes unsaved text in ordinary prompts. Disabling search never turns that on. Explicit edits, mentions and on-demand reads can still share text. Type `@` and press Tab to attach a file. Use `/send` to skip new note attachments. Existing conversation history may still contain note text.
- **Workflow sources** sends the target daily note or template, dated log section, instructions and extra sources to the daily profile. Before reading sources, the plugin asks you to confirm the recipient on first use and when it changes. Disable Workflow sources to clear that approval. Daily requests start without chat history. If on-demand lookup is used, applying the result always requires review. Choose a separate file for the log. A log with an unfinished code fence in the requested section is omitted with a warning.
- The desktop plugin checks a vault-specific configuration file in `~/.prompt-terminal/` for local defaults and an optional trusted context executable. This is unnecessary for normal use. With workflow access, a configured helper runs as your OS user after a SHA-256 check. Its output is sent to the daily model. Only trust helpers you have inspected. Notes cannot select executables.

## Keep control of changes

Plain chat can propose changes to up to 20 existing notes from the current request. Targets must come from the active note, explicit mentions or permitted lookup results. Simple appends need only paths. For “this week,” daily lookup uses your configured folder, filename format and time zone from Monday through today. Review every proposed edit before applying the group. If a note changed, request a fresh proposal.

Automatic daily updates are limited to plain additions in simple notes. Structured changes and edits to complex notes require review. Review the diff before applying. Check generated embeds and syntax that other plugins may execute. If the target changed, refresh the request. Undo works while the result is visible and the note is unchanged. Undoing a newly created daily note moves it to trash.

Settings and history are device-local except for appearance. Use settings to delete history. `/clear` clears the display only. Interrupted replies are incomplete. Check the connection and retry manually.
