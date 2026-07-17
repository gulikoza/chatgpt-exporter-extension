# ChatGPT Chat Exporter

A small, local-only Chrome extension that scrolls through a long ChatGPT
conversation, forces all the lazily-loaded messages to mount, and exports
the full chat as HTML + JSON.

## Why

ChatGPT unmounts older messages from the DOM once a conversation gets long
enough. Because of this, most export methods — browser extensions, "Save
Page As", copy-paste — silently skip messages instead of capturing the full
conversation.

See this discussion for more context:
[r/ChatGPT — "Warning: ChatGPT long chats may not copy or export"](https://old.reddit.com/r/ChatGPT/comments/1tb6dt6/warning_chatgpt_long_chats_may_not_copy_or_export)

This extension is based on a script originally posted by u/PassionateConcern
in that thread. The original didn't work for me — the window never
scrolled, since ChatGPT's message list scrolls an inner container, not the
page itself — so it's been rewritten and extended (with Claude's help) to:

- scroll the *actual* scrollable container, not the window
- wait for lazy-loaded content to settle instead of guessing on a fixed delay
- merge newly-revealed messages into the correct chronological order, even
  if the browser mounts/unmounts message nodes in a non-obvious order
- export as clean HTML *and* structured JSON, zipped into a single download

## Features

- **One click, no auto-run.** Nothing executes until you click the toolbar
  icon — there's no content script running in the background or on page
  load.
- **Optional tag.** A quick prompt lets you label the export (e.g.
  `project-x`) so files are easier to tell apart later.
- **Single zip download.** No "allow multiple downloads" prompt — you get
  one `.zip` containing both files.
- **Structured JSON included.** No fragile HTML-scraping needed afterward —
  the JSON is built straight from the same data used to render the HTML.
- **Readable HTML.** Clean, styled output with anchors per message
  (`#msg-12`) for easy linking/reference.

## Install

This isn't published to the Chrome Web Store — it's loaded locally as an
unpacked extension.

1. Clone or download this repo somewhere permanent. (Chrome loads the
   extension directly from these files — don't delete the folder after
   installing.)
2. Go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select this folder (the one containing
   `manifest.json`).
5. Pin the extension icon from the puzzle-piece menu in the toolbar if it's
   not already visible.

## Usage

1. Open your ChatGPT conversation. Scroll to the bottom so it's fully
   loaded, and make sure the assistant has finished responding.
2. Click the extension's toolbar icon.
3. A popup asks for an optional tag. Type one, or leave it blank and press
   OK/Enter to skip.
4. The script scrolls up through the whole conversation to force older
   messages to load, then scrolls back down when it's done.
5. It downloads one file:

   ```
   chatgpt-export-<tag->-<timestamp>.zip
   ```

   containing:

   - `chatgpt-export-<tag->-<timestamp>.html` — a readable, styled export
     you can open in any browser
   - `chatgpt-export-<tag->-<timestamp>.json` — structured data (`role`,
     `text`, `html` per message) ready to parse or load into a database

You can watch progress in the page's DevTools console (`F12` → Console) —
it logs each scroll step and how many new messages were captured.

## Repo contents

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3) |
| `background.js` | Service worker — only wires up the toolbar click |
| `exporter.js` | The actual scroll/capture/export logic, injected on click |

## Known limitations

- Depends on ChatGPT's current DOM structure (message container class
  names, scroll behavior, etc.). If OpenAI changes their frontend, the
  scroll-container detection or message selector may need updating.
- Not affiliated with or endorsed by OpenAI.
- Tested on standard ChatGPT web conversations; branching/regenerated
  message history (alternate responses) isn't specifically handled.

## License

No license specified.
