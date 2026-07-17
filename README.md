ChatGPT Chat Exporter
======================================

Description
---------------

Scroll ChatGPT chat and retrieve all the messages through javascript.
Export to a simple html+json and zip it.


Install steps
---------------

1. Unzip this folder somewhere permanent (don't delete it after — Chrome
   loads the extension directly from these files, it doesn't copy them).

2. Open Chrome and go to: chrome://extensions

3. Turn on "Developer mode" (toggle, top right of the page).

4. Click "Load unpacked" and select this folder (the one containing
   manifest.json).

5. The extension icon appears in your toolbar. If you don't see it, click
   the puzzle-piece icon in the toolbar and pin it.

To use it:
- Open your ChatGPT conversation, scroll to the bottom so it's fully loaded,
  and make sure the assistant has finished responding.
- Click the extension's toolbar icon.
- A small popup asks for an optional tag to label the export (e.g.
  "project-x") — leave it blank and press OK/Enter to skip.
- It then scrolls up through the whole conversation to load older messages.
- When done, it downloads a zip file:
    chatgpt-export-<tag->-<timestamp>.zip
  containing chatgpt-export-<tag->-<timestamp>.html (readable) and
  chatgpt-export-<tag->-<timestamp>.json (ready for parsing/DB import)
- You can watch progress in the page's DevTools console (F12 -> Console).

Nothing runs until you click the icon — there's no background activity
and no auto-run on page load.
