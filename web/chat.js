(function () {
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "chat-launch";
  launch.id = "chat-launch";
  launch.textContent = "Fråga";
  launch.setAttribute("aria-haspopup", "dialog");
  launch.setAttribute("aria-controls", "chat-panel");

  const panel = document.createElement("section");
  panel.className = "chat-panel";
  panel.id = "chat-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-labelledby", "chat-title");
  panel.innerHTML = [
    '<div class="chat-head">',
    '<h2 id="chat-title">Fråga arkivet</h2>',
    '<button type="button" class="chat-close" id="chat-close" aria-label="Stäng">×</button>',
    "</div>",
    '<div class="chat-log" id="chat-log" aria-live="polite"></div>',
    '<p class="chat-note">Svaren bygger bara på släktarkivet. Inget sparas.</p>',
    '<form class="chat-form" id="chat-form">',
    '<input id="chat-input" type="text" maxlength="400" autocomplete="off" placeholder="Skriv din fråga…" />',
    '<button type="submit" id="chat-send">Skicka</button>',
    "</form>",
  ].join("");

  document.body.appendChild(launch);
  document.body.appendChild(panel);

  const log = panel.querySelector("#chat-log");
  const form = panel.querySelector("#chat-form");
  const input = panel.querySelector("#chat-input");
  const send = panel.querySelector("#chat-send");
  const history = [];

  function addMessage(role, text, links) {
    const item = document.createElement("div");
    item.className = "chat-msg " + (role === "user" ? "user" : "bot");
    item.textContent = text;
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

  function setOpen(open) {
    panel.classList.toggle("open", open);
    launch.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) input.focus();
  }

  launch.addEventListener("click", () => setOpen(!panel.classList.contains("open")));
  panel.querySelector("#chat-close").addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panel.classList.contains("open")) setOpen(false);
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
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ question, history: history.slice(0, -1) }),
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
