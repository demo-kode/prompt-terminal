![Prompt Terminal for Obsidian. Ask your vault. See the source. A search finds the new survey date and links to the original trail notes.](./docs/overview.png)

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> &nbsp; · &nbsp;
  <a href="#bring-your-own-model"><strong>Models</strong></a> &nbsp; · &nbsp;
  <a href="#commands"><strong>Commands</strong></a> &nbsp; · &nbsp;
  <a href="#daily-notes"><strong>Daily notes</strong></a> &nbsp; · &nbsp;
  <a href="#privacy"><strong>Privacy</strong></a>
</p>

**Prompt Terminal** puts an AI agent in your Obsidian sidebar. Search old notes, follow citations and review proposed edits.

<details>
<summary><strong>See the sidebar</strong> · Welcome, slash commands and vault search</summary>

| Welcome | Commands | Search and citations |
| :---: | :---: | :---: |
| ![Optional PROMPT welcome and shortcuts](./docs/welcome.png) | ![Slash menu with the edit command selected](./docs/commands.png) | ![Activity log and a linked answer](./docs/search.png) |

*Captured in Obsidian with sample notes and a simulated response.*

</details>

## Quick start

1. **Install** on Obsidian desktop 1.11.4+. Copy `main.js`, `manifest.json` and `styles.css` from a [release](https://github.com/demo-kode/prompt-terminal/releases) or [local build](#build) into `.obsidian/plugins/prompt-terminal/` in your vault. Reload Obsidian and enable Prompt Terminal under **Community plugins**.
2. **Connect** a [model](#bring-your-own-model) and enable **On-demand vault search** for its profile.
3. **Ask** from the **P_** sidebar. Expand the activity log to see which notes the agent read.

> What did we decide last week? Cite the notes.

You can also ask for edits in plain language. Try “Add a period at the end of each of this week’s daily notes.” Review all changes together, then apply or dismiss. **Undo** restores the group.

## Bring your own model

Open **Settings → Prompt Terminal**. Use the default Codex profile or select a provider under **New profile** and click **Add**.

| Provider | Connect |
| --- | --- |
| <img src="./docs/providers/codex.svg" width="22" align="absmiddle" alt=""> &nbsp;**Codex** | Put the Codex CLI on PATH. Run `codex login` with file-based credentials. |
| <img src="./docs/providers/openai.svg" width="22" align="absmiddle" alt=""> &nbsp;**OpenAI** | Paste your OpenAI API key and click **Save key**. |
| <img src="./docs/providers/anthropic.svg" width="22" align="absmiddle" alt=""> &nbsp;**Anthropic** | Save your Anthropic API key to use Claude. |
| <img src="./docs/providers/ollama.svg" width="22" align="absmiddle" alt=""> &nbsp;**Ollama** | Start Ollama with a downloaded model. Keep the default URL for local use. |
| <img src="./docs/providers/compatible.svg" width="22" align="absmiddle" alt=""> &nbsp;**OpenAI-compatible** | Enter the **Base URL** and click **Save URL**. Add a key if required. |

In the **P_** sidebar, use `/model` to switch profiles, then choose a model. Use `/models` to stay on the same profile. If the list is unavailable, enter **Model ID** in settings.

| 1. Select a profile | 2. Choose a model |
| :---: | :---: |
| ![Example profile picker showing Codex, Ollama, Anthropic and OpenAI](./docs/profiles.png) | ![Model selector showing sample local models for Ollama](./docs/models.png) |

Choose a separate **Daily profile** for `/today` or leave it set to **Use chat model**. [Provider setup and permissions](./docs/access.md)

## Commands

Press <kbd>/</kbd> to browse, <kbd>↑</kbd> <kbd>↓</kbd> to navigate, <kbd>Tab</kbd> to complete and <kbd>Esc</kbd> to dismiss.

| Try | What it does |
| --- | --- |
| `/review @[[Plan.md]]` | Enable **Vault search and mentions** to review a specific note. |
| `/edit Turn next steps into a checklist` | Enable **Active note** to preview edits. Apply, dismiss or undo. |
| `/effort` | Adjust reasoning where supported. |
| `/commands` | Save a prompt shortcut for the current model. |
| `/new` · `/history` · `/compact` | Start fresh, resume a chat or continue from a summary. |

## Daily notes

Enable **Workflow sources** and select a work log with headings like `## 2026-06-12`. Run `/today` and confirm the receiving profile before sharing sources. Review changes or opt into automatic plain-text additions.

[Example template](./examples/Template.md) · [Workflow instructions](./examples/Workflow.md)

## Privacy

Note access starts off. **Active note** shares the path. Enable **Attach full active note** separately for each profile to include the text automatically. Search can request specific notes and snippets.

Your provider handles model discovery and prompts. Hosted services may require an account and charge fees. Codex uses local CLI credentials. Daily workflows can read a selected external log and run a configured local helper. Keys use SecretStorage. Chat history stays in plaintext on this device. No plugin telemetry. [Access details](./docs/access.md)

## Build

With Node 22, run `npm ci` and `npm run check`. Install the three files from `dist/`.

[MIT license](./LICENSE)
