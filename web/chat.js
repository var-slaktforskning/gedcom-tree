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
    '<div class="chat-log" id="chat-log" role="log" aria-live="polite"></div>',
    '<div class="chat-chips" id="chat-chips" aria-label="Förslag på frågor"></div>',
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
  const MD_HR_RE = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
  const MD_FENCE_RE = /^```/;
  const MD_HEADING_RE = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/;
  const MD_UL_RE = /^([ \t]*)[-*•]\s+(.+)$/;
  const MD_OL_RE = /^([ \t]*)(\d+)[.)]\s+(.+)$/;
  const MD_QUOTE_RE = /^>\s?(.*)$/;
  const MD_LEAD_WS_RE = /^[ \t]*/;
  const MD_ESCAPE_CHARS = "\\*_`~#>-+.)[]!";

  function mdIsWordChar(ch) {
    return Boolean(ch) && MD_WORD_CHAR_RE.test(ch);
  }

  function mdIsSpace(ch) {
    return !ch || /\s/.test(ch);
  }

  function mdIsEscaped(src, idx) {
    let slashes = 0;
    for (let j = idx - 1; j >= 0 && src[j] === "\\"; j -= 1) slashes += 1;
    return slashes % 2 === 1;
  }

  function mdIndent(ws) {
    return String(ws || "").replace(/\t/g, "  ").length;
  }

  function mdIsNonListBlock(line) {
    const trimmed = line.trim();
    return (
      MD_FENCE_RE.test(trimmed) ||
      MD_HEADING_RE.test(trimmed) ||
      MD_HR_RE.test(trimmed) ||
      MD_QUOTE_RE.test(trimmed)
    );
  }

  function mdMatchListLine(line) {
    if (MD_HR_RE.test(line.trim())) return null;
    const ul = line.match(MD_UL_RE);
    if (ul) return { type: "ul", indent: mdIndent(ul[1]), start: 1, text: ul[2] };
    const ol = line.match(MD_OL_RE);
    if (ol) return { type: "ol", indent: mdIndent(ol[1]), start: parseInt(ol[2], 10) || 1, text: ol[3] };
    return null;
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
      if (validInner && validBoundary && !mdIsEscaped(src, idx)) {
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

      // Backslash escapes for CommonMark punctuation parsed here
      if (ch === "\\" && i + 1 < src.length && MD_ESCAPE_CHARS.includes(src[i + 1])) {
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

  function parseChatList(lines, startIdx, baseIndent, listType, depth) {
    const items = [];
    let i = startIdx;
    let startNum = 1;

    while (i < lines.length) {
      const match = mdMatchListLine(lines[i]);
      if (!match || match.type !== listType || match.indent !== baseIndent) break;
      if (items.length === 0 && listType === "ol") startNum = match.start;

      const item = { lines: [parseChatInline(match.text)], sublists: [] };
      items.push(item);
      i += 1;

      while (i < lines.length) {
        const cur = lines[i];

        // Blank line lookahead: keep loose lists and nested sublists together
        if (!cur.trim()) {
          let k = i;
          while (k < lines.length && !lines[k].trim()) k += 1;
          if (k < lines.length) {
            const nextList = mdMatchListLine(lines[k]);
            if (nextList && nextList.indent > baseIndent && depth < 3) {
              i = k;
              continue;
            }
            if (nextList && nextList.type === listType && nextList.indent === baseIndent) {
              i = k;
              break;
            }
            if (!nextList) {
              const nextIndent = mdIndent(lines[k].match(MD_LEAD_WS_RE)[0]);
              if (nextIndent > baseIndent && !mdIsNonListBlock(lines[k])) {
                i = k;
                continue;
              }
            }
          }
          return { block: { type: listType, start: startNum, items }, nextIdx: i };
        }

        const curIndent = mdIndent(cur.match(MD_LEAD_WS_RE)[0]);
        if (curIndent > baseIndent) {
          const sub = mdMatchListLine(cur);
          if (sub && depth < 3) {
            const nested = parseChatList(lines, i, sub.indent, sub.type, depth + 1);
            item.sublists.push(nested.block);
            i = nested.nextIdx;
            continue;
          }
          if (!mdIsNonListBlock(cur)) {
            item.lines.push(parseChatInline(cur.trim()));
            i += 1;
            continue;
          }
        }

        break;
      }
    }

    return { block: { type: listType, start: startNum, items }, nextIdx: i };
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
      const heading = line.trimStart().match(MD_HEADING_RE);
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
      if (MD_QUOTE_RE.test(line.trimStart())) {
        const quoteLines = [];
        while (i < lines.length) {
          const m = lines[i].trimStart().match(MD_QUOTE_RE);
          if (!m) break;
          quoteLines.push(m[1]);
          i += 1;
        }
        blocks.push({ type: "blockquote", blocks: parseChatMarkdown(quoteLines.join("\n")) });
        continue;
      }

      // Unordered or ordered list (supports loose lists, start number, continuations, nested sublists)
      const listStart = mdMatchListLine(line);
      if (listStart) {
        const parsed = parseChatList(lines, i, listStart.indent, listStart.type, 0);
        blocks.push(parsed.block);
        i = parsed.nextIdx;
        continue;
      }

      // Paragraph (consecutive non-blank plain lines)
      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (!cur.trim()) break;
        const nextList = mdMatchListLine(cur);
        if (
          mdIsNonListBlock(cur) ||
          (nextList && (nextList.type === "ul" || nextList.start === 1))
        ) {
          break;
        }
        paraLines.push(parseChatInline(cur.trim()));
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
        if (block.type === "ol" && block.start && block.start !== 1) {
          list.setAttribute("start", String(block.start));
        }
        for (const item of block.items) {
          const li = doc.createElement("li");
          item.lines.forEach((lineTokens, idx) => {
            if (idx > 0) li.appendChild(doc.createElement("br"));
            appendChatInline(li, lineTokens, doc);
          });
          if (item.sublists.length) {
            appendChatBlocks(li, item.sublists, doc);
          }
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
    return item;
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
    if (!open) {
      setExpanded(false);
      launch.focus();
    } else {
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
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const focusable = Array.from(panel.querySelectorAll("button, input, a[href], select, textarea")).filter((el) => !el.disabled && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || !panel.classList.contains("open")) return;
    event.preventDefault();
    if (panel.classList.contains("expanded")) setExpanded(false);
    else setOpen(false);
  });

  addMessage("bot", "Hej! Fråga om släkten eller hur sidan fungerar. Jag svarar bara utifrån det som står i arkivet.");

  const chips = panel.querySelector("#chat-chips");
  for (const starter of ["Hur söker jag en person?", "Hur öppnar jag en personsida?", "Vad kan jag fråga om?"]) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chat-chip";
    chip.textContent = starter;
    chip.addEventListener("click", () => ask(starter));
    chips.appendChild(chip);
  }

  function showRetry(message, question) {
    const item = addMessage("bot", message);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chat-retry";
    button.textContent = "Försök igen";
    button.addEventListener("click", () => {
      item.remove();
      ask(question, true);
    });
    item.appendChild(button);
    log.scrollTop = log.scrollHeight;
  }

  let busy = false;
  async function ask(question, retry) {
    question = String(question || "").replace(/\s+/g, " ").trim();
    if (!question || busy) return;
    busy = true;
    chips.hidden = true;
    if (!retry) {
      addMessage("user", question);
      history.push({ role: "user", content: question });
    } else if (!history.length || history[history.length - 1].role !== "user") {
      history.push({ role: "user", content: question });
    }
    input.value = "";
    send.disabled = true;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timedOut = false;
    const timer = controller ? setTimeout(() => { timedOut = true; controller.abort(); }, 45000) : null;
    try {
      const app = window.SLAKTTRAD_APP;
      const homeId = app && typeof app.getHomeId === "function" ? app.getHomeId() : "";
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({ question, history: history.slice(0, -1), homeId }),
      });
      const data = await response.json().catch((error) => {
        if (timedOut) throw error;
        return {};
      });
      if (timedOut) throw new Error("Chat request timed out");
      if (!response.ok) {
        history.pop();
        if (response.status === 404 || response.status === 405 || response.status === 501) {
          addMessage("bot", "Frågehjälpen fungerar på den inloggade webbsidan. Lokalt kan trädet läsas som vanligt.");
        } else if (response.status === 429) {
          addMessage("bot", data.error || "För många frågor just nu. Vänta en stund.");
        } else {
          showRetry(data.error || "Frågehjälpen kunde inte svara just nu.", question);
        }
        return;
      }
      const answer = data.answer || "Det står inte i arkivet.";
      addMessage("bot", answer, data.links || []);
      history.push({ role: "assistant", content: answer });
    } catch {
      history.pop();
      if (!timedOut && window.location.protocol === "file:") {
        addMessage("bot", "Frågehjälpen fungerar på den inloggade webbsidan. Lokalt kan trädet läsas som vanligt.");
      } else {
        showRetry(timedOut ? "Svaret dröjde för länge. Försök igen." : "Frågehjälpen kunde inte nås just nu.", question);
      }
    } finally {
      if (timer) clearTimeout(timer);
      busy = false;
      send.disabled = false;
      if (panel.classList.contains("open")) input.focus();
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    ask(input.value);
  });
})();
