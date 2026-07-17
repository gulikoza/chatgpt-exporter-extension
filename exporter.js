(() => {
  const delay = (ms) => new Promise(r => setTimeout(r, ms));

  // --- Minimal ZIP writer (stored/uncompressed entries) ---
  // No external library available in a raw content script, so this builds
  // a spec-valid ZIP by hand: local file headers + central directory + EOCD.
  // "Stored" (no compression) keeps this short and dependency-free; these
  // are text files, so the size cost is negligible, and any standard zip
  // tool opens stored entries fine.
  function crc32(bytes) {
    let crc = ~0;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
      }
    }
    return (~crc) >>> 0;
  }

  function makeZip(files) {
    // files: [{ name: string, data: Uint8Array }]
    const encoder = new TextEncoder();
    const now = new Date();
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    let offset = 0;
    const localParts = [];
    const centralParts = [];

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const data = file.data;
      const crc = crc32(data);
      const size = data.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0, true);
      lv.setUint16(8, 0, true); // stored
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true); // stored
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    const centralStart = offset;
    const centralSize = centralParts.reduce((sum, c) => sum + c.length, 0);

    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralStart, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
  }

  // Turn free-typed input into a safe filename fragment.
  function sanitizeTag(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
  }

  // --- Ordering strategy ---
  // The previous approach assumed every capture() call finds messages that
  // are strictly OLDER than everything captured before (since we scroll
  // bottom -> top). That assumption can break under virtualization quirks
  // (overscan, remounts, etc.), silently misplacing a whole chunk of
  // messages if one capture ever picks up a mixed-age set.
  //
  // Instead: at every capture, querySelectorAll returns whichever message
  // nodes are CURRENTLY mounted — but always in correct relative document
  // order among themselves, no matter what got unmounted in between. Nodes
  // we've already captured before act as "anchors": their position relative
  // to each other never lies. So each run of brand-new nodes gets spliced
  // into our running `known` list immediately after the last anchor seen
  // before it — using the DOM's live order as ground truth every time,
  // rather than trusting assumptions about scroll/capture timing.
  const nodeState = new Map(); // node -> message object, or SKIP sentinel
  const SKIP = Symbol("skip"); // marks a node we looked at but didn't keep (too short)
  const known = []; // the running ordered list of captured messages

  let step = 0;

  function log(...a) {
    console.log(`[Export ${step}]`, ...a);
  }

  function getNodes() {
    return document.querySelectorAll('[data-message-author-role]');
  }

  function cleanClone(node) {
    const clone = node.cloneNode(true);
    clone.querySelectorAll('button, nav, textarea, svg').forEach(el => el.remove());
    return clone;
  }

  function normalizeText(t) {
    return (t || "").replace(/\s+/g, " ").trim();
  }

  // --- Find the element that actually scrolls the message list ---
  // ChatGPT renders the conversation inside an inner div with its own
  // overflow-y: auto; document.body / window do NOT scroll.
  function findScrollContainer() {
    const nodes = getNodes();
    for (const node of nodes) {
      let el = node.parentElement;
      while (el && el !== document.body) {
        const cs = getComputedStyle(el);
        const scrollable = /(auto|scroll)/.test(cs.overflowY);
        if (scrollable && el.scrollHeight > el.clientHeight + 10) {
          return el;
        }
        el = el.parentElement;
      }
    }
    // fallback: nothing found (e.g. no messages rendered yet) — use the window
    return document.scrollingElement || document.documentElement;
  }

  function capture() {
    const nodes = getNodes();
    let added = 0;
    let cursor = 0; // insert position within `known` — "right after the last anchor we passed"
    let i = 0;

    while (i < nodes.length) {
      const node = nodes[i];
      const state = nodeState.get(node);

      if (state === SKIP) {
        i++;
        continue;
      }

      if (state) {
        // an anchor: a node we've already placed in `known` before.
        // indexOf is O(n), but conversation lengths make this a non-issue.
        const idx = known.indexOf(state);
        if (idx !== -1) cursor = idx + 1;
        i++;
        continue;
      }

      // Collect a run of consecutive brand-new nodes (up to the next anchor
      // or the end of the list), then splice the whole run in at `cursor`.
      const run = [];
      while (i < nodes.length && !nodeState.has(nodes[i])) {
        const n = nodes[i];
        const role = n.getAttribute("data-message-author-role") || "assistant";
        const text = normalizeText(n.textContent);

        if (text.length < 5) {
          nodeState.set(n, SKIP);
        } else {
          const msg = { role, text, html: cleanClone(n).innerHTML };
          nodeState.set(n, msg);
          run.push(msg);
        }
        i++;
      }

      if (run.length) {
        known.splice(cursor, 0, ...run);
        cursor += run.length;
        added += run.length;
      }
    }

    log("Captured new:", added, "| total:", known.length);
    return added;
  }

  // Wait for older messages to finish lazy-loading after we scroll up.
  // Signal: the container's scrollHeight stops changing for a few checks in a row.
  async function waitForLoad(container, beforeHeight) {
    let stable = 0;
    for (let i = 0; i < 12; i++) {
      await delay(300);
      const h = container.scrollHeight;
      if (h === beforeHeight) {
        stable++;
      } else {
        stable = 0;
        beforeHeight = h;
      }
      if (stable >= 3) break;
    }
    return container.scrollHeight;
  }

  // Confirm we're actually at the bottom before the first capture — not just
  // that we tried to jump there. Covers two real cases: the page is still
  // finishing its initial render (scrollHeight still growing), or the most
  // recent message is still streaming in. Re-asserts scrollTop each check in
  // case content shifts things, and requires a few stable checks in a row.
  async function settleAtBottom(container) {
    let stable = 0;
    let lastHeight = -1;
    for (let i = 0; i < 15; i++) {
      container.scrollTop = container.scrollHeight;
      await delay(300);
      const h = container.scrollHeight;
      const atBottom = container.scrollTop >= h - container.clientHeight - 4;
      if (h === lastHeight && atBottom) {
        stable++;
      } else {
        stable = 0;
      }
      lastHeight = h;
      if (stable >= 3) break;
    }
  }

  async function run() {
    console.log("Export START");

    let tag = "";
    try {
      const input = window.prompt(
        "Optional tag for this export (e.g. \"project-x\") — helps you tell exports apart later. Leave blank to skip.",
        ""
      );
      tag = sanitizeTag(input);
      log("Tag:", tag || "(none)");
    } catch (e) {
      log("Tag prompt unavailable, continuing without one.");
    }

    const container = findScrollContainer();
    const isWindowFallback = container === document.scrollingElement || container === document.documentElement;
    log("Scroll container:", isWindowFallback ? "(window fallback — no inner scroll div found)" : container);

    // Start at the bottom: the newest messages are already rendered there.
    // Don't just jump once — wait until height + position both stabilize.
    await settleAtBottom(container);

    capture();

    let stuck = 0;
    const maxSteps = 2000; // safety cap so a bad container guess can't loop forever
    const TOP_THRESHOLD = 4; // px — treat this as "reached the top"
    const STUCK_LIMIT = 4;   // consecutive no-progress checks *at the top* before quitting

    // Step size matters: too large and we skip past whole messages between
    // checks (fine, capture() still finds them on the next pass — but if the
    // list virtualizes/unmounts far-off nodes, a too-large jump can blow past
    // content that never gets a chance to mount). Keep it modest.
    const stepSize = () => Math.max(200, container.clientHeight * 0.6);

    while (step < maxSteps) {
      step++;
      log("STEP START — scrollTop:", container.scrollTop, "scrollHeight:", container.scrollHeight);

      const beforeHeight = container.scrollHeight;

      // Scroll UP toward the top — this is what triggers ChatGPT to load older turns.
      container.scrollTop = Math.max(0, container.scrollTop - stepSize());
      await delay(500);

      const newHeight = await waitForLoad(container, beforeHeight);
      if (newHeight !== beforeHeight) log("Container height:", beforeHeight, "->", newHeight);

      const added = capture();
      const atTop = container.scrollTop <= TOP_THRESHOLD;
      const noProgress = added === 0 && newHeight === beforeHeight;

      // Only start counting "stuck" once we're actually at/near the top.
      // Zero new captures while scrollTop is still large just means we're
      // coasting through a tall message that hasn't scrolled past yet —
      // that is NOT a signal that history is exhausted.
      if (atTop && noProgress) {
        stuck++;
      } else {
        stuck = 0;
      }

      log("At top:", atTop, "| added:", added, "| stuck:", stuck);

      if (atTop && stuck >= STUCK_LIMIT) break;
    }

    log("FINAL settle pass");
    // A few extra nudges at the very top: some lazy-load triggers need an
    // actual scroll event (not just an already-0 scrollTop) to fire, and a
    // batch load can take a moment even once triggered.
    for (let i = 0; i < 4; i++) {
      container.scrollTop = 10;
      await delay(150);
      container.scrollTop = 0;
      await delay(900);
      const added = capture();
      log("Settle pass", i, "captured new:", added);
      if (added === 0 && i > 0) break;
    }

    // Scroll the view back up to the top for the user, since we ended at the bottom.
    container.scrollTop = 0;
    if (!isWindowFallback) window.scrollTo(0, 0);

    const messages = known; // already in correct order via the anchor-based merge

    console.log("DONE — total messages:", messages.length);
    exportHTML(messages, tag);
  }

  function escAttr(s) {
    return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  }

  function exportHTML(messages, tag) {
    log("Building HTML...");

    let out = "";
    messages.forEach((m, i) => {
      out += `
      <div class="msg msg-${escAttr(m.role)}" data-role="${escAttr(m.role)}" data-index="${i}" id="msg-${i}">
        <div class="msg-role">${escAttr(m.role)}</div>
        <div class="msg-content">${m.html}</div>
      </div>`;
    });

    const html = `
    <!doctype html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>ChatGPT Export${tag ? " — " + escAttr(tag) : ""}</title>
      <style>
        body{font-family:system-ui;max-width:900px;margin:auto;padding:30px;line-height:1.6;}
        pre{background:#eee;padding:10px;border-radius:6px;overflow:auto;}
        code{font-family:monospace;}
        .msg{margin:20px 0;padding:16px;border-left:4px solid;border-radius:4px;scroll-margin-top:48px;}
        .msg-user{border-left-color:#2196f3;background:#e3f2fd;}
        .msg-assistant{border-left-color:#4caf50;background:#f8f9fa;}
        .msg-role{font-weight:bold;text-transform:capitalize;margin-bottom:10px;}
        .toolbar{position:sticky;top:0;background:#fff;padding:8px 0;border-bottom:1px solid #ddd;font-size:14px;z-index:1;}
        .toolbar a{margin-right:12px;}
      </style>
    </head>
    <body>
      <div class="toolbar"><a href="#top">Top</a><span>Total messages: ${messages.length}</span>${tag ? `<span> · Tag: ${escAttr(tag)}</span>` : ""}</div>
      <h1 id="top">ChatGPT Export${tag ? " — " + escAttr(tag) : ""}</h1>
      ${out}
    </body>
    </html>
    `;

    const ts = Date.now();
    const tagPart = tag ? `${tag}-` : "";
    const baseName = `chatgpt-export-${tagPart}${ts}`;

    const jsonPayload = JSON.stringify({
      tag: tag || null,
      exported_at_epoch_ms: ts,
      message_count: messages.length,
      messages: messages.map((m, i) => ({ index: i, role: m.role, text: m.text, html: m.html }))
    }, null, 2);

    const encoder = new TextEncoder();
    const zipBlob = makeZip([
      { name: `${baseName}.html`, data: encoder.encode(html) },
      { name: `${baseName}.json`, data: encoder.encode(jsonPayload) }
    ]);

    const a = document.createElement("a");
    a.href = URL.createObjectURL(zipBlob);
    a.download = `${baseName}.zip`;
    a.click();
    log("Saved zip:", `${baseName}.zip`, "(contains export.html + export.json)");
  }

  run();
})();
