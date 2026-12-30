(function () {
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "chat-launch";
  launch.id = "chat-launch";
  launch.textContent = "Fråga";
  launch.setAttribute("aria-haspopup", "dialog");
  launch.setAttribute("aria-controls", "chat-panel");

  const backdrop = document.createElement("div");
  backdrop.className = "chat-backdrop";
  backdrop.id = "chat-backdrop";
  backdrop.setAttribute("aria-hidden", "true");

  const EXPAND_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';
  const COLLAPSE_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';

  const panel = document.createElement("section");
  panel.className = "chat-panel";
  panel.id = "chat-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-labelledby", "chat-title");
  panel.innerHTML = [
    '<div class="chat-head">',
    '<h2 id="chat-title">Fråga arkivet</h2>',
    '<div class="chat-head-actions">',
    '<button type="button" class="chat-action chat-expand" id="chat-expand" aria-label="Förstora chatten" aria-pressed="false" title="Förstora chatten">' + EXPAND_SVG + "</button>",
    '<button type="button" class="chat-action chat-close" id="chat-close" aria-label="Stäng" title="Stäng (Esc)">×</button>',
    "</div>",
    "</div>",
    '<div class="chat-log" id="chat-log" aria-live="polite"></div>',
    '<p class="chat-note">Svaren bygger bara på släktarkivet. Inget sparas.</p>',
    '<form class="chat-form" id="chat-form">',
    '<input id="chat-input" type="text" maxlength="400" autocomplete="off" placeholder="Skriv din fråga…" />',
    '<button type="submit" id="chat-send">Skicka</button>',
    "</form>",
  ].join("");

  document.body.appendChild(launch);
  document.body.appendChild(backdrop);
  document.body.appendChild(panel);

  const log = panel.querySelector("#chat-log");
  const form = panel.querySelector("#chat-form");
  const input = panel.querySelector("#chat-input");
  const send = panel.querySelector("#chat-send");
  const expandBtn = panel.querySelector("#chat-expand");
  const history = [];

  /* CHAT_MARKDOWN_START */
  const MD_WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
  const MD_HR_RE = /^(?:---+|\*\*\*+|___+)\s*$/;
  const MD_FENCE_RE = /^```/;
  const MD_HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/;
  const MD_UL_RE = /^\s*[-*•]\s+(.+)$/;
  const MD_OL_RE = /^\s*\d+[.)]\s+(.+)$/;
  const MD_QUOTE_RE = /^>\s?(.*)$/;

  function mdIsWordChar(ch) {
    return Boolean(ch) && MD_WORD_CHAR_RE.test(ch);
  }

  function mdIsSpace(ch) {
    return !ch || /\s/.test(ch);
  }

  function mdPushText(tokens, text) {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === "text") prev.text += text;
    else tokens.push({ type: "text", text });
  }

  function mdFindClosing(src, start, delim, requireWordBoundary) {
    let idx = src.indexOf(delim, start);
    while (idx !== -1) {
      const before = src[idx - 1];
      const after = src[idx + delim.length];
      const validInner = before && !mdIsSpace(before);
      const validBoundary = !requireWordBoundary || !mdIsWordChar(after);
      if (validInner && validBoundary && before !== "\\") {
        // Avoid matching "**" inside "***" when looking for single "*"
        if (delim === "*" && (src[idx + 1] === "*" || before === "*")) {
          idx = src.indexOf(delim, idx + 1);
          continue;
        }
        return idx;
      }
      idx = src.indexOf(delim, idx + 1);
    }
    return -1;
  }

  function parseChatInline(input) {
    const src = String(input || "");
    const tokens = [];
    let i = 0;

    while (i < src.length) {
      const ch = src[i];

      // Backslash escapes for common markdown punctuation
      if (ch === "\\" && i + 1 < src.length && "\\*_`~".includes(src[i + 1])) {
        mdPushText(tokens, src[i + 1]);
        i += 2;
        continue;
      }

      // Inline code span (no nested formatting)
      if (ch === "`") {
        const end = src.indexOf("`", i + 1);
        if (end !== -1 && end > i + 1) {
          tokens.push({ type: "code", text: src.slice(i + 1, end) });
          i = end + 1;
          continue;
        }
      }

      // Strikethrough ~~text~~
      if (src.startsWith("~~", i) && !mdIsSpace(src[i + 2])) {
        const end = mdFindClosing(src, i + 2, "~~", false);
        if (end !== -1) {
          tokens.push({ type: "del", children: parseChatInline(src.slice(i + 2, end)) });
          i = end + 2;
          continue;
        }
      }

      // Bold + italic ***text***
      if (src.startsWith("***", i) && !mdIsSpace(src[i + 3])) {
        const end = mdFindClosing(src, i + 3, "***", false);
        if (end !== -1) {
          tokens.push({
            type: "strong",
            children: [{ type: "em", children: parseChatInline(src.slice(i + 3, end)) }],
          });
          i = end + 3;
          continue;
        }
      }

      // Bold **text** or __text__
      if ((src.startsWith("**", i) || src.startsWith("__", i)) && !mdIsSpace(src[i + 2])) {
        const delim = src.slice(i, i + 2);
        const requireBoundary = delim === "__";
        if (!requireBoundary || !mdIsWordChar(src[i - 1])) {
          const end = mdFindClosing(src, i + 2, delim, requireBoundary);
          if (end !== -1) {
            tokens.push({ type: "strong", children: parseChatInline(src.slice(i + 2, end)) });
            i = end + 2;
            continue;
          }
        }
      }

      // Italic *text* or _text_
      if ((ch === "*" || ch === "_") && !mdIsSpace(src[i + 1])) {
        const requireBoundary = ch === "_";
        const notDouble = src[i + 1] !== ch;
        if (notDouble && (!requireBoundary || !mdIsWordChar(src[i - 1]))) {
          const end = mdFindClosing(src, i + 1, ch, requireBoundary);
          if (end !== -1) {
            tokens.push({ type: "em", children: parseChatInline(src.slice(i + 1, end)) });
            i = end + 1;
            continue;
          }
        }
      }

      mdPushText(tokens, ch);
      i += 1;
    }

    return tokens;
  }

  function parseChatMarkdown(input) {
    const lines = String(input || "").replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) {
        i += 1;
        continue;
      }

      // Fenced code block ```...```
      if (MD_FENCE_RE.test(line.trim())) {
        const codeLines = [];
        i += 1;
        while (i < lines.length && !MD_FENCE_RE.test(lines[i].trim())) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        blocks.push({ type: "codeblock", text: codeLines.join("\n") });
        continue;
      }

      // Heading # .. ######
      const heading = line.match(MD_HEADING_RE);
      if (heading) {
        blocks.push({ type: "heading", level: heading[1].length, children: parseChatInline(heading[2]) });
        i += 1;
        continue;
      }

      // Horizontal rule ---, ***, ___
      if (MD_HR_RE.test(line.trim())) {
        blocks.push({ type: "hr" });
        i += 1;
        continue;
      }

      // Blockquote > ...
      if (MD_QUOTE_RE.test(line)) {
        const quoteLines = [];
        while (i < lines.length) {
          const m = lines[i].match(MD_QUOTE_RE);
          if (!m) break;
          quoteLines.push(m[1]);
          i += 1;
        }
        blocks.push({ type: "blockquote", blocks: parseChatMarkdown(quoteLines.join("\n")) });
        continue;
      }

      // Unordered list (*, -, •)
      if (!MD_HR_RE.test(line.trim()) && MD_UL_RE.test(line)) {
        const items = [];
        while (i < lines.length && !MD_HR_RE.test(lines[i].trim())) {
          const m = lines[i].match(MD_UL_RE);
          if (!m) break;
          items.push(parseChatInline(m[1]));
          i += 1;
        }
        blocks.push({ type: "ul", items });
        continue;
      }

      // Ordered list (1. / 1))
      if (MD_OL_RE.test(line)) {
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(MD_OL_RE);
          if (!m) break;
          items.push(parseChatInline(m[1]));
          i += 1;
        }
        blocks.push({ type: "ol", items });
        continue;
      }

      // Paragraph (consecutive non-blank plain lines)
      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (!cur.trim()) break;
        if (
          MD_FENCE_RE.test(cur.trim()) ||
          MD_HEADING_RE.test(cur) ||
          MD_HR_RE.test(cur.trim()) ||
          MD_QUOTE_RE.test(cur) ||
          MD_UL_RE.test(cur) ||
          MD_OL_RE.test(cur)
        ) {
          break;
        }
        paraLines.push(parseChatInline(cur));
        i += 1;
      }
      if (paraLines.length) {
        blocks.push({ type: "p", lines: paraLines });
      }
    }

    return blocks;
  }

  function appendChatInline(parent, tokens, doc) {
    for (const tok of tokens) {
      if (tok.type === "text") {
        parent.appendChild(doc.createTextNode(tok.text));
      } else if (tok.type === "code") {
        const el = doc.createElement("code");
        el.textContent = tok.text;
        parent.appendChild(el);
      } else if (tok.type === "strong" || tok.type === "em" || tok.type === "del") {
        const el = doc.createElement(tok.type);
        appendChatInline(el, tok.children, doc);
        parent.appendChild(el);
      }
    }
  }

  function appendChatBlocks(parent, blocks, doc) {
    for (const block of blocks) {
      if (block.type === "p") {
        const p = doc.createElement("p");
        block.lines.forEach((lineTokens, idx) => {
          if (idx > 0) p.appendChild(doc.createElement("br"));
          appendChatInline(p, lineTokens, doc);
        });
        parent.appendChild(p);
      } else if (block.type === "ul" || block.type === "ol") {
        const list = doc.createElement(block.type);
        for (const itemTokens of block.items) {
          const li = doc.createElement("li");
          appendChatInline(li, itemTokens, doc);
          list.appendChild(li);
        }
        parent.appendChild(list);
      } else if (block.type === "heading") {
        const tag = block.level <= 2 ? "h3" : "h4";
        const h = doc.createElement(tag);
        appendChatInline(h, block.children, doc);
        parent.appendChild(h);
      } else if (block.type === "blockquote") {
        const bq = doc.createElement("blockquote");
        appendChatBlocks(bq, block.blocks, doc);
        parent.appendChild(bq);
      } else if (block.type === "codeblock") {
        const pre = doc.createElement("pre");
        const code = doc.createElement("code");
        code.textContent = block.text;
        pre.appendChild(code);
        parent.appendChild(pre);
      } else if (block.type === "hr") {
        parent.appendChild(doc.createElement("hr"));
      }
    }
  }

  function renderChatMarkdown(text, doc) {
    const targetDoc = doc || document;
    const frag = targetDoc.createDocumentFragment();
    appendChatBlocks(frag, parseChatMarkdown(text), targetDoc);
    return frag;
  }
  /* CHAT_MARKDOWN_END */

  function addMessage(role, text, links) {
    const item = document.createElement("div");
    item.className = "chat-msg " + (role === "user" ? "user" : "bot");
    if (role === "user") {
      item.textContent = text;
    } else {
      const body = document.createElement("div");
      body.className = "chat-md";
      body.appendChild(renderChatMarkdown(text, document));
      item.appendChild(body);
    }
    if (links && links.length) {
      const row = document.createElement("div");
      row.className = "chat-links";
      for (const link of links) {
        if (!link || !link.slug) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chat-link";
        button.textContent = "Öppna " + (link.label || link.slug);
        button.addEventListener("click", () => openLinkedPerson(link));
        row.appendChild(button);
      }
      item.appendChild(row);
    }
    log.appendChild(item);
    log.scrollTop = log.scrollHeight;
  }

  function openLinkedPerson(link) {
    setExpanded(false);
    const app = window.SLAKTTRAD_APP;
    const slug = String(link.slug || "").replace(/^@|@$/g, "");
    if (app && typeof app.focusPerson === "function") app.focusPerson(slug);
    else if (app && typeof app.openPerson === "function") app.openPerson(slug);
    if (link.urlHash) {
      try { historyReplace(link.urlHash); } catch { /* ignore */ }
    }
  }

  function historyReplace(hash) {
    const next = hash.startsWith("#") ? hash : "#" + hash;
    if (window.location.hash !== next) window.location.hash = next;
  }

  function setExpanded(expanded) {
    const next = Boolean(expanded) && panel.classList.contains("open");
    panel.classList.toggle("expanded", next);
    backdrop.classList.toggle("open", next);
    backdrop.setAttribute("aria-hidden", next ? "false" : "true");
    document.body.classList.toggle("chat-expanded", next);
    expandBtn.setAttribute("aria-pressed", next ? "true" : "false");
    expandBtn.setAttribute("aria-label", next ? "Återställ chattens storlek" : "Förstora chatten");
    expandBtn.title = next ? "Återställ storlek (Esc)" : "Förstora chatten";
    expandBtn.innerHTML = next ? COLLAPSE_SVG : EXPAND_SVG;
    if (next) log.scrollTop = log.scrollHeight;
  }

  function setOpen(open) {
    panel.classList.toggle("open", open);
    launch.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) setExpanded(false);
    else {
      const expanded = panel.classList.contains("expanded");
      backdrop.classList.toggle("open", expanded);
      backdrop.setAttribute("aria-hidden", expanded ? "false" : "true");
      document.body.classList.toggle("chat-expanded", expanded);
      input.focus();
    }
  }

  launch.addEventListener("click", () => setOpen(!panel.classList.contains("open")));
  expandBtn.addEventListener("click", () => {
    setExpanded(!panel.classList.contains("expanded"));
    input.focus();
  });
  backdrop.addEventListener("click", () => setExpanded(false));
  panel.querySelector("#chat-close").addEventListener("click", () => setOpen(false));
  // Escape layering: relies on script order in web/index.html (web/app.js loads before web/chat.js).
  // Runs AFTER app.js document listener (lightbox / menus) and BEFORE app.js window listener
  // (report modal / search / mobile Next Steps / drawer). Always check defaultPrevented and call preventDefault().
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || !panel.classList.contains("open")) return;
    event.preventDefault();
    if (panel.classList.contains("expanded")) setExpanded(false);
    else setOpen(false);
  });

  addMessage("bot", "Hej! Fråga om släkten eller hur sidan fungerar. Jag svarar bara utifrån det som står i arkivet.");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const question = input.value.replace(/\s+/g, " ").trim();
    if (!question) return;
    addMessage("user", question);
    history.push({ role: "user", content: question });
    input.value = "";
    send.disabled = true;
    try {
      const app = window.SLAKTTRAD_APP;
      const homeId = app && typeof app.getHomeId === "function" ? app.getHomeId() : "";
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ question, history: history.slice(0, -1), homeId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        history.pop();
        if (response.status === 404 || response.status === 405 || response.status === 501) {
          addMessage("bot", "Frågehjälpen fungerar på den inloggade webbsidan. Lokalt kan trädet läsas som vanligt.");
        } else {
          addMessage("bot", data.error || "Frågehjälpen kunde inte svara just nu.");
        }
        return;
      }
      const answer = data.answer || "Det står inte i arkivet.";
      addMessage("bot", answer, data.links || []);
      history.push({ role: "assistant", content: answer });
    } catch {
      history.pop();
      addMessage("bot", "Frågehjälpen fungerar på den inloggade webbsidan. Lokalt kan trädet läsas som vanligt.");
    } finally {
      send.disabled = false;
      input.focus();
    }
  });
})();
