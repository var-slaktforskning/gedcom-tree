(function() {
  const TREE_DATA = window.TREE_DATA;
  if (!TREE_DATA || !TREE_DATA.indis) {
    const banner = document.createElement("div");
    banner.style.cssText = "position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#E5DED0;color:#1E1C18;font-family:sans-serif;z-index:99999;text-align:center;";
    banner.innerHTML = '<div style="max-width:480px;background:#FAF7F1;border:1px solid #B5A994;border-radius:12px;padding:24px;box-shadow:0 10px 32px rgba(0,0,0,.08)"><h2 style="margin:0 0 8px">Datafil saknas</h2><p style="margin:0;color:#5A554C;line-height:1.5">Kunde inte ladda <code>data/tree-data.js</code>. Kör <code>node scripts/sync_slakttrad.mjs</code> lokalt för att bygga trädet.</p></div>';
    document.body.appendChild(banner);
    return;
  }
  const meta  = TREE_DATA.meta || {};
  const indis = TREE_DATA.indis;
  const fams  = TREE_DATA.fams;
  const reportTexts = TREE_DATA.reportTexts || {};
  const placeCoords = TREE_DATA.placeCoords || [];
  const openTodos = (TREE_DATA.openTodos && typeof TREE_DATA.openTodos === 'object') ? TREE_DATA.openTodos : {};
  function getPersonTodos(id) { return Array.isArray(openTodos[id]) ? openTodos[id] : []; }
  function hasOpenTodo(id) { return getPersonTodos(id).length > 0; }
  const PHOTO_TAGS_LS_KEY = 'slakttrad_photo_tags_draft_v1';
  function clonePhotoTags(obj) {
    try { return JSON.parse(JSON.stringify(obj || {})); } catch { return {}; }
  }
  let photoTagsState = clonePhotoTags(TREE_DATA.photoTags || {});
  let photoTagsDirty = false;
  try {
    const savedDraft = localStorage.getItem(PHOTO_TAGS_LS_KEY);
    if (savedDraft) {
      const parsedDraft = JSON.parse(savedDraft);
      if (parsedDraft && typeof parsedDraft === 'object' && !Array.isArray(parsedDraft)) {
        photoTagsState = parsedDraft;
        photoTagsDirty = true;
      }
    }
  } catch {}

  function isPhotoMedia(m) {
    return Boolean(m && m.file && /^kallor\/foton\//i.test(m.file) && !((m.form || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(m.file)));
  }
  function getPhotoTags(file) {
    return Array.isArray(photoTagsState[file]) ? photoTagsState[file] : [];
  }
  function getPhotoMeta(file) {
    let found = null;
    const pids = new Set();
    for (const p of Object.values(indis)) {
      for (const m of (p.media || [])) {
        if (m.file === file) {
          if (!found) found = { ...m };
          pids.add(p.id);
        }
      }
    }
    for (const t of getPhotoTags(file)) {
      if (t.pid && indis[t.pid]) pids.add(t.pid);
    }
    const base = found || { file, form: (file.split('.').pop() || 'jpg').toLowerCase(), title: file.split('/').pop() };
    return { ...base, pids: [...pids] };
  }
  function getPersonPhotos(pid) {
    const p = indis[pid];
    if (!p) return [];
    const byFile = new Map();
    for (const m of (p.media || [])) {
      if (isPhotoMedia(m) && !byFile.has(m.file)) {
        byFile.set(m.file, getPhotoMeta(m.file));
      }
    }
    for (const [file, list] of Object.entries(photoTagsState)) {
      if (Array.isArray(list) && list.some(t => t && t.pid === pid) && !byFile.has(file)) {
        byFile.set(file, getPhotoMeta(file));
      }
    }
    return [...byFile.values()];
  }
  function getPersonAvatarTag(pid) {
    let first = null;
    for (const [file, list] of Object.entries(photoTagsState)) {
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (t && t.pid === pid) {
          if (t.avatar) return { file, tag: t };
          if (!first) first = { file, tag: t };
        }
      }
    }
    return first;
  }
  function savePhotoTagsDraft() {
    photoTagsDirty = true;
    try { localStorage.setItem(PHOTO_TAGS_LS_KEY, JSON.stringify(photoTagsState)); } catch {}
    if (state.selectedId && indis[state.selectedId]) {
      renderPersonAvatar(indis[state.selectedId]);
      updatePhotosTabVisibility(state.selectedId);
      if (drawer.classList.contains('open')) renderDrawerTab();
    }
    if (state.view === 'gallery') renderGallery();
  }
  function resetPhotoTagsDraft() {
    photoTagsState = clonePhotoTags(TREE_DATA.photoTags || {});
    photoTagsDirty = false;
    try { localStorage.removeItem(PHOTO_TAGS_LS_KEY); } catch {}
    if (state.selectedId && indis[state.selectedId]) {
      renderPersonAvatar(indis[state.selectedId]);
      updatePhotosTabVisibility(state.selectedId);
      if (drawer.classList.contains('open')) renderDrawerTab();
    }
    if (state.view === 'gallery') renderGallery();
  }
  function renderPersonAvatar(p) {
    const av = document.getElementById('d-avatar');
    if (!av || !p) return;
    const initTxt = initials(p.nick ? (p.surn ? `${p.nick} ${p.surn}` : p.nick) : p.name);
    av.classList.remove('has-photo');
    av.removeAttribute('title');
    av.onclick = null;
    av.textContent = initTxt;
    av.style.background = isDark() ? (p.sex === 'F' ? '#3B2826' : '#23303B') : (p.sex === 'F' ? '#EBDDD8' : '#D9E2E8');

    const avTag = getPersonAvatarTag(p.id);
    if (!avTag) return;
    const img = document.createElement('img');
    img.className = 'avatar-face-img';
    img.src = avTag.file;
    img.alt = p.name;
    const applyCrop = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      if (state.selectedId !== p.id) return;
      const natW = img.naturalWidth, natH = img.naturalHeight;
      const S = av.clientWidth || 48;
      const tag = avTag.tag;
      const bx = (tag.x / 100) * natW;
      const by = (tag.y / 100) * natH;
      const bw = (tag.w / 100) * natW;
      const bh = (tag.h / 100) * natH;
      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      const cropSize = Math.min(Math.min(natW, natH), Math.max(bw, bh) * 1.45);
      const scale = S / Math.max(1, cropSize);
      const imgW = natW * scale;
      const imgH = natH * scale;
      const left = Math.min(0, Math.max(S - imgW, S / 2 - cx * scale));
      const top = Math.min(0, Math.max(S - imgH, S / 2 - cy * scale));
      img.style.width = `${imgW}px`;
      img.style.height = `${imgH}px`;
      img.style.left = `${left}px`;
      img.style.top = `${top}px`;
      av.textContent = '';
      av.appendChild(img);
      av.classList.add('has-photo');
      av.title = 'Klicka för att visa fotot';
      av.onclick = () => {
        const photos = getPersonPhotos(p.id);
        const idx = Math.max(0, photos.findIndex(ph => ph.file === avTag.file));
        openLightbox(photos.length ? photos : [getPhotoMeta(avTag.file)], idx, { focusPid: p.id });
      };
    };
    img.onload = applyCrop;
    img.onerror = () => { if (img.parentNode) img.parentNode.removeChild(img); };
    av.appendChild(img);
    if (img.complete && img.naturalWidth) applyCrop();
  }
  function updatePhotosTabVisibility(id) {
    const tabBtn = document.getElementById('dtab-photos');
    if (!tabBtn) return;
    const photos = getPersonPhotos(id);
    if (photos.length > 0) {
      tabBtn.style.display = '';
      tabBtn.innerHTML = `Foton <span class="dtab-cnt">(${photos.length})</span>`;
    } else {
      tabBtn.style.display = 'none';
      if (state.drawerTab === 'photos') state.drawerTab = 'story';
    }
  }

  // Palette matching warm archival fan chart (Light & Dark)
  const QUAD_PALETTES = [
    ['#CBB49A','#D2BEA6','#D9C8B3','#E0D1BE','#E5D8C8','#EAE0D2','#EFE6DA'], // 0: Warm taupe
    ['#AAC5A8','#B5CEB3','#C0D6BE','#CADEC8','#D4E5D2','#DDECD9','#E5F0E3'], // 1: Sage green
    ['#A3BCCE','#AFC6D6','#BBD0DF','#C6D9E6','#D1E1EC','#DBE8F1','#E4EEF5'], // 2: Slate blue
    ['#D4B0A7','#DBBCB4','#E1C7C0','#E7D2CC','#ECDBD6','#F0E3DF','#F4EAE6']  // 3: Dusty rose
  ];
  const QUAD_PALETTES_DARK = [
    ['#3B332A','#352E26','#302A23','#2B2620','#26221D','#221F1A','#1E1B17'], // 0: Warm dark taupe
    ['#263628','#233125','#202C22','#1D281F','#1A231C','#182019','#161C17'], // 1: Deep sage
    ['#24323D','#212D37','#1E2932','#1C252D','#192128','#171E24','#151B20'], // 2: Deep slate blue
    ['#3B2825','#352422','#30211F','#2B1E1C','#261B1A','#221817','#1E1615']  // 3: Deep dusty rose
  ];
  function isDark() { return document.documentElement.dataset.theme === 'dark'; }

  const TAG_META = {
    'Soldat':            { icon: '⚔', cls: 'badge-tag-soldat',     col: '#1F4B7A', colDk: '#63A3DF', fill: '#D6E4F2', fillDk: '#1B3045', pfill: '#EDF4FB', pfillDk: '#18283A', txt: '#16385C', txtDk: '#9CC5ED', key: 'soldat' },
    'Krig':              { icon: '⚑', cls: 'badge-tag-krig',       col: '#8F242C', colDk: '#E3737C', fill: '#F8DADD', fillDk: '#3B1B1E', pfill: '#FDF0F1', pfillDk: '#311719', txt: '#70181F', txtDk: '#F2A2A8', key: 'krig' },
    'Emigrant':          { icon: '🌎', cls: 'badge-tag-emigrant',  col: '#1B656E', colDk: '#5BC0CC', fill: '#D4EFF2', fillDk: '#163438', pfill: '#ECF8FA', pfillDk: '#142C30', txt: '#124B52', txtDk: '#8DD7E0', key: 'emigrant' },
    'Förtroendeuppdrag': { icon: '⚖', cls: 'badge-tag-fortroende', col: '#4F358F', colDk: '#A88EE8', fill: '#E7DFF7', fillDk: '#2B223D', pfill: '#F4F0FC', pfillDk: '#241D33', txt: '#3D2770', txtDk: '#C9B8F2', key: 'fortroendeuppdrag' },
    'Bruk & hantverk':   { icon: '⚒', cls: 'badge-tag-bruk',       col: '#7D4F22', colDk: '#D49A60', fill: '#F3E3D1', fillDk: '#382819', pfill: '#FAF2E8', pfillDk: '#2E2115', txt: '#5E3916', txtDk: '#E8C094', key: 'bruk' },
    'Levnadsberättelse': { icon: '✎', cls: 'badge-tag-story',      col: '#38632E', colDk: '#89BF7D', fill: '#DFEDD9', fillDk: '#20331D', pfill: '#F1F7EE', pfillDk: '#1B2B18', txt: '#284A20', txtDk: '#A8D49E', key: 'levnadsberattelse' },
    'Bråd död':          { icon: '†', cls: 'badge-tag-brad',      col: '#594A63', colDk: '#B6A2C4', fill: '#E9E3EC', fillDk: '#2D2733', pfill: '#F5F2F7', pfillDk: '#25202A', txt: '#41354A', txtDk: '#D8CBE3', key: 'brad' },
    'Brott & straff':    { icon: '§', cls: 'badge-tag-brott',     col: '#3D4F5F', colDk: '#93AEC4', fill: '#DCE4EB', fillDk: '#222C36', pfill: '#EEF2F6', pfillDk: '#1D252E', txt: '#2B3945', txtDk: '#B6C7D6', key: 'brott' },
  };
  function tagMeta(t) {
    return TAG_META[t] || { icon: '#', cls: 'badge-orig', col: '#3B5249', colDk: '#6BB896', fill: '#DCECE4', fillDk: '#1B3329', pfill: '#EFF7F3', pfillDk: '#182C24', txt: '#234236', txtDk: '#9BD4B8', key: t.toLowerCase() };
  }
  function tagBadgeHtml(t, small) {
    const m = tagMeta(t);
    return `<span class="badge ${m.cls}"${small ? ' style="font-size:0.625rem;padding:1px 6px;"' : ''}>${m.icon} ${esc(t)}</span>`;
  }
  function activeHighlightTag(p) {
    if (!state.highlightTags.size || !p.tags || !p.tags.length) return null;
    for (const t of p.tags) { if (state.highlightTags.has(t)) return t; }
    return null;
  }

  // State
  const state = {
    view: 'tree',
    homeId: meta.defaultHomeId || (meta.roots && meta.roots[0] && meta.roots[0].id) || Object.keys(indis)[0] || '', // Default home person (can be personalized per browser via localStorage)
    rootId: meta.defaultHomeId || (meta.roots && meta.roots[0] && meta.roots[0].id) || Object.keys(indis)[0] || '', // Current active tree root
    maxGen: 99,
    layout: 'fan',
    highlightAiNew: false,
    highlightTodos: false,
    highlightTags: new Set(),
    highlightMedia: false,
    highlightReports: false,
    showAiNew: true,
    showExternalLeads: true,
    showMinorEvents: false,
    showContextEvents: false,
    selectedId: null,
    drawerTab: 'story',
    tlFilter: 'stories',
    galCat: 'all',
    galQuery: '',
    statsScope: 'home', // 'home' (based on state.homeId) or 'all' (whole database)
    selectedParish: null,
    journeyPersonId: null,
    selectedJourneyStep: null,
    tx: 0, ty: 0, scale: 1
  };

  // Helpers
  function esc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function isVisible(p) {
    if (!p) return false;
    if (!state.showExternalLeads && p.origin === 'ext_lead') return false;
    if (!state.showAiNew && p.origin === 'ai_new') return false;
    return true;
  }
  function getParents(id) {
    const p = indis[id];
    if (!p || !p.famc || !fams[p.famc]) return { f: null, m: null };
    const fm = fams[p.famc];
    const f = fm.husb && isVisible(indis[fm.husb]) ? fm.husb : null;
    const m = fm.wife && isVisible(indis[fm.wife]) ? fm.wife : null;
    return { f, m };
  }
  function isMissingParent(id) {
    const { f, m } = getParents(id);
    return !f || !m;
  }
  function lifespan(p) {
    if (!p) return '';
    const b = p.birtYear || (p.birtDate ? p.birtDate : '');
    const d = p.deatYear || (p.deatDate ? p.deatDate : '');
    if (b && d) return `${b}–${d}`;
    if (b) return `f. ${b}`;
    if (d) return `d. ${d}`;
    return '';
  }
  function initials(name) {
    const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0,2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  function svDate(d) {
    if (!d) return '';
    const map = { JAN:'jan', FEB:'feb', MAR:'mar', APR:'apr', MAY:'maj', JUN:'jun', JUL:'jul', AUG:'aug', SEP:'sep', OCT:'okt', NOV:'nov', DEC:'dec' };
    return d
      .replace(/^FROM\s+(.+?)\s+TO\s+(.+)$/i, '$1 – $2')
      .replace(/^FROM\s+/i, 'fr.o.m. ')
      .replace(/^TO\s+/i, 't.o.m. ')
      .replace(/^BET\s+(.+?)\s+AND\s+(.+)$/i, '$1 – $2')
      .replace(/^ABT\s+/i, 'ca ')
      .replace(/^BEF\s+/i, 'före ')
      .replace(/^AFT\s+/i, 'efter ')
      .replace(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g, m => map[m] || m);
  }
  /* RESIDENCE_SUMMARY_START */
  const RESI_MONTHS = { JAN:0, FEB:1, MAR:2, APR:3, MAY:4, JUN:5, JUL:6, AUG:7, SEP:8, OCT:9, NOV:10, DEC:11 };
  function normPlaceKey(plac) {
    return String(plac || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }
  function compactPlace(plac) {
    const trimmed = String(plac || '').trim();
    const parts = trimmed.split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length >= 3 && /^sverige$/i.test(parts[parts.length - 1])) {
      return parts.slice(0, -1).join(', ');
    }
    return trimmed;
  }
  function parseGedcomPoint(str, isEnd) {
    if (!str) return null;
    const clean = String(str).replace(/@#D[^@]+@/g, '').replace(/^\s*(ABT|EST|CAL|BEF|AFT)\s+/i, '').trim();
    if (!clean) return null;
    let m = clean.match(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+(\d{3,4})\b/i);
    if (m) {
      const d = Number(m[1]);
      const mo = RESI_MONTHS[m[2].toUpperCase()];
      const y = Number(m[3]);
      return y + mo / 12 + (d - 1) / 365.25;
    }
    m = clean.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+(\d{3,4})\b/i);
    if (m) {
      const mo = RESI_MONTHS[m[1].toUpperCase()];
      const y = Number(m[2]);
      return y + (mo + (isEnd ? 1 : 0)) / 12;
    }
    m = clean.match(/\b(\d{3,4})\b/);
    if (m) return Number(m[1]);
    return null;
  }
  function computeResiDuration(dateStr, personMeta, nextStartYear, refYear) {
    if (!dateStr) return { years: 0, start: null, end: null, dated: false };
    const clean = String(dateStr).replace(/@#D[^@]+@/g, '').trim();
    if (!clean) return { years: 0, start: null, end: null, dated: false };
    let m = clean.match(/^FROM\s+(.+?)\s+TO\s+(.+)$/i) || clean.match(/^BET\s+(.+?)\s+AND\s+(.+)$/i);
    if (m) {
      const s = parseGedcomPoint(m[1], false);
      const e = parseGedcomPoint(m[2], true);
      if (s != null && e != null) {
        return { years: Math.max(0.25, e - s), start: s, end: e, dated: true };
      }
    }
    m = clean.match(/^FROM\s+(.+)$/i);
    if (m) {
      const s = parseGedcomPoint(m[1], false);
      if (s != null) {
        let e = null;
        if (nextStartYear != null && nextStartYear >= s) {
          e = nextStartYear;
        } else if (personMeta && personMeta.deatYear && personMeta.deatYear >= s) {
          const de = parseGedcomPoint(personMeta.deatDate, true);
          e = (de != null && de >= s) ? de : personMeta.deatYear;
        } else if (personMeta && !personMeta.deatYear && personMeta.birtYear && (refYear - personMeta.birtYear) <= 105 && refYear >= s) {
          e = refYear;
        }
        return { years: e != null ? Math.max(0.25, e - s) : 0.5, start: s, end: e != null ? e : s, dated: true };
      }
    }
    m = clean.match(/^TO\s+(.+)$/i);
    if (m) {
      const e = parseGedcomPoint(m[1], true);
      if (e != null) return { years: 0.5, start: e, end: e, dated: true };
    }
    const s = parseGedcomPoint(clean, false);
    if (s != null) return { years: 0.5, start: s, end: s, dated: true };
    return { years: 0, start: null, end: null, dated: false };
  }
  function summarizeResidences(p, formatDateFn, refYear) {
    if (!p) return null;
    const fmt = formatDateFn || (s => s || '');
    const nowYear = typeof refYear === 'number' ? refYear : new Date().getFullYear();
    let raw = (p.events || [])
      .filter(e => e.kind === 'RESI' && (e.plac || e.detail))
      .map((e, idx) => ({ plac: String(e.plac || e.detail || '').trim(), date: String(e.date || '').trim(), idx }));
    if (!raw.length && p.resi) {
      raw = String(p.resi)
        .split(/;\s*/)
        .map(s => s.trim())
        .filter(Boolean)
        .map((plac, idx) => ({ plac, date: '', idx }));
    }
    if (!raw.length) return null;

    // First pass: extract raw start points for chronological nextStartYear lookup
    const withRawStart = raw.map(e => {
      const clean = e.date.replace(/@#D[^@]+@/g, '').trim();
      const fm = clean.match(/^FROM\s+(.+?)(?:\s+TO\s+.+)?$/i) || clean.match(/^BET\s+(.+?)\s+AND\s+.+$/i);
      const rawStart = fm ? parseGedcomPoint(fm[1], false) : (clean && !/^TO\s+/i.test(clean) ? parseGedcomPoint(clean, false) : null);
      const tm = clean.match(/^TO\s+(.+)$/i);
      const rawSort = rawStart != null ? rawStart : (tm ? parseGedcomPoint(tm[1], true) : null);
      return { ...e, rawStart, rawSort };
    });
    const chrono = withRawStart.slice().sort((a, b) => {
      const ad = a.rawSort != null ? 0 : 1;
      const bd = b.rawSort != null ? 0 : 1;
      if (ad !== bd) return ad - bd;
      if (a.rawSort != null && b.rawSort != null && a.rawSort !== b.rawSort) return a.rawSort - b.rawSort;
      return a.idx - b.idx;
    });

    // Second pass: compute durations using next chronological start when open-ended
    const enriched = chrono.map((e, ci) => {
      let nextStart = null;
      if (/^FROM\s+/i.test(e.date.replace(/@#D[^@]+@/g, '').trim()) && !/\s+TO\s+/i.test(e.date) && e.rawStart != null) {
        for (let j = ci + 1; j < chrono.length; j++) {
          const ns = chrono[j].rawStart;
          if (ns != null && ns >= e.rawStart) {
            nextStart = ns;
            break;
          }
        }
      }
      const dur = computeResiDuration(e.date, p, nextStart, nowYear);
      const key = normPlaceKey(e.plac);
      return { ...e, dur, key };
    });

    const datedKeys = new Set();
    enriched.forEach(e => { if (e.dur.dated) datedKeys.add(e.key); });

    const seenDatePlace = new Set();
    const deduped = [];
    enriched.forEach(e => {
      if (!e.dur.dated && datedKeys.has(e.key)) return;
      const dpKey = `${e.date.toLowerCase()}||${e.key}`;
      if (seenDatePlace.has(dpKey)) return;
      seenDatePlace.add(dpKey);
      deduped.push(e);
    });

    const byKey = new Map();
    deduped.forEach(e => {
      let agg = byKey.get(e.key);
      if (!agg) {
        agg = {
          key: e.key,
          plac: e.plac,
          totalYears: 0,
          maxEnd: -Infinity,
          firstIdx: e.idx,
          bestStayYears: -1,
          datedPeriods: []
        };
        byKey.set(e.key, agg);
      }
      agg.totalYears += e.dur.years;
      const endVal = e.dur.end != null ? e.dur.end : (e.dur.start != null ? e.dur.start : -Infinity);
      if (endVal > agg.maxEnd) agg.maxEnd = endVal;
      if (e.dur.years > agg.bestStayYears) {
        agg.bestStayYears = e.dur.years;
        agg.plac = e.plac;
      }
      if (e.dur.dated && e.date) {
        const f = fmt(e.date);
        if (f && !agg.datedPeriods.includes(f)) agg.datedPeriods.push(f);
      }
    });

    const aggs = Array.from(byKey.values());
    aggs.sort((a, b) => {
      if (Math.abs(a.totalYears - b.totalYears) >= 0.05) return b.totalYears - a.totalYears;
      if (a.totalYears > 0 && a.maxEnd !== b.maxEnd) return b.maxEnd - a.maxEnd;
      return a.firstIdx - b.firstIdx;
    });
    const winner = aggs[0];
    let primaryPeriod = '';
    if (winner.datedPeriods.length === 1) {
      primaryPeriod = winner.datedPeriods[0];
    } else if (winner.datedPeriods.length > 1) {
      primaryPeriod = winner.datedPeriods.slice(0, 2).join(', ') + (winner.datedPeriods.length > 2 ? '…' : '');
    }
    const items = deduped.map(e => ({
      key: e.key,
      plac: e.plac,
      shortPlac: compactPlace(e.plac),
      date: e.date,
      dateLabel: e.date ? fmt(e.date) : '',
      isPrimary: e.key === winner.key
    }));
    return {
      primary: {
        key: winner.key,
        plac: winner.plac,
        totalYears: winner.totalYears,
        period: primaryPeriod
      },
      uniqueCount: byKey.size,
      otherUniqueCount: Math.max(0, byKey.size - 1),
      items
    };
  }
  /* RESIDENCE_SUMMARY_END */
  /* OCCUPATION_SUMMARY_START */
  function splitTopLevelSemicolons(str) {
    const out = [];
    let cur = '';
    let depth = 0;
    for (const ch of String(str || '')) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ';' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function normOccuKey(val) {
    return String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }
  function baseOccuKey(val) {
    let s = normOccuKey(val)
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/,\s*[^,]+$/, '')
      .replace(/\s+(?:i|på|vid|under|hos)\s+.+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (s === 'kyrkvärden') s = 'kyrkvärd';
    return s;
  }
  function scoreOccupation(val) {
    const words = normOccuKey(val).split(/[^a-zåäöé]+/).filter(Boolean);
    if (words.some(w => /(?:soldat|livgrenadjär|grenadjär|fältjägare|korpral|sergeant|fanjunkare|officer|ryttare|dragon|båtsman|klarinettblåsare|regementsmusiker|nämndeman|kyrkvärd|kyrkoväktare|fjärdingsman|sexman|klockare|rusthållare|riksdagsman|ordförande|medgrundare|kassör|borgmästare|rådman)(?:n|en|na|nen)?$/.test(w))) return 40;
    if (words.some(w => /(?:mästare|smed|snickare|skräddare|skomakare|tegelslagare|banvakt|banarbetare|rörmokare|eldare|sekreterare|assistent|perforatris|stansoperatris|skrivare|lärare|lärarinna|sjuksköterska|barnmorska|sömmerska|kokerska|kolare|mjölnare|sågare|timmerman|murare|målare|kusk|ingenjör)(?:n|en|na|nen)?$/.test(w))) return 30;
    if (words.some(w => /(?:hemmansägare|skattebonde|frälsebonde|lantbonde|danneman|bonde|brukare|arrendator|rättare)(?:n|en|na|nen)?$/.test(w))) return 20;
    if (words.some(w => /(?:torpare|arbetare|statare|hyttdräng|halldräng|biträde|broderi|försäljning|servering|hemmafru|fru)(?:n|en|na|t)?$/.test(w))) return 10;
    return 0;
  }
  function occuPlaceLabel(it) {
    if (!it || !it.plac) return '';
    const shortPlac = compactPlace(it.plac);
    if (!shortPlac) return '';
    const firstSeg = shortPlac.split(',')[0].trim().toLowerCase();
    if (firstSeg && String(it.val || '').toLowerCase().includes(firstSeg)) return '';
    return shortPlac;
  }
  function computeKvSpanLayout(os, rs, hasMilAkt) {
    const hasOccu = Boolean(os);
    const hasResi = Boolean(rs);
    const hasMil = Boolean(hasMilAkt);
    let occuFull = hasOccu && os.moreCount > 0;
    let milFull = false;
    let resiFull = hasResi && rs.otherUniqueCount > 0;
    const compactCount = (hasOccu && !occuFull ? 1 : 0) + (hasMil ? 1 : 0) + (hasResi && !resiFull ? 1 : 0);
    if (compactCount === 1) {
      if (hasOccu && !occuFull) occuFull = true;
      else if (hasMil) milFull = true;
      else if (hasResi && !resiFull) resiFull = true;
    } else if (compactCount === 3) {
      // Yrke + Soldatakt delar rad, Hemort får hel bredd (ingen ensam halv rad)
      resiFull = true;
    }
    return { occuFull, milFull, resiFull };
  }
  function parseOccuDuration(dateStr, p, nowYear) {
    const clean = String(dateStr || '').replace(/@#D[^@]+@/g, '').trim();
    if (!clean) return { years: 0, start: null, end: null, dated: false };
    const fm = clean.match(/^FROM\s+(.+?)(?:\s+TO\s+(.+))?$/i);
    if (fm) {
      const s = parseGedcomPoint(fm[1], false);
      const e = fm[2] ? parseGedcomPoint(fm[2], true) : (p && p.deatYear ? p.deatYear : nowYear);
      if (s != null && e != null && e >= s) {
        return { years: Math.max(0.5, e - s), start: s, end: e, dated: true };
      }
      if (s != null) return { years: 0.5, start: s, end: s, dated: true };
    }
    const bm = clean.match(/^BET\s+(.+?)\s+AND\s+(.+)$/i);
    if (bm) {
      const s = parseGedcomPoint(bm[1], false);
      const e = parseGedcomPoint(bm[2], true);
      if (s != null && e != null && e >= s) return { years: Math.max(0.5, e - s), start: s, end: e, dated: true };
    }
    const tm = clean.match(/^TO\s+(.+)$/i);
    if (tm) {
      const e = parseGedcomPoint(tm[1], true);
      if (e != null) return { years: 0.5, start: e, end: e, dated: true };
    }
    const s = parseGedcomPoint(clean, false);
    if (s != null) return { years: 0.5, start: s, end: s, dated: true };
    return { years: 0, start: null, end: null, dated: false };
  }
  function summarizeOccupations(p, formatDateFn, refYear) {
    if (!p) return null;
    const fmt = formatDateFn || (s => s || '');
    const nowYear = typeof refYear === 'number' ? refYear : new Date().getFullYear();
    const raw = [];
    if (Array.isArray(p.occus) && p.occus.length) {
      p.occus.forEach(o => {
        const val = String(o && o.val || '').trim();
        if (!val) return;
        const date = String(o.date || '').trim();
        const plac = String(o.plac || '').trim();
        const note = String(o.note || '').trim();
        const primary = Boolean(o.primary);
        const parts = (!primary && val.includes(';')) ? splitTopLevelSemicolons(val) : [val];
        parts.forEach(part => {
          raw.push({ val: part, date, plac, note, primary: primary && parts.length === 1, idx: raw.length });
        });
      });
    } else if (p.occu) {
      splitTopLevelSemicolons(p.occu).forEach(part => {
        raw.push({ val: part, date: '', plac: '', note: '', primary: false, idx: raw.length });
      });
    }
    const titl = String(p.titl || '').trim();
    if (!raw.length && !titl) return null;

    // Enrich with duration & normalization keys
    const enriched = raw.map(e => ({
      ...e,
      key: normOccuKey(e.val),
      baseKey: baseOccuKey(e.val),
      dur: parseOccuDuration(e.date, p, nowYear),
      score: scoreOccupation(e.val),
    }));

    // Deduplicate exact matches (preferring primary / dated / richer note/plac)
    const byExact = new Map();
    for (const e of enriched) {
      const exactKey = `${e.key}|${e.date.toLowerCase()}`;
      const prev = byExact.get(exactKey);
      if (!prev) {
        byExact.set(exactKey, e);
      } else {
        const prevRank = (prev.primary ? 4 : 0) + (prev.dur.dated ? 2 : 0) + (prev.note ? 1 : 0) + (prev.plac ? 1 : 0);
        const curRank = (e.primary ? 4 : 0) + (e.dur.dated ? 2 : 0) + (e.note ? 1 : 0) + (e.plac ? 1 : 0);
        if (curRank > prevRank) byExact.set(exactKey, { ...e, primary: e.primary || prev.primary });
        else if (e.primary && !prev.primary) prev.primary = true;
      }
    }
    let deduped = Array.from(byExact.values());

    // Drop redundant undated non-primary entries when a dated or primary entry shares the same base title
    // (keeping entries that carry richer parenthetical/regimental/employer details beyond a bare primary summary).
    const peersByBase = new Map();
    for (const e of deduped) {
      if (e.baseKey && (e.dur.dated || e.primary)) {
        const list = peersByBase.get(e.baseKey) || [];
        list.push(e);
        peersByBase.set(e.baseKey, list);
      }
    }
    deduped = deduped.filter(e => {
      if (!e.baseKey || e.primary || e.dur.dated || e.note) return true;
      const peers = peersByBase.get(e.baseKey);
      if (!peers) return true;
      if (peers.some(pr => pr.dur.dated)) return false;
      const primPeer = peers.find(pr => pr.primary);
      if (primPeer && e.key !== primPeer.key && e.val.length > primPeer.val.length + 3) return true;
      return false;
    });

    // Determine primary occupation
    const explicitPrimary = deduped.find(e => e.primary);
    let primaryEntry = null;
    let reason = 'score';
    let isSummaryOnly = false;
    if (explicitPrimary) {
      primaryEntry = explicitPrimary;
      reason = 'primary';
      const isCleanSummary = !explicitPrimary.dur.dated && !explicitPrimary.plac && !explicitPrimary.note;
      if (isCleanSummary && deduped.length > 1) isSummaryOnly = true;
    } else if (titl) {
      primaryEntry = { val: titl, date: '', plac: '', note: '', dur: { years: 0, start: null, end: null, dated: false }, score: 99, idx: -1 };
      reason = 'titl';
      isSummaryOnly = deduped.length > 0;
    } else {
      const longest = deduped.filter(e => e.dur.years >= 2).sort((a, b) => {
        if (Math.abs(b.dur.years - a.dur.years) >= 0.05) return b.dur.years - a.dur.years;
        if (b.score !== a.score) return b.score - a.score;
        return a.idx - b.idx;
      });
      if (longest.length) {
        primaryEntry = longest[0];
        reason = 'duration';
      } else {
        const byScore = deduped.slice().sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          const ad = a.dur.dated ? 0 : 1;
          const bd = b.dur.dated ? 0 : 1;
          if (ad !== bd) return ad - bd;
          return a.idx - b.idx;
        });
        primaryEntry = byScore[0];
        reason = 'score';
      }
    }

    // Build chronological expandable list
    const listPool = isSummaryOnly
      ? deduped.filter(e => e !== primaryEntry)
      : deduped;
    const chrono = listPool.slice().sort((a, b) => {
      const ad = a.dur.start != null ? 0 : 1;
      const bd = b.dur.start != null ? 0 : 1;
      if (ad !== bd) return ad - bd;
      if (a.dur.start != null && b.dur.start != null && a.dur.start !== b.dur.start) return a.dur.start - b.dur.start;
      return a.idx - b.idx;
    });
    const items = chrono.map(e => ({
      val: e.val,
      date: e.date,
      dateLabel: e.date ? fmt(e.date) : '',
      plac: e.plac,
      note: e.note,
      isPrimary: !isSummaryOnly && e === primaryEntry,
    }));
    const moreCount = isSummaryOnly ? items.length : Math.max(0, items.length - 1);
    const primaryPeriod = (!isSummaryOnly && primaryEntry.dur.dated && primaryEntry.date) ? fmt(primaryEntry.date) : '';

    return {
      primary: {
        val: primaryEntry.val,
        period: primaryPeriod,
        reason,
      },
      items,
      moreCount,
      isSummaryOnly,
    };
  }
  /* OCCUPATION_SUMMARY_END */
  /* ARCHIVE_NOTE_FMT_START */
  function isHiddenProfileNote(nt) {
    const s = String(nt || '').trim();
    return /^\[(NEGATIV SÖKNING|AI-STÄDNING|LÖST|ERSATT)(?=[\s\]\/–:-])/i.test(s);
  }
  function isArchiveNote(nt) {
    const s = String(nt || '').trim();
    return /^\[(NY FORSKNING|AI-KOMPLETTERING|AI-RÄTTELSE|AI-VERIFIERING|AI-FORSKNING|OVERIFIERAD LEDTRÅD|LEDTRÅD|BORTKOPPLAD|EJ VERIFIERAD|SOLDATAKT LEVERERAD|SOLDATREGISTERSÖKNING|GMR-KONTROLL|KÄLLKONTROLL|KÄLLKRITIK|KÄLLKOMPLETTERING|UPPFÖLJNING|VERIFIERAD|HOLGER-KÄLLA)(?=[\s\]\/–:-])/i.test(s)
      || /^Källurklipp(\s*&\s*tolkningstabell)?\s*:/i.test(s);
  }
  function searchableNotesOf(p) {
    return ((p && p.notes) || []).filter(nt => !isHiddenProfileNote(nt));
  }
  function storyNotesOf(p) {
    return searchableNotesOf(p).filter(nt => !isArchiveNote(nt));
  }
  function formatArchiveNoteText(nt) {
    const trimmed = String(nt || '').trim();
    const stripped = trimmed.replace(/^\[(NY FORSKNING|AI-KOMPLETTERING|AI-RÄTTELSE|AI-VERIFIERING)[^\]]*\]\s*/i, '');
    return stripped || trimmed;
  }
  /* ARCHIVE_NOTE_FMT_END */
  function shortName(p, maxLen) {
    if (!p) return '';
    if (p.nick) {
      const callFull = p.surn ? `${p.nick} ${p.surn}` : p.nick;
      if (callFull.length <= maxLen) return callFull;
      return callFull.slice(0, maxLen - 1) + '…';
    }
    const parts = p.name.split(/\s+/).filter(Boolean);
    if (p.name.length <= maxLen) return p.name;
    if (parts.length >= 2) {
      const firstLast = parts[0] + ' ' + parts[parts.length - 1];
      if (firstLast.length <= maxLen) return firstLast;
      return firstLast.slice(0, maxLen - 1) + '…';
    }
    return p.name.slice(0, maxLen - 1) + '…';
  }
  function quadrantColor(gen, slot) {
    const dk = isDark();
    if (gen === 0) return dk ? '#26231F' : '#DDD3C2';
    if (gen === 1) return dk ? (slot === 0 ? '#383028' : '#25323C') : (slot === 0 ? '#CDBCA6' : '#B4C7D5');
    const slots = Math.pow(2, gen);
    const q = Math.min(3, Math.floor((slot / slots) * 4));
    const pal = dk ? QUAD_PALETTES_DARK[q] : QUAD_PALETTES[q];
    return pal[Math.min(pal.length - 1, Math.max(0, gen - 2))];
  }
  function relationSwedish(gen, slot) {
    if (gen === 0) return 'Utgångsperson';
    let s = '';
    for (let i = gen - 1; i >= 0; i--) {
      const bit = (slot >> i) & 1;
      s += (bit === 0 ? 'far' : 'mor');
    }
    // Group Swedish kinship naturally: farfar, farmor, morfar, mormor
    const pairs = s.match(/(far|mor)(far|mor)/g) || [];
    const rem = s.length % 6 === 3 ? s.slice(-3) : '';
    let readable = '';
    for (let i = 0; i < s.length; i += 6) {
      const chunk = s.slice(i, i + 6);
      if (i > 0) readable += 's ';
      readable += chunk;
    }
    return readable.charAt(0).toUpperCase() + readable.slice(1) + ` (Gen ${gen + 1})`;
  }

  // Collect ancestor map for current rootId up to maxGen
  function buildAncestors(rootId, maxGen) {
    const nodes = []; // { id, gen, slot }
    const byId = new Map();
    function walk(id, gen, slot) {
      if (!id || !indis[id] || gen > maxGen) return;
      nodes.push({ id, gen, slot });
      if (!byId.has(id)) byId.set(id, { gen, slot });
      if (gen < maxGen) {
        const { f, m } = getParents(id);
        if (f) walk(f, gen + 1, slot * 2);
        if (m) walk(m, gen + 1, slot * 2 + 1);
      }
    }
    walk(rootId, 0, 0);
    return { nodes, byId };
  }

  // SVG element helper
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs, text) {
    const n = document.createElementNS(SVG_NS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // Restore personalized Home person & last chosen root from localStorage
  function getLs(k) { try { return localStorage.getItem(k); } catch { return null; } }
  function setLs(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} }
  const homePillEl = document.getElementById('root-home-pill');
  function updateHomePill() {
    if (!homePillEl) return;
    if (state.rootId !== state.homeId && indis[state.rootId] && indis[state.homeId]) {
      const rn = indis[state.rootId].name.split(' ')[0];
      const hn = indis[state.homeId].name.split(' ')[0];
      homePillEl.innerHTML = `<span>🌿 Rot: ${esc(rn)}</span><span style="opacity:.5">·</span><span>🏠 Till ${esc(hn)} ↺</span>`;
      homePillEl.classList.add('show');
    } else {
      homePillEl.classList.remove('show');
    }
  }
  function setRoot(id) {
    if (!id || !indis[id]) return;
    state.rootId = id;
    setLs('slakttrad_root', id);
    updateHomePill();
  }
  function setHome(id) {
    if (!id || !indis[id]) return;
    state.homeId = id;
    setLs('slakttrad_home', id);
    setRoot(id);
  }
  const savedHome = getLs('slakttrad_home');
  if (savedHome && indis[savedHome]) state.homeId = savedHome;
  const initialRoot = getLs('slakttrad_root');
  if (initialRoot && indis[initialRoot]) state.rootId = initialRoot;
  else state.rootId = state.homeId;
  updateHomePill();
  if (homePillEl) {
    homePillEl.addEventListener('click', () => {
      setRoot(state.homeId);
      switchView('tree');
      renderTree(true);
    });
  }

  // Recently visited people (localStorage, max 6)
  function getRecentIds() {
    try {
      const arr = JSON.parse(localStorage.getItem('slakttrad_recent') || '[]');
      return Array.isArray(arr) ? arr.filter(id => indis[id]).slice(0, 6) : [];
    } catch { return []; }
  }
  function pushRecentId(id) {
    if (!id || !indis[id]) return;
    const list = [id, ...getRecentIds().filter(x => x !== id)].slice(0, 6);
    setLs('slakttrad_recent', JSON.stringify(list));
  }
  function clearRecentIds() { setLs('slakttrad_recent', ''); }

  // Automatic Swedish & World Historical Milestones ("Under deras livstid")
  const HISTORICAL_EVENTS = [
    { y: 1523, lbl: 'Gustav Vasa väljs till kung', wiki: 'Gustav_Vasa' },
    { y: 1527, lbl: 'Reformationen i Sverige (Västerås riksdag)', wiki: 'Reformationen_i_Sverige' },
    { y: 1542, lbl: 'Dackefejden i Småland', wiki: 'Dackefejden' },
    { y: 1560, lbl: 'Gustav Vasa avlider & Erik XIV blir kung', wiki: 'Erik_XIV' },
    { y: 1563, lbl: 'Nordiska sjuårskriget bryter ut', wiki: 'Nordiska_sjuårskriget' },
    { y: 1571, lbl: 'Älvsborgs första lösen (rikstäckande skattelängd)', wiki: 'Älvsborgs_lösen' },
    { y: 1593, lbl: 'Uppsala möte befäster luthersk tro', wiki: 'Uppsala_möte' },
    { y: 1600, lbl: 'Linköpings blodbad', wiki: 'Linköpings_blodbad' },
    { y: 1611, lbl: 'Gustav II Adolf blir kung & Kalmarkriget', wiki: 'Gustav_II_Adolf' },
    { y: 1613, lbl: 'Älvsborgs andra lösen (1613–1619)', wiki: 'Älvsborgs_lösen' },
    { y: 1618, lbl: 'Trettioåriga kriget bryter ut i Europa', tag: 'Krig', wiki: 'Trettioåriga_kriget' },
    { y: 1626, lbl: 'Valloninvandringen till Upplands järnbruk tar fart', tag: 'Bruk & hantverk', wiki: 'Valloner_i_Sverige' },
    { y: 1628, lbl: 'Regalskeppet Vasa förliser i Stockholm', wiki: 'Regalskeppet_Vasa' },
    { y: 1632, lbl: 'Gustav II Adolf stupar vid Lützen', wiki: 'Slaget_vid_Lützen' },
    { y: 1636, lbl: 'Svenska Postverket grundas', wiki: 'Postverket' },
    { y: 1648, lbl: 'Westfaliska freden avslutar trettioåriga kriget', wiki: 'Westfaliska_freden' },
    { y: 1654, lbl: 'Drottning Kristina abdikerar', wiki: 'Drottning_Kristina' },
    { y: 1658, lbl: 'Freden i Roskilde – Skåne, Halland & Bohuslän blir svenskt', wiki: 'Freden_i_Roskilde' },
    { y: 1668, lbl: 'Sveriges riksbank & Lunds universitet grundas', wiki: 'Sveriges_riksbank' },
    { y: 1676, lbl: 'Slaget vid Lund', wiki: 'Slaget_vid_Lund' },
    { y: 1680, lbl: 'Karl XI:s reduktion & envälde', wiki: 'Karl_XI' },
    { y: 1686, lbl: '1686 års kyrkolag – kyrkbokföring blir lag', wiki: '1686_års_kyrkolag' },
    { y: 1697, lbl: 'Slottet Tre Kronor brinner', wiki: 'Slottet_Tre_Kronor' },
    { y: 1700, lbl: 'Stora nordiska kriget bryter ut', wiki: 'Stora_nordiska_kriget' },
    { y: 1709, lbl: 'Slaget vid Poltava', wiki: 'Slaget_vid_Poltava' },
    { y: 1718, lbl: 'Karl XII stupar vid Fredrikshald', wiki: 'Karl_XII' },
    { y: 1734, lbl: '1734 års lag införs', wiki: '1734_års_lag' },
    { y: 1749, lbl: 'Tabellverket – världens äldsta befolkningsstatistik', wiki: 'Tabellverket' },
    { y: 1766, lbl: 'Tryckfrihetsförordningen i Sverige', wiki: 'Tryckfrihetsförordningen' },
    { y: 1771, lbl: 'Gustav III blir kung', wiki: 'Gustav_III' },
    { y: 1788, lbl: 'Gustav III:s ryska krig', tag: 'Krig', wiki: 'Gustav_III:s_ryska_krig' },
    { y: 1792, lbl: 'Mordet på Gustav III', wiki: 'Mordet_på_Gustav_III' },
    { y: 1808, lbl: 'Finska kriget (1808–1809)', tag: 'Krig', wiki: 'Finska_kriget' },
    { y: 1809, lbl: 'Sverige förlorar Finland & ny regeringsform', wiki: '1809_års_regeringsform' },
    { y: 1814, lbl: 'Unionen med Norge bildas', wiki: 'Svensk-norska_unionen' },
    { y: 1842, lbl: 'Allmän folkskola införs i Sverige', wiki: 'Folkskola_i_Sverige' },
    { y: 1856, lbl: 'Sveriges första järnvägar öppnas', wiki: 'Järnvägens_historia_i_Sverige' },
    { y: 1867, lbl: 'Nödåren & svår missväxt (1867–1869)', wiki: 'Missväxtåren_1867–1869' },
    { y: 1880, lbl: 'Stora Amerikaemigrationen tar fart', tag: 'Emigrant', wiki: 'Emigrationen_från_Sverige_till_Nordamerika' },
    { y: 1905, lbl: 'Unionsupplösningen med Norge', wiki: 'Unionsupplösningen' },
    { y: 1914, lbl: 'Första världskriget bryter ut', wiki: 'Första_världskriget' },
    { y: 1918, lbl: 'Spanska sjukan i Sverige', wiki: 'Spanska_sjukan' },
    { y: 1921, lbl: 'Allmän & lika rösträtt i Sverige', wiki: 'Kvinnlig_rösträtt_i_Sverige' },
    { y: 1929, lbl: 'Börskraschen & depressionen', tag: 'Emigrant', wiki: 'Wall_Street-kraschen' },
    { y: 1939, lbl: 'Andra världskriget bryter ut', wiki: 'Andra_världskriget' },
    { y: 1945, lbl: 'Freden i Europa', wiki: 'Segerdagen' },
    { y: 1967, lbl: 'Högertrafikomläggningen (Dagen H)', wiki: 'Högertrafikomläggningen' },
    { y: 1969, lbl: 'Månlandningen (Apollo 11)', wiki: 'Apollo_11' },
    { y: 1989, lbl: 'Berlinmurens fall', wiki: 'Berlinmuren' },
    { y: 1995, lbl: 'Sverige går med i EU', wiki: 'Sveriges_medlemskap_i_Europeiska_unionen' }
  ];
  function renderHistoricalStrip(p) {
    if (!p || !p.birtYear) return '';
    const start = p.birtYear;
    const end = p.deatYear || Math.min(start + 74, new Date().getFullYear());
    const relevant = HISTORICAL_EVENTS.filter(ev => ev.y >= start && ev.y <= end);
    if (!relevant.length) return '';
    // Prioritize tag-matched events, then spread evenly across lifespan (max 6)
    const pTags = new Set(p.tags || []);
    let picked = [];
    if (relevant.length <= 6) {
      picked = relevant;
    } else {
      const tagged = relevant.filter(ev => ev.tag && pTags.has(ev.tag));
      const step = (relevant.length - 1) / 5;
      const set = new Set(tagged);
      for (let k = 0; k < 6 && set.size < 6; k++) set.add(relevant[Math.round(k * step)]);
      picked = [...set].sort((a, b) => a.y - b.y).slice(0, 6);
    }
    const approx = !p.deatYear && p.birtYear < 1920 ? ' (ca)' : '';
    return `<div class="section-hdr">Under ${p.sex === 'F' ? 'hennes' : (p.sex === 'M' ? 'hans' : 'personens')} livstid${approx}</div>
      <div class="hist-strip">${picked.map(ev => {
        const age = ev.y - start;
        const ageTxt = age === 0 ? 'nyfödd' : `${age} år`;
        const href = ev.wiki ? `https://sv.wikipedia.org/wiki/${encodeURIComponent(ev.wiki)}` : '';
        return href
          ? `<a class="hist-pill" href="${href}" target="_blank" rel="noopener" title="Läs mer om ${esc(ev.lbl)} på Wikipedia"><strong>${ev.y}</strong> ${esc(ev.lbl)} <span class="hist-age">(${ageTxt})</span><span class="hist-wiki">↗</span></a>`
          : `<span class="hist-pill"><strong>${ev.y}</strong> ${esc(ev.lbl)} <span class="hist-age">(${ageTxt})</span></span>`;
      }).join('')}</div>`;
  }

  const nextSteps = Array.isArray(TREE_DATA.nextSteps) ? TREE_DATA.nextSteps : [];
  const manualNextSteps = Array.isArray(TREE_DATA.manualNextSteps) ? TREE_DATA.manualNextSteps : [];
  const nextStepsToggle = document.getElementById('next-steps-toggle');
  const nextStepsPanel = document.getElementById('next-steps-panel');
  const nextStepsCount = document.getElementById('next-steps-count');
  const NEXT_STEPS_KEY = 'slakttrad_next_steps_open';

  function getSavedNextStepsOpen() {
    try {
      const v = localStorage.getItem(NEXT_STEPS_KEY);
      if (v === '1') return true;
      if (v === '0') return false;
    } catch {}
    return null;
  }
  function saveNextStepsOpen(open) {
    try { localStorage.setItem(NEXT_STEPS_KEY, open ? '1' : '0'); } catch {}
  }

  let nextStepsOpen = window.innerWidth > 1080
    ? (getSavedNextStepsOpen() === true)
    : false;

  function renderNextStepItemHtml(it, badgeHtml, extraCls) {
    const validIds = (it.personIds || []).filter(pid => indis[pid]);
    const clickable = validIds.length > 0;
    const chips = validIds.map(pid =>
      `<button type="button" class="ns-person-chip" data-pid="${esc(pid)}">${esc(indis[pid].name)} →</button>`
    ).join('');
    const urgentBadge = it.urgent && it.urgentBadge
      ? `<span class="ns-urgent-badge">${esc(it.urgentBadge)}</span>`
      : '';
    return `<li class="ns-item${extraCls ? ' ' + extraCls : ''}${clickable ? ' clickable' : ''}"${clickable ? ` data-pid="${esc(validIds[0])}"` : ''}>
      ${badgeHtml}
      <div class="ns-body">
        <div class="ns-item-title">${esc(it.title || '')}${urgentBadge}</div>
        ${it.detail ? `<div class="ns-item-detail">${esc(it.detail)}</div>` : ''}
        ${chips ? `<div class="ns-people">${chips}</div>` : ''}
      </div>
    </li>`;
  }

  function renderNextSteps() {
    if (!nextStepsPanel || !nextStepsToggle) return;
    const hasAny = nextSteps.length > 0 || manualNextSteps.length > 0;
    if (!hasAny) {
      nextStepsToggle.style.display = 'none';
      nextStepsPanel.style.display = 'none';
      return;
    }
    if (nextStepsCount) {
      nextStepsCount.textContent = (nextSteps.length && manualNextSteps.length)
        ? `${nextSteps.length}+${manualNextSteps.length}`
        : String(nextSteps.length || manualNextSteps.length);
    }
    let html = '';
    if (nextSteps.length > 0) {
      const itemsHtml = nextSteps.map((it, idx) =>
        renderNextStepItemHtml(it, `<span class="ns-num">${idx + 1}</span>`, '')
      ).join('');
      html += `<div class="ns-head"><span class="ns-title">Topp ${nextSteps.length} · Nästa steg</span><span class="ns-sub">från TODO.md</span></div><ol class="ns-list">${itemsHtml}</ol>`;
    }
    if (manualNextSteps.length > 0) {
      const manualHtml = manualNextSteps.map(it =>
        renderNextStepItemHtml(
          it,
          `<span class="ns-num ${it.urgent ? 'ns-num-urgent' : 'ns-num-manual'}" aria-hidden="true">${it.urgent ? '!' : '•'}</span>`,
          it.urgent ? 'ns-item-urgent' : 'ns-item-manual'
        )
      ).join('');
      const headCls = nextSteps.length > 0 ? 'ns-subhead' : 'ns-head';
      html += `<div class="${headCls}"><span class="ns-title">Kräver mänsklig insats</span><span class="ns-sub">${manualNextSteps.length} st</span></div><ul class="ns-list ns-manual-list">${manualHtml}</ul>`;
    }
    nextStepsPanel.innerHTML = html;
    nextStepsPanel.querySelectorAll('.ns-person-chip').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const pid = btn.dataset.pid;
        if (!pid) return;
        if (window.innerWidth <= 1080) {
          nextStepsOpen = false;
          syncNextStepsVisibility();
        }
        openPerson(pid);
      });
    });
    nextStepsPanel.querySelectorAll('.ns-item.clickable').forEach(li => {
      li.addEventListener('click', () => {
        const pid = li.dataset.pid;
        if (!pid) return;
        if (window.innerWidth <= 1080) {
          nextStepsOpen = false;
          syncNextStepsVisibility();
        }
        openPerson(pid);
      });
    });
  }

  function syncNextStepsVisibility() {
    if (!nextStepsToggle || !nextStepsPanel) return;
    const show = state.view === 'tree' && (nextSteps.length > 0 || manualNextSteps.length > 0);
    nextStepsToggle.style.display = show ? 'inline-flex' : 'none';
    nextStepsToggle.setAttribute('aria-expanded', String(show && nextStepsOpen));
    nextStepsPanel.style.display = (show && nextStepsOpen) ? 'block' : 'none';
  }

  if (nextStepsToggle) {
    nextStepsToggle.addEventListener('click', e => {
      e.stopPropagation();
      nextStepsOpen = !nextStepsOpen;
      if (window.innerWidth > 1080) saveNextStepsOpen(nextStepsOpen);
      syncNextStepsVisibility();
    });
  }
  document.addEventListener('click', e => {
    if (!nextStepsOpen || window.innerWidth > 1080) return;
    if (nextStepsPanel && !nextStepsPanel.contains(e.target) && nextStepsToggle && !nextStepsToggle.contains(e.target)) {
      nextStepsOpen = false;
      syncNextStepsVisibility();
    }
  });

  // Render Radial Fan Chart
  const svg = document.getElementById('tree-canvas');
  const vp  = document.getElementById('tree-viewport');
  let lastBounds = { x: -700, y: -700, w: 1400, h: 900 };

  function getMaxDepth(rootId) {
    let best = 0;
    const seen = new Set();
    function walk(id, gen) {
      if (!id || !isVisible(indis[id]) || seen.has(id) || gen > 30) return;
      seen.add(id);
      if (gen > best) best = gen;
      const { f, m } = getParents(id);
      if (f) walk(f, gen + 1);
      if (m) walk(m, gen + 1);
    }
    walk(rootId, 0);
    return best;
  }
  const genSelectEl = document.getElementById('gen-select');
  function refreshGenOptions() {
    const depth = Math.max(8, getMaxDepth(state.rootId));
    const curVal = genSelectEl.value || 'all';
    genSelectEl.innerHTML = '';
    for (let g = 5; g <= depth; g++) {
      const opt = document.createElement('option');
      opt.value = String(g);
      opt.textContent = `${g} generationer`;
      genSelectEl.appendChild(opt);
    }
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = `Alla (${depth} steg)`;
    genSelectEl.appendChild(allOpt);
    if (curVal === 'all' || parseInt(curVal, 10) > depth) {
      genSelectEl.value = 'all';
      state.maxGen = 99;
    } else {
      genSelectEl.value = curVal;
      state.maxGen = parseInt(curVal, 10);
    }
  }

  function renderTree(autoFit) {
    vp.innerHTML = '';
    refreshGenOptions();
    syncNextStepsVisibility();
    const { nodes } = buildAncestors(state.rootId, state.maxGen);
    if (state.layout === 'fan') renderFan(nodes);
    else renderPedigree(nodes);
    if (autoFit) fitView();
    else applyTransform();
  }

  function polar(r, deg) {
    const rad = (deg * Math.PI) / 180;
    return [r * Math.cos(rad), r * Math.sin(rad)];
  }
  function wedgePath(r0, r1, a0, a1) {
    const [x0, y0] = polar(r0, a0);
    const [x1, y1] = polar(r1, a0);
    const [x2, y2] = polar(r1, a1);
    const [x3, y3] = polar(r0, a1);
    const large = (a1 - a0) > 180 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r1} ${r1} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${r0} ${r0} 0 ${large} 0 ${x0.toFixed(2)} ${y0.toFixed(2)} Z`;
  }
  function arcPath(r, a0, a1) {
    const [x0, y0] = polar(r, a0);
    const [x1, y1] = polar(r, a1);
    const large = (a1 - a0) > 180 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  function renderFan(nodes) {
    const startAngle = -225;
    const totalSpan  = 270;
    const R0 = 64;
    const baseRingW = [78, 84, 92, 102, 110, 118, 122, 122];
    const maxActualGen = nodes.reduce((m, n) => Math.max(m, n.gen), 1);
    const ringW = [];
    for (let g = 1; g <= maxActualGen; g++) ringW.push(baseRingW[g - 1] || 118);
    const rStarts = [0];
    let acc = R0;
    for (let g = 1; g <= maxActualGen; g++) { rStarts.push(acc); acc += ringW[g - 1]; }
    const outerR = rStarts[maxActualGen] + ringW[Math.max(0, maxActualGen - 1)];

    // Subtle concentric guide rings
    for (let g = 1; g <= maxActualGen; g++) {
      const r = rStarts[g] + ringW[g - 1];
      vp.appendChild(el('path', {
        d: arcPath(r, startAngle, startAngle + totalSpan),
        fill: 'none', stroke: isDark() ? 'rgba(138,131,119,0.16)' : 'rgba(82,74,62,0.24)', 'stroke-width': 1
      }));
    }

    // Draw wedges (outer -> inner or inner -> outer)
    nodes.forEach(n => {
      const p = indis[n.id];
      if (!p) return;
      const g = el('g', { class: 'wedge' + (state.selectedId === n.id ? ' selected' : ''), 'data-id': n.id });

      const dk = isDark();
      if (n.gen === 0) {
        g.appendChild(el('circle', {
          cx: 0, cy: 0, r: R0 - 2,
          class: 'wedge-fill', fill: dk ? '#23201C' : '#FAF7F1', stroke: dk ? '#4A443B' : '#9E9380', 'stroke-width': 1.8
        }));
        const activeRoot = (meta.roots || []).find(rt => rt.id === state.rootId);
        const label = (activeRoot && activeRoot.centerLabel) ? activeRoot.centerLabel : shortName(p, 16);
        const sub   = (activeRoot && activeRoot.centerSub)   ? activeRoot.centerSub   : lifespan(p);
        g.appendChild(el('text', {
          x: 0, y: -4, 'text-anchor': 'middle', 'font-family': 'Georgia, serif',
          'font-size': 12.5, 'font-weight': 700, fill: dk ? '#EDE8DF' : '#1F1E1B'
        }, label));
        g.appendChild(el('text', {
          x: 0, y: 14, 'text-anchor': 'middle', 'font-size': 10.5, fill: dk ? '#A8A194' : '#575147'
        }, sub));
      } else {
        const slots = Math.pow(2, n.gen);
        const a0 = startAngle + (n.slot / slots) * totalSpan;
        const a1 = startAngle + ((n.slot + 1) / slots) * totalSpan;
        const r0 = rStarts[n.gen];
        const r1 = r0 + ringW[n.gen - 1];
        const isAi = state.highlightAiNew && p.origin === 'ai_new';
        const isLead = p.origin === 'ext_lead';
        const hlTag = activeHighlightTag(p);
        const tm = hlTag ? tagMeta(hlTag) : null;
        const hasMedia = state.highlightMedia && p.media && p.media.length > 0;
        const hasReport = state.highlightReports && p.reports && p.reports.length > 0;
        const hasTodo = state.highlightTodos && hasOpenTodo(n.id);
        const fill = tm ? (dk ? tm.fillDk : tm.fill)
          : (hasReport ? (dk ? '#3B211A' : '#F7E3DC')
          : (hasMedia ? (dk ? '#2F1F3E' : '#EFE4F8')
          : (hasTodo ? (dk ? '#382D16' : '#F3E3B8')
          : (isAi ? (dk ? '#183529' : '#D6EFE3')
          : (isLead ? (dk ? '#1A1917' : '#F6F3EC')
          : quadrantColor(n.gen, n.slot))))));
        const midA = (a0 + a1) / 2;
        const midR = (r0 + r1) / 2;
        const arcH = midR * ((a1 - a0) * Math.PI / 180);
        const strokeW = (tm || hasReport || hasMedia || hasTodo)
          ? Math.min(2.2, Math.max(0.45, arcH * 0.10))
          : ((isAi || isLead)
            ? Math.min(1.8, Math.max(0.38, arcH * 0.085))
            : (n.gen <= 3 ? 1.5 : Math.min(1.0, Math.max(0.42, arcH * 0.08))));
        const dashOn = Math.min(4.0, Math.max(0.9, arcH * 0.20));
        const dashOff = Math.min(2.5, Math.max(0.6, arcH * 0.13));

        g.appendChild(el('path', {
          d: wedgePath(r0, r1, a0, a1),
          class: 'wedge-fill', fill,
          stroke: tm ? (dk ? tm.colDk : tm.col)
            : (hasReport ? (dk ? '#E07A5F' : '#B3472B')
            : (hasMedia ? (dk ? '#B282E0' : '#6E3B9A')
            : (hasTodo ? (dk ? '#D9A441' : '#9A6318')
            : (isAi ? (dk ? '#4BB386' : '#1F6E50')
            : (isLead ? (dk ? '#8C857A' : '#6B6358')
            : (dk ? '#141311' : '#B5AA97')))))),
          'stroke-width': strokeW.toFixed(2),
          ...(isLead && !tm && !hasReport && !hasMedia && !hasTodo ? { 'stroke-dasharray': `${dashOn.toFixed(1)} ${dashOff.toFixed(1)}` } : {})
        }));

        // Labels inside wedge
        const [tx, ty] = polar(midR, midA);

        if (n.gen <= 2) {
          // Tangential text
          const rot = midA + 90;
          const tg = el('g', { transform: `translate(${tx.toFixed(2)},${ty.toFixed(2)}) rotate(${rot.toFixed(2)})` });
          const fs = n.gen === 1 ? 13 : 11.5;
          tg.appendChild(el('text', {
            x: 0, y: -4, 'text-anchor': 'middle', 'font-family': 'Georgia, serif',
            'font-size': fs, 'font-weight': 600, fill: dk ? '#EFEAE1' : '#1F1E1B', 'pointer-events': 'none'
          }, shortName(p, n.gen === 1 ? 26 : 22)));
          tg.appendChild(el('text', {
            x: 0, y: 12, 'text-anchor': 'middle', 'font-size': fs - 2,
            fill: dk ? '#B4ADA0' : '#4A453C', 'pointer-events': 'none'
          }, lifespan(p)));
          g.appendChild(tg);
        } else {
          // Radial text aligned along spoke (flipped cleanly on left half) + semantic zoom fade
          const leftSide = midA < -90;
          const rot = leftSide ? midA + 180 : midA;
          const tg = el('g', {
            class: 'fan-lbl',
            'data-arch': arcH.toFixed(2),
            transform: `translate(${tx.toFixed(2)},${ty.toFixed(2)}) rotate(${rot.toFixed(2)})`
          });
          const fsMap = { 3: 10.5, 4: 9.2, 5: 7.8, 6: 6.6, 7: 5.5, 8: 4.6, 9: 3.9, 10: 3.3 };
          const maxCh = { 3: 18, 4: 20, 5: 22, 6: 22, 7: 22, 8: 20, 9: 20, 10: 18 };
          const baseFs = fsMap[n.gen] || Math.max(1.2, 3.3 * Math.pow(0.85, n.gen - 10));
          const fsSingle = Math.min(baseFs, Math.max(0.8, arcH * 0.46));
          const fsDual = Math.min(baseFs, Math.max(0.65, arcH * 0.29));
          const ls = lifespan(p);
          const aiPrefix = (tm ? `${tm.icon} ` : '') + (isAi ? '✦ ' : (isLead ? '? ' : ''));
          tg.appendChild(el('text', {
            class: 'fan-name',
            'data-fs-single': fsSingle.toFixed(2),
            'data-fs-dual': fsDual.toFixed(2),
            'data-y-single': (fsSingle * 0.34).toFixed(2),
            'data-y-dual': (-fsDual * 0.20).toFixed(2),
            x: 0, y: (ls ? -fsDual * 0.20 : fsSingle * 0.34).toFixed(2), 'text-anchor': 'middle',
            'font-size': (ls ? fsDual : fsSingle).toFixed(2), 'font-weight': 600,
            fill: tm ? (dk ? tm.txtDk : tm.txt) : (hasTodo ? (dk ? '#F2CF82' : '#5C3808') : (isAi ? (dk ? '#8BE4BA' : '#144D36') : (isLead ? (dk ? '#C9C2B6' : '#4E483F') : (dk ? '#EDE8DF' : '#1E1C18')))),
            'pointer-events': 'none'
          }, aiPrefix + shortName(p, maxCh[n.gen] || 20)));
          if (ls) {
            tg.appendChild(el('text', {
              class: 'fan-sub',
              x: 0, y: (fsDual * 0.90).toFixed(2), 'text-anchor': 'middle',
              'font-size': (fsDual * 0.80).toFixed(2), fill: dk ? '#ABA496' : '#4A453C', 'pointer-events': 'none'
            }, ls));
          }
          g.appendChild(tg);
        }
      }

      attachNodeEvents(g, n.id, relationSwedish(n.gen, n.slot));
      vp.appendChild(g);
    });

    const bottomY = Math.max(R0 + 80, outerR * Math.sin(Math.PI / 4) + 55);
    lastBounds = { x: -outerR - 30, y: -outerR - 30, w: (outerR + 30) * 2, h: outerR + 30 + bottomY };
  }

  // Render Classic Horizontal Pedigree Tree
  function renderPedigree(nodes) {
    const colW = 240, nodeW = 196, nodeH = 52;
    const byGenSlot = new Map();
    nodes.forEach(n => byGenSlot.set(`${n.gen}:${n.slot}`, n));

    // Compact vertical layout via recursive subtree positioning
    const pos = new Map();
    let leafY = 0;
    const rowGap = 64;

    function layoutSub(gen, slot) {
      const key = `${gen}:${slot}`;
      if (!byGenSlot.has(key)) return null;
      const fY = gen < state.maxGen ? layoutSub(gen + 1, slot * 2) : null;
      const mY = gen < state.maxGen ? layoutSub(gen + 1, slot * 2 + 1) : null;
      let y;
      if (fY !== null && mY !== null) y = (fY + mY) / 2;
      else if (fY !== null) y = fY;
      else if (mY !== null) y = mY;
      else { y = leafY; leafY += rowGap; }
      pos.set(key, { x: gen * colW, y, node: byGenSlot.get(key) });
      return y;
    }
    layoutSub(0, 0);

    // Draw connectors first
    const dk = isDark();
    pos.forEach((pObj, key) => {
      const { gen, slot } = pObj.node;
      const x1 = pObj.x + nodeW, y1 = pObj.y + nodeH / 2;
      [slot * 2, slot * 2 + 1].forEach(cSlot => {
        const ck = `${gen + 1}:${cSlot}`;
        if (!pos.has(ck)) return;
        const cObj = pos.get(ck);
        const x2 = cObj.x, y2 = cObj.y + nodeH / 2;
        const mx = (x1 + x2) / 2;
        vp.appendChild(el('path', {
          d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
          fill: 'none', stroke: dk ? '#4A443C' : '#9E9382', 'stroke-width': 1.4
        }));
      });
    });

    // Draw cards
    let maxX = nodeW, maxY = nodeH;
    pos.forEach(pObj => {
      const { id, gen, slot } = pObj.node;
      const p = indis[id];
      const x = pObj.x, y = pObj.y;
      maxX = Math.max(maxX, x + nodeW);
      maxY = Math.max(maxY, y + nodeH);
      const isAi = state.highlightAiNew && p.origin === 'ai_new';
      const isLead = p.origin === 'ext_lead';
      const hlTag = activeHighlightTag(p);
      const tm = hlTag ? tagMeta(hlTag) : null;
      const hasMedia = state.highlightMedia && p.media && p.media.length > 0;
      const hasReport = state.highlightReports && p.reports && p.reports.length > 0;
      const hasTodo = state.highlightTodos && hasOpenTodo(id);
      const col = tm ? (dk ? tm.colDk : tm.col) : (hasReport ? (dk ? '#E07A5F' : '#B3472B') : (hasMedia ? (dk ? '#B282E0' : '#6E3B9A') : (hasTodo ? (dk ? '#D9A441' : '#9A6318') : (isAi ? (dk ? '#4BB386' : '#1F6E50') : (isLead ? (dk ? '#7A7368' : '#857C6E') : quadrantColor(gen, slot))))));

      const g = el('g', { class: 'ped-node' + (state.selectedId === id ? ' selected' : ''), 'data-id': id });
      g.appendChild(el('rect', {
        x, y, width: nodeW, height: nodeH, rx: 10,
        class: 'node-bg', fill: tm ? (dk ? tm.pfillDk : tm.pfill) : (hasReport ? (dk ? '#311C16' : '#FDF2EE') : (hasMedia ? (dk ? '#281C35' : '#F8F2FC') : (hasTodo ? (dk ? '#2F2513' : '#F8EED4') : (isAi ? (dk ? '#162C23' : '#F2FAF6') : (isLead ? (dk ? '#1A1917' : '#F3EFE6') : (dk ? '#1F1D19' : '#FAF7F1')))))),
        stroke: tm ? (dk ? tm.colDk : tm.col) : (hasReport ? (dk ? '#E07A5F' : '#B3472B') : (hasMedia ? (dk ? '#B282E0' : '#6E3B9A') : (hasTodo ? (dk ? '#D9A441' : '#9A6318') : (isAi ? (dk ? '#4BB386' : '#1F6E50') : (isLead ? (dk ? '#8C857A' : '#6B6358') : (dk ? '#38332C' : '#C6BBA8')))))),
        'stroke-width': (tm || hasReport || hasMedia || hasTodo) ? 2.1 : (isAi || isLead ? 1.6 : 1),
        'stroke-dasharray': isLead && !tm && !hasReport && !hasMedia && !hasTodo ? '4 2.5' : ''
      }));
      g.appendChild(el('rect', { x, y, width: 7, height: nodeH, rx: 4, fill: col }));
      g.appendChild(el('text', {
        x: x + 16, y: y + 22, 'font-family': 'Georgia, serif',
        'font-size': 12.5, 'font-weight': 700, fill: tm ? (dk ? tm.txtDk : tm.txt) : (hasReport ? (dk ? '#F4B4A2' : '#7D2812') : (hasMedia ? (dk ? '#D5B5F5' : '#532778') : (hasTodo ? (dk ? '#F2CF82' : '#5C3808') : (isAi ? (dk ? '#8BE4BA' : '#144D36') : (isLead ? (dk ? '#C9C2B6' : '#4E483F') : (dk ? '#EDE8DF' : '#1E1C18'))))))
      }, (tm ? `${tm.icon} ` : (hasReport ? '📄 ' : (hasTodo ? '📋 ' : ''))) + (isAi ? '✦ ' : (isLead ? '? ' : '')) + shortName(p, 21)));
      g.appendChild(el('text', {
        x: x + 16, y: y + 39, 'font-size': 11, fill: dk ? '#9F988C' : '#575147'
      }, [lifespan(p), p.birtPlac ? p.birtPlac.split(',')[0] : ''].filter(Boolean).join(' · ').slice(0, 28)));

      attachNodeEvents(g, id, relationSwedish(gen, slot));
      vp.appendChild(g);
    });

    lastBounds = { x: -30, y: -30, w: maxX + 60, h: maxY + 60 };
  }

  // Tooltip + Click events on tree nodes
  function isTouchDevice() {
    return Boolean(window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches);
  }
  const tooltip = document.getElementById('tooltip');
  let dragMoved = false;
  function attachNodeEvents(g, id, relText) {
    const p = indis[id];
    g.addEventListener('mouseenter', e => {
      if (isTouchDevice()) return;
      tooltip.querySelector('.tt-name').textContent = (p.origin === 'ai_new' ? '✦ [NY / AI] ' : (p.origin === 'ext_lead' ? '? [OVERIFIERAD LEDTRÅD] ' : '')) + p.name;
      const origLbl = p.origin === 'ai_new'
        ? 'Ny forskning (AI / Riksarkivet)'
        : (p.origin === 'ai_updated'
          ? 'Original + AI-komplettering'
          : (p.origin === 'ext_lead' ? 'Overifierad ledtråd (annan forskare – ej källbelagd)' : ''));
      const metaParts = [lifespan(p), p.birtPlac, relText, origLbl].filter(Boolean);
      tooltip.querySelector('.tt-meta').textContent = metaParts.join(' · ');
      tooltip.classList.add('show');
    });
    g.addEventListener('mousemove', e => {
      if (isTouchDevice()) return;
      tooltip.style.left = e.clientX + 'px';
      tooltip.style.top = e.clientY + 'px';
    });
    g.addEventListener('mouseleave', () => tooltip.classList.remove('show'));
    g.addEventListener('click', e => {
      if (dragMoved) return;
      e.stopPropagation();
      openPerson(id, relText);
    });
  }

  // Pan & Zoom + semantic zoom label visibility for outer fan rings
  function updateFanLabelVisibility() {
    if (state.layout !== 'fan') return;
    const lbls = vp.querySelectorAll('.fan-lbl');
    for (let i = 0; i < lbls.length; i++) {
      const g = lbls[i];
      const arcH = parseFloat(g.dataset.arch || '30');
      const pxH = arcH * state.scale;
      if (pxH < 15) {
        g.style.display = 'none';
      } else {
        g.style.display = '';
        g.style.opacity = pxH < 20 ? ((pxH - 15) / 5).toFixed(2) : '1';
        const sub = g.querySelector('.fan-sub');
        const nm = g.querySelector('.fan-name');
        if (nm) {
          if (sub && pxH >= 28) {
            sub.style.display = '';
            sub.style.opacity = pxH < 35 ? ((pxH - 28) / 7).toFixed(2) : '1';
            nm.setAttribute('font-size', nm.dataset.fsDual || nm.getAttribute('font-size'));
            nm.setAttribute('y', nm.dataset.yDual || '0');
          } else {
            if (sub) sub.style.display = 'none';
            nm.setAttribute('font-size', nm.dataset.fsSingle || nm.getAttribute('font-size'));
            nm.setAttribute('y', nm.dataset.ySingle || '0');
          }
        }
      }
    }
  }
  function applyTransform() {
    vp.setAttribute('transform', `translate(${state.tx.toFixed(1)},${state.ty.toFixed(1)}) scale(${state.scale.toFixed(4)})`);
    document.getElementById('zoom-reset').textContent = Math.round(state.scale * 100) + '%';
    updateFanLabelVisibility();
  }
  function fitView() {
    const rect = svg.getBoundingClientRect();
    const vw = rect.width || window.innerWidth;
    const vh = rect.height || window.innerHeight;
    const isMob = vw <= 760;
    const padX = isMob ? 16 : 48, padTop = isMob ? 64 : 70, padBot = isMob ? 122 : 86;
    const availW = Math.max(200, vw - padX * 2);
    const availH = Math.max(200, vh - padTop - padBot);
    const s = Math.min(availW / lastBounds.w, availH / lastBounds.h, 1.35);
    state.scale = Math.max(0.18, s);
    state.tx = (vw - lastBounds.w * state.scale) / 2 - lastBounds.x * state.scale;
    state.ty = padTop + (availH - lastBounds.h * state.scale) / 2 - lastBounds.y * state.scale;
    applyTransform();
  }
  function centerOnPerson(pid) {
    const nodeEl = vp.querySelector(`[data-id="${pid}"]`);
    if (!nodeEl) return false;
    const bb = nodeEl.getBBox();
    const cx = bb.x + bb.width / 2;
    const cy = bb.y + bb.height / 2;
    const rect = svg.getBoundingClientRect();
    const vw = rect.width || window.innerWidth;
    const vh = rect.height || window.innerHeight;
    const drawerOpen = drawer.classList.contains('open') && vw > 960;
    const availW = drawerOpen ? Math.max(240, vw - 444) : vw;
    const targetX = availW / 2;
    const targetY = vh / 2;
    const desiredScale = Math.min(2.4, Math.max(state.scale, 1.15));
    state.scale = desiredScale;
    state.tx = targetX - cx * state.scale;
    state.ty = targetY - cy * state.scale;
    applyTransform();
    return true;
  }
  function focusPersonFromSearch(pid) {
    const p = indis[pid];
    if (!p) return;
    let filterChanged = false;
    if (p.origin === 'ext_lead' && !state.showExternalLeads) {
      state.showExternalLeads = true;
      filterChanged = true;
    }
    if (p.origin === 'ai_new' && !state.showAiNew) {
      state.showAiNew = true;
      filterChanged = true;
    }
    if (filterChanged) syncFilterUI();
    if (state.view !== 'tree') switchView('tree');
    if (filterChanged || !vp.querySelector(`[data-id="${pid}"]`)) {
      if (!vp.querySelector(`[data-id="${pid}"]`) && !filterChanged) {
        setRoot(pid);
      }
      renderTree(false);
      if (!vp.querySelector(`[data-id="${pid}"]`)) {
        setRoot(pid);
        renderTree(false);
      }
    }
    openPerson(pid);
    requestAnimationFrame(() => centerOnPerson(pid));
  }
  function zoomAt(factor, cx, cy) {
    const ns = Math.min(12, Math.max(0.15, state.scale * factor));
    const ratio = ns / state.scale;
    state.tx = cx - (cx - state.tx) * ratio;
    state.ty = cy - (cy - state.ty) * ratio;
    state.scale = ns;
    applyTransform();
  }

  const activePointers = new Map();
  let sx = 0, sy = 0, stx = 0, sty = 0, downPtrType = 'mouse';
  let pinchDist = 0, pinchScale = 1, pinchMidX = 0, pinchMidY = 0;
  function getPinchState() {
    const pts = [...activePointers.values()];
    if (pts.length < 2) return null;
    const dx = pts[1].x - pts[0].x, dy = pts[1].y - pts[0].y;
    const rect = svg.getBoundingClientRect();
    return {
      dist: Math.hypot(dx, dy) || 1,
      midX: (pts[0].x + pts[1].x) / 2 - rect.left,
      midY: (pts[0].y + pts[1].y) / 2 - rect.top
    };
  }
  svg.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downPtrType = e.pointerType || 'mouse';
    if (activePointers.size === 1) {
      dragMoved = false;
      sx = e.clientX; sy = e.clientY; stx = state.tx; sty = state.ty;
      svg.classList.add('dragging');
    } else if (activePointers.size === 2) {
      dragMoved = true;
      const ps = getPinchState();
      if (ps) {
        pinchDist = ps.dist;
        pinchScale = state.scale;
        pinchMidX = ps.midX;
        pinchMidY = ps.midY;
      }
      svg.classList.add('dragging');
    }
  });
  window.addEventListener('pointermove', e => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size >= 2) {
      const ps = getPinchState();
      if (ps && pinchDist > 0) {
        const targetScale = Math.min(12, Math.max(0.15, pinchScale * (ps.dist / pinchDist)));
        const worldX = (pinchMidX - state.tx) / state.scale;
        const worldY = (pinchMidY - state.ty) / state.scale;
        state.scale = targetScale;
        state.tx = ps.midX - worldX * state.scale;
        state.ty = ps.midY - worldY * state.scale;
        pinchMidX = ps.midX;
        pinchMidY = ps.midY;
        applyTransform();
      }
      dragMoved = true;
      return;
    }
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const thresh = downPtrType === 'touch' ? 10 : 4;
    if (Math.hypot(dx, dy) > thresh) dragMoved = true;
    state.tx = stx + dx; state.ty = sty + dy;
    applyTransform();
  });
  function endPointer(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    if (activePointers.size === 1) {
      const rem = [...activePointers.values()][0];
      sx = rem.x; sy = rem.y; stx = state.tx; sty = state.ty;
      dragMoved = true;
    } else if (activePointers.size === 0) {
      svg.classList.remove('dragging');
      pinchDist = 0;
    }
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  document.getElementById('zoom-in').addEventListener('click', () => {
    const r = svg.getBoundingClientRect(); zoomAt(1.25, r.width / 2, r.height / 2);
  });
  document.getElementById('zoom-out').addEventListener('click', () => {
    const r = svg.getBoundingClientRect(); zoomAt(1 / 1.25, r.width / 2, r.height / 2);
  });
  document.getElementById('zoom-reset').addEventListener('click', fitView);

  // Person Drawer
  const drawer = document.getElementById('drawer');
  function openPerson(id, relLabel) {
    const p = indis[id];
    if (!p) return;
    tooltip.classList.remove('show');
    state.selectedId = id;
    pushRecentId(id);
    document.querySelectorAll('.wedge.selected,.ped-node.selected').forEach(x => x.classList.remove('selected'));
    document.querySelectorAll(`[data-id="${id}"]`).forEach(x => x.classList.add('selected'));

    renderPersonAvatar(p);
    document.getElementById('d-name').innerHTML = `${esc(p.name)}<button type="button" class="id-pill" id="d-id-copy" title="Klicka för att kopiera unikt person-ID (${esc(p.id)})">${esc(p.id)}</button>`;
    const idBtn = document.getElementById('d-id-copy');
    if (idBtn) {
      idBtn.addEventListener('click', () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(p.id).catch(() => {});
        }
        const orig = idBtn.textContent;
        idBtn.textContent = 'Kopierat!';
        setTimeout(() => { idBtn.textContent = orig; }, 1100);
      });
    }
    const subParts = [lifespan(p), p.birtPlac ? p.birtPlac.split(',')[0] : '', relLabel || ''].filter(Boolean);
    document.getElementById('d-dates').textContent = subParts.join(' · ');

    const missing = isMissingParent(id);
    const acts = document.getElementById('d-actions');
    const originBadge = p.origin === 'ai_new'
      ? '<span class="badge badge-ai-new">✦ Ny forskning (AI / Riksarkivet)</span>'
      : (p.origin === 'ai_updated'
          ? '<span class="badge badge-ai-upd">✓ Original + ✦ AI-komplettering</span>'
          : (p.origin === 'ext_lead'
              ? '<span class="badge badge-ext-lead">? Overifierad ledtråd (annan forskare)</span>'
              : '<span class="badge badge-orig">✓ Originalforskning</span>'));
    const tagBadges = (p.tags || []).map(t => tagBadgeHtml(t, false)).join('');
    const repBadge = (p.reports && p.reports.length)
      ? `<span class="badge badge-report">📄 ${p.reports.length === 1 ? 'Rapport' : `${p.reports.length} rapporter`}</span>`
      : '';
    const pTodos = getPersonTodos(id);
    const todoBadge = pTodos.length
      ? `<span class="badge badge-todo">📋 ${pTodos.length === 1 ? 'Öppen TODO' : `${pTodos.length} öppna TODOs`}</span>`
      : '';
    const jPreview = buildPersonJourney(p);
    const lifeMapBtn = jPreview.mappedCount > 0
      ? `<button class="btn-sm" id="btn-life-map" title="Spåra personens dokumenterade livshändelser på kartan">🗺 Livsresa (${jPreview.pins.length} ${jPreview.pins.length === 1 ? 'plats' : 'platser'})</button>`
      : '';
    const isHome = state.homeId === id;
    acts.innerHTML = `
      <button class="btn-sm primary" id="btn-view-in-tree">Visa som rot i trädet</button>
      <button class="btn-sm" id="btn-find-in-tree" title="Centrera personen i trädet utan att byta rot">🎯 Hitta i trädet</button>
      <button class="btn-sm" id="btn-set-home" title="${isHome ? 'Detta är din valda hem-person i denna webbläsare' : 'Sätt som din personliga hem-person (sparas i webbläsaren)'}" ${isHome ? 'disabled style="opacity:.75;cursor:default;"' : ''}>${isHome ? '🏠 Ditt hem' : '🏠 Sätt som hem'}</button>
      ${lifeMapBtn}
      ${originBadge}
      ${tagBadges}
      ${repBadge}
      ${todoBadge}
      ${missing ? '<span class="badge badge-cand">✦ Saknar föräldrar</span>' : ''}
    `;
    document.getElementById('btn-view-in-tree').addEventListener('click', () => {
      setRoot(id);
      switchView('tree');
      renderTree(true);
    });
    document.getElementById('btn-find-in-tree').addEventListener('click', () => {
      focusPersonFromSearch(id);
    });
    const homeBtn = document.getElementById('btn-set-home');
    if (homeBtn && !isHome) {
      homeBtn.addEventListener('click', () => {
        setHome(id);
        openPerson(id, relLabel);
        switchView('tree');
        renderTree(true);
      });
    }
    const lmBtn = document.getElementById('btn-life-map');
    if (lmBtn) lmBtn.addEventListener('click', () => openPersonJourney(id));

    updatePhotosTabVisibility(id);
    renderDrawerTab();
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    syncUrlHash();
  }

  function resolveRelPath(baseFile, rel) {
    if (/^https?:\/\//i.test(rel) || rel.startsWith('#') || rel.startsWith('/')) return rel;
    const baseParts = String(baseFile || '').split('/');
    baseParts.pop();
    const parts = rel.split('/');
    for (const seg of parts) {
      if (!seg || seg === '.') continue;
      if (seg === '..') baseParts.pop();
      else baseParts.push(seg);
    }
    return baseParts.join('/');
  }

  function renderMdInline(raw, baseFile) {
    let s = esc(raw);
    // Inline code first (protect content with placeholders)
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(`<code>${c}</code>`); return `\u0000CODE${codes.length - 1}\u0000`; });
    // Markdown links [text](url)
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt, url) => {
      const resolved = resolveRelPath(baseFile, url);
      if (reportTexts[resolved]) {
        return `<a href="${esc(resolved)}" class="rm-int-md" data-file="${esc(resolved)}" data-title="${esc(txt)}">${txt}</a>`;
      }
      return `<a href="${esc(resolved)}" target="_blank" rel="noopener">${txt} ↗</a>`;
    });
    // Angle-bracket autolinks <https://...>
    s = s.replace(/&lt;(https?:\/\/[^&\s]+)&gt;/g, (_, url) => `<a href="${url}" target="_blank" rel="noopener">${url} ↗</a>`);
    // Bold & italic
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
    // Restore code spans
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codes[Number(idx)]);
    return s;
  }

  function renderMarkdown(md, baseFile) {
    const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    let out = '';
    let i = 0;
    const isTableSep = l => /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(l);
    const splitRow = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      // Horizontal rule
      if (/^\s*---+\s*$/.test(line)) { out += '<hr>'; i++; continue; }

      // Headings
      const hm = line.match(/^(#{1,4})\s+(.*)$/);
      if (hm) {
        const lvl = hm[1].length;
        out += `<h${lvl}>${renderMdInline(hm[2].trim(), baseFile)}</h${lvl}>`;
        i++; continue;
      }

      // Standalone image ![alt](src)
      const im = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (im) {
        const src = resolveRelPath(baseFile, im[2].trim());
        out += `<div class="rm-img-wrap"><a href="${esc(src)}" target="_blank" rel="noopener" title="Öppna fullstor bild i ny flik"><img src="${esc(src)}" alt="${esc(im[1])}" loading="lazy" /></a></div>`;
        i++; continue;
      }

      // Blockquote / GitHub Alert
      if (/^\s*>\s?/.test(line)) {
        const bqLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          bqLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        let cls = '';
        let alertLbl = '';
        const am = bqLines[0] && bqLines[0].match(/^\[!(NOTE|IMPORTANT|TIP|WARNING)\]\s*$/i);
        if (am) {
          const kind = am[1].toUpperCase();
          cls = kind === 'IMPORTANT' || kind === 'WARNING' ? ' class="rm-alert-important"' : ' class="rm-alert-note"';
          alertLbl = `<span class="rm-alert-title">${kind === 'IMPORTANT' ? 'Viktig slutsats' : (kind === 'WARNING' ? 'Observera' : 'Notering')}</span>`;
          bqLines.shift();
        }
        const bodyHtml = bqLines.join('\n').split(/\n\s*\n/).map(p => `<p>${p.split('\n').map(l => renderMdInline(l, baseFile)).join('<br>')}</p>`).join('');
        out += `<blockquote${cls}>${alertLbl}${bodyHtml}</blockquote>`;
        continue;
      }

      // GFM Table
      if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const headers = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        out += '<div class="rm-tbl-wrap"><table><thead><tr>' + headers.map(h => `<th>${renderMdInline(h, baseFile)}</th>`).join('') + '</tr></thead><tbody>';
        rows.forEach(r => {
          out += '<tr>' + headers.map((_, ci) => `<td>${renderMdInline(r[ci] || '', baseFile)}</td>`).join('') + '</tr>';
        });
        out += '</tbody></table></div>';
        continue;
      }

      // Unordered list
      if (/^\s*[-*]\s+/.test(line)) {
        out += '<ul>';
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          out += `<li>${renderMdInline(lines[i].replace(/^\s*[-*]\s+/, ''), baseFile)}</li>`;
          i++;
        }
        out += '</ul>';
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        out += '<ol>';
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          out += `<li>${renderMdInline(lines[i].replace(/^\s*\d+\.\s+/, ''), baseFile)}</li>`;
          i++;
        }
        out += '</ol>';
        continue;
      }

      // Paragraph
      const pLines = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|---+|>\s?|[-*]\s+|\d+\.\s+|!\[)/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) {
        pLines.push(lines[i]);
        i++;
      }
      out += `<p>${pLines.map(l => renderMdInline(l, baseFile)).join('<br>')}</p>`;
    }
    return out;
  }

  const reportModal = document.getElementById('report-modal');
  function openReportModal(file, title) {
    const md = reportTexts[file];
    if (!md) { window.open(file, '_blank', 'noopener'); return; }
    activeReportFile = file;
    document.getElementById('rm-title').textContent = title || file;
    document.getElementById('rm-path').textContent = file;
    document.getElementById('rm-open-raw').setAttribute('href', file);
    const cont = document.getElementById('rm-content');
    cont.innerHTML = renderMarkdown(md, file);
    cont.querySelectorAll('a.rm-int-md').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      openReportModal(a.dataset.file, a.dataset.title);
    }));
    reportModal.classList.add('open');
    reportModal.setAttribute('aria-hidden', 'false');
    reportModal.querySelector('.rm-body').scrollTop = 0;
    syncUrlHash();
  }
  function closeReportModal() {
    activeReportFile = null;
    reportModal.classList.remove('open');
    reportModal.setAttribute('aria-hidden', 'true');
    syncUrlHash();
  }
  document.getElementById('rm-close').addEventListener('click', closeReportModal);
  reportModal.addEventListener('click', e => { if (e.target === reportModal) closeReportModal(); });

  function renderReportsBlock(reports) {
    if (!reports || !reports.length) return '';
    let out = `<div id="d-reports" class="section-hdr">Rapporter &amp; biografier (${reports.length})</div><div class="report-list">`;
    reports.forEach(r => {
      const isMd = /\.md$/i.test(r.file) && Boolean(reportTexts[r.file]);
      const ext = (r.file.split('.').pop() || 'FIL').toUpperCase();
      if (isMd) {
        out += `<a class="report-card js-open-report" href="${esc(r.file)}" data-file="${esc(r.file)}" data-title="${esc(r.title)}">
          <span class="report-ico">📄</span>
          <span class="report-meta">
            <span class="report-title">${esc(r.title)}</span>
            <span class="report-sub">${esc(r.file)}</span>
          </span>
          <span class="report-ext">Läs rapport</span>
        </a>`;
      } else {
        out += `<a class="report-card" href="${esc(r.file)}" target="_blank" rel="noopener">
          <span class="report-ico">📄</span>
          <span class="report-meta">
            <span class="report-title">${esc(r.title)}</span>
            <span class="report-sub">${esc(r.file)}</span>
          </span>
          <span class="report-ext">${esc(ext)} ↗</span>
        </a>`;
      }
    });
    out += `</div>`;
    return out;
  }
  function bindReportCards(container) {
    container.querySelectorAll('.js-open-report').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      openReportModal(a.dataset.file, a.dataset.title);
    }));
  }

  // Fullscreen Media Lightbox with zoom, pan, arrow navigation & face tagging
  const lbModal = document.getElementById('media-lightbox');
  const lbStage = document.getElementById('lb-stage');
  const lbCanvas = document.getElementById('lb-canvas');
  const lbImg = document.getElementById('lb-img');
  const lbTagLayer = document.getElementById('lb-tag-layer');
  const lbSide = document.getElementById('lb-side');
  const lbTitle = document.getElementById('lb-title');
  const lbCounter = document.getElementById('lb-counter');
  const lbPrev = document.getElementById('lb-prev');
  const lbNext = document.getElementById('lb-next');
  const lbOpenSrc = document.getElementById('lb-open-src');
  const lbOpenRaw = document.getElementById('lb-open-raw');
  const lbZoomResetBtn = document.getElementById('lb-zoom-reset');
  const lbToggleTagsBtn = document.getElementById('lb-toggle-tags');
  const lbTagModeBtn = document.getElementById('lb-tag-mode');
  const lbState = {
    items: [], idx: 0, scale: 1, tx: 0, ty: 0,
    dragging: false, sx: 0, sy: 0, stx: 0, sty: 0,
    showTags: true, tagMode: false, activeTagIdx: -1, focusPid: null,
    editingIdx: null, draftBox: null, editorPid: null, editorLabel: '', editorNote: '', editorUncertain: false, editorAvatar: false,
    drawing: false, drawStart: null, drawRectEl: null
  };

  function fitLbCanvas() {
    if (!lbImg.naturalWidth || !lbImg.naturalHeight) return;
    const maxW = Math.max(120, lbStage.clientWidth * 0.92);
    const maxH = Math.max(120, lbStage.clientHeight * 0.92);
    const ratio = Math.min(maxW / lbImg.naturalWidth, maxH / lbImg.naturalHeight);
    lbCanvas.style.width = `${Math.round(lbImg.naturalWidth * ratio)}px`;
    lbCanvas.style.height = `${Math.round(lbImg.naturalHeight * ratio)}px`;
  }
  function applyLbTransform() {
    lbCanvas.style.transform = `translate(${lbState.tx}px, ${lbState.ty}px) scale(${lbState.scale})`;
    lbZoomResetBtn.textContent = `${Math.round(lbState.scale * 100)}%`;
  }
  function resetLbTransform() { lbState.scale = 1; lbState.tx = 0; lbState.ty = 0; applyLbTransform(); }
  function tagDisplayName(t) {
    if (t.pid && indis[t.pid]) return indis[t.pid].name;
    return t.label || 'Okänd person';
  }
  function syncLbTagHighlights() {
    lbTagLayer.querySelectorAll('.lb-tag-box').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.tidx) === lbState.activeTagIdx);
    });
    lbSide.querySelectorAll('.lb-tag-row').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.tidx) === lbState.activeTagIdx);
    });
  }
  function openTagEditor(idx, box) {
    const item = lbState.items[lbState.idx];
    if (!item) return;
    const tags = getPhotoTags(item.file);
    lbState.editingIdx = idx;
    if (idx >= 0 && tags[idx]) {
      const t = tags[idx];
      lbState.draftBox = { x: t.x, y: t.y, w: t.w, h: t.h };
      lbState.editorPid = t.pid || null;
      lbState.editorLabel = t.label || '';
      lbState.editorNote = t.note || '';
      lbState.editorUncertain = Boolean(t.uncertain);
      lbState.editorAvatar = Boolean(t.avatar);
      lbState.activeTagIdx = idx;
    } else {
      lbState.draftBox = box;
      lbState.editorPid = null;
      lbState.editorLabel = '';
      lbState.editorNote = '';
      lbState.editorUncertain = false;
      lbState.editorAvatar = false;
      lbState.activeTagIdx = -1;
    }
    renderLbTagOverlay();
    renderLbSide();
    const sEl = document.getElementById('lb-ed-search');
    if (sEl) setTimeout(() => sEl.focus(), 20);
  }
  function closeTagEditor() {
    lbState.editingIdx = null;
    lbState.draftBox = null;
    renderLbTagOverlay();
    renderLbSide();
  }
  function renderLbTagOverlay() {
    const item = lbState.items[lbState.idx];
    lbTagLayer.innerHTML = '';
    lbStage.classList.toggle('tag-mode', lbState.tagMode);
    lbTagModeBtn.classList.toggle('active', lbState.tagMode);
    if (!item) return;
    const tags = getPhotoTags(item.file);
    lbToggleTagsBtn.style.display = tags.length > 0 ? 'inline-flex' : 'none';
    lbToggleTagsBtn.classList.toggle('active', lbState.showTags || lbState.tagMode);
    if (!lbState.showTags && !lbState.tagMode) return;

    tags.forEach((t, i) => {
      const box = document.createElement('div');
      const isUnknown = !t.pid || !indis[t.pid];
      box.className = 'lb-tag-box' + (t.uncertain ? ' uncertain' : '') + (isUnknown ? ' unknown' : '') + (i === lbState.activeTagIdx ? ' active' : '');
      box.dataset.tidx = String(i);
      box.style.left = `${t.x}%`;
      box.style.top = `${t.y}%`;
      box.style.width = `${t.w}%`;
      box.style.height = `${t.h}%`;

      const lbl = document.createElement('div');
      const nameTxt = tagDisplayName(t);
      const yr = t.pid && indis[t.pid] ? lifespan(indis[t.pid]) : '';
      const suffix = [t.uncertain ? '(osäker)' : '', yr].filter(Boolean).join(' · ');
      lbl.className = 'lb-tag-label' + ((t.y + t.h > 80) ? ' above' : '') + (!isUnknown && !lbState.tagMode ? ' clickable' : '');
      lbl.textContent = suffix ? `${nameTxt} · ${suffix}` : nameTxt;
      if (t.note) lbl.title = t.note;
      lbl.addEventListener('click', e => {
        e.stopPropagation();
        if (lbState.tagMode) {
          openTagEditor(i);
        } else if (!isUnknown) {
          closeLightbox();
          focusPersonFromSearch(t.pid);
        }
      });
      box.appendChild(lbl);

      box.addEventListener('pointerenter', () => {
        if (lbState.activeTagIdx === -1 || !lbState.tagMode) {
          lbTagLayer.querySelectorAll('.lb-tag-box').forEach(x => x.classList.toggle('active', x === box));
          lbSide.querySelectorAll('.lb-tag-row').forEach(x => x.classList.toggle('active', Number(x.dataset.tidx) === i));
        }
      });
      box.addEventListener('pointerleave', () => syncLbTagHighlights());
      box.addEventListener('click', e => {
        e.stopPropagation();
        if (lbState.tagMode) {
          openTagEditor(i);
        } else {
          lbState.activeTagIdx = (lbState.activeTagIdx === i) ? -1 : i;
          syncLbTagHighlights();
        }
      });
      lbTagLayer.appendChild(box);
    });

    if (lbState.editingIdx === -1 && lbState.draftBox) {
      const dr = document.createElement('div');
      dr.className = 'lb-draw-rect';
      dr.style.left = `${lbState.draftBox.x}%`;
      dr.style.top = `${lbState.draftBox.y}%`;
      dr.style.width = `${lbState.draftBox.w}%`;
      dr.style.height = `${lbState.draftBox.h}%`;
      lbTagLayer.appendChild(dr);
    }
  }
  function renderLbEdResults(query) {
    const resEl = document.getElementById('lb-ed-results');
    if (!resEl) return;
    const q = String(query || '').trim().toLowerCase();
    const qClean = q.replace(/^@|@$/g, '');
    const all = Object.values(indis);
    const hits = [];
    for (const p of all) {
      if (!q) {
        hits.push(p);
      } else {
        const hay = [p.name, p.nick || '', p.id, p.birtYear || '', p.birtPlac || ''].join(' ').toLowerCase();
        if (hay.includes(q) || p.id.toLowerCase().replace(/@/g, '').includes(qClean)) hits.push(p);
      }
      if (hits.length >= 8 && !q) break;
    }
    const top = hits.slice(0, 8);
    let html = `<button type="button" class="lb-ed-res" data-sel-pid=""><strong>Okänd / ej i trädet</strong><span class="lb-ed-res-sub">Ange egen beskrivning i fältet nedan</span></button>`;
    top.forEach(p => {
      const sub = [lifespan(p), p.birtPlac ? p.birtPlac.split(',')[0] : '', p.id].filter(Boolean).join(' · ');
      html += `<button type="button" class="lb-ed-res" data-sel-pid="${esc(p.id)}"><strong>${esc(p.name)}</strong><span class="lb-ed-res-sub">${esc(sub)}</span></button>`;
    });
    resEl.innerHTML = html;
    resEl.querySelectorAll('.lb-ed-res').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.selPid || null;
        lbState.editorPid = pid;
        if (pid) lbState.editorLabel = '';
        renderLbSide();
      });
    });
  }
  function renderLbSide() {
    const item = lbState.items[lbState.idx];
    if (!item) return;
    const tags = getPhotoTags(item.file);
    let sideHtml = '';

    if (lbState.tagMode) {
      sideHtml += `<div class="lb-tag-hint"><strong>Taggningsläge:</strong> Dra en ruta (eller klicka) på ett ansikte i bilden för att tagga en person. Klicka på en befintlig ram för att redigera den.</div>`;
    }

    if (lbState.editingIdx !== null && lbState.draftBox) {
      const selPerson = lbState.editorPid && indis[lbState.editorPid] ? indis[lbState.editorPid] : null;
      sideHtml += `<div class="lb-tag-editor">
        <div class="lb-ed-title">${lbState.editingIdx >= 0 ? 'Redigera bildtagg' : 'Ny bildtagg'}</div>
        ${selPerson ? `
          <div class="lb-ed-sel">
            <span>${esc(selPerson.name)} <span style="opacity:.75;font-weight:400;">(${esc(selPerson.id)})</span></span>
            <button type="button" class="lb-mini-btn" id="lb-ed-clear-pid" title="Byt person">✕</button>
          </div>
        ` : `
          <div>
            <label class="lb-ed-lbl" for="lb-ed-search">Sök person i trädet (namn, ID, födelseår)</label>
            <input id="lb-ed-search" class="lb-ed-input" type="text" placeholder="T.ex. Ed Johnson, I136, 1894…" autocomplete="off" />
          </div>
          <div id="lb-ed-results" class="lb-ed-results"></div>
          <div>
            <label class="lb-ed-lbl" for="lb-ed-label">Eller etikett för okänd / ej i trädet</label>
            <input id="lb-ed-label" class="lb-ed-input" type="text" value="${esc(lbState.editorLabel)}" placeholder="T.ex. Okänd man till höger" />
          </div>
        `}
        <div>
          <label class="lb-ed-lbl" for="lb-ed-note">Notis (valfri)</label>
          <input id="lb-ed-note" class="lb-ed-input" type="text" value="${esc(lbState.editorNote)}" placeholder="T.ex. Bläckkryss under på originalet" />
        </div>
        <label class="lb-ed-chk"><input type="checkbox" id="lb-ed-uncertain" ${lbState.editorUncertain ? 'checked' : ''} /> Osäker identifiering (?)</label>
        ${selPerson ? `<label class="lb-ed-chk"><input type="checkbox" id="lb-ed-avatar" ${lbState.editorAvatar ? 'checked' : ''} /> Använd som profilbild för ${esc(selPerson.givn || selPerson.name)}</label>` : ''}
        <div class="lb-ed-acts">
          <button type="button" class="lb-btn active" id="lb-ed-save">Spara tagg</button>
          <button type="button" class="lb-btn" id="lb-ed-cancel">Avbryt</button>
          ${lbState.editingIdx >= 0 ? `<button type="button" class="lb-mini-btn danger" id="lb-ed-delete" style="margin-left:auto;padding:5px 9px;">Ta bort</button>` : ''}
        </div>
      </div>`;
    }

    if (tags.length) {
      sideHtml += `<div class="lb-side-hdr">Taggade personer (${tags.length})</div><div class="lb-tag-list">`;
      tags.forEach((t, i) => {
        const p = t.pid && indis[t.pid] ? indis[t.pid] : null;
        const nameTxt = tagDisplayName(t);
        const metaParts = [];
        if (p && lifespan(p)) metaParts.push(lifespan(p));
        if (t.uncertain) metaParts.push('osäker (?)');
        if (t.avatar) metaParts.push('profilbild');
        if (t.note) metaParts.push(t.note);
        sideHtml += `<div class="lb-tag-row${i === lbState.activeTagIdx ? ' active' : ''}" data-tidx="${i}">
          <div class="lb-tag-row-info">
            <div class="lb-tag-row-name">${esc(nameTxt)}${p ? '' : ' <span style="opacity:.65;font-weight:400;">(ej länkad)</span>'}</div>
            ${metaParts.length ? `<div class="lb-tag-row-meta">${esc(metaParts.join(' · '))}</div>` : ''}
          </div>
          <div class="lb-tag-row-acts">
            ${p && !lbState.tagMode ? `<button type="button" class="lb-mini-btn js-lb-jump" data-pid="${esc(p.id)}" title="Öppna person i trädet">→</button>` : ''}
            ${lbState.tagMode && p ? `<button type="button" class="lb-mini-btn js-lb-avatar${t.avatar ? ' star-on' : ''}" data-tidx="${i}" title="Sätt som profilbild">★</button>` : ''}
            ${lbState.tagMode ? `<button type="button" class="lb-mini-btn js-lb-edit" data-tidx="${i}" title="Redigera tagg">✎</button>` : ''}
            ${lbState.tagMode ? `<button type="button" class="lb-mini-btn danger js-lb-del" data-tidx="${i}" title="Ta bort tagg">✕</button>` : ''}
          </div>
        </div>`;
      });
      sideHtml += `</div>`;
    } else if (lbState.tagMode) {
      sideHtml += `<div class="lb-side-hdr">Taggade personer (0)</div><div class="lb-side-txt" style="font-size:0.75rem;color:#9C9486;">Inga taggar ännu på den här bilden.</div>`;
    }

    if (item.origText) sideHtml += `<div class="lb-side-hdr">Originaltext</div><div class="lb-side-txt orig">${esc(item.origText)}</div>`;
    if (item.modernText) sideHtml += `<div class="lb-side-hdr">${item.origText ? 'Modern tolkning' : 'Beskrivning'}</div><div class="lb-side-txt">${esc(item.modernText)}</div>`;
    if (item.svText) sideHtml += `<div class="lb-side-hdr">Svensk översättning</div><div class="lb-side-txt">${esc(item.svText)}</div>`;

    const allPids = [...new Set([...(item.pids || []), ...tags.map(t => t.pid).filter(Boolean)])].filter(pid => indis[pid]);
    if (allPids.length) {
      sideHtml += `<div class="lb-side-hdr">Kopplade personer (${allPids.length})</div><div class="lb-people">${allPids.map(pid => `<button type="button" class="lb-person-chip" data-pid="${esc(pid)}">${esc(indis[pid].name)}</button>`).join('')}</div>`;
    }

    if (photoTagsDirty) {
      sideHtml += `<div class="lb-draft-bar">
        <div class="lb-draft-msg">Du har osparade bildtaggar (sparade lokalt i webbläsaren). Ladda ner eller kopiera filen och lägg in som <code>kallor/foton/bildtaggar.json</code> i repot.</div>
        <div class="lb-draft-btns">
          <button type="button" class="lb-btn active" id="lb-draft-download">⬇ Ladda ner bildtaggar.json</button>
          <button type="button" class="lb-btn" id="lb-draft-copy">📋 Kopiera JSON</button>
          <button type="button" class="lb-btn" id="lb-draft-reset">↺ Återställ</button>
        </div>
      </div>`;
    }

    sideHtml += `<div class="lb-side-hdr">Fil</div><div class="lb-side-txt" style="font-size:0.7188rem;color:#9C9486;word-break:break-all;">${esc(item.file)}</div>`;
    lbSide.innerHTML = sideHtml;

    // Bind tag editor controls
    const sEl = document.getElementById('lb-ed-search');
    if (sEl) {
      renderLbEdResults('');
      sEl.addEventListener('input', () => renderLbEdResults(sEl.value));
    }
    const clrPid = document.getElementById('lb-ed-clear-pid');
    if (clrPid) clrPid.addEventListener('click', () => { lbState.editorPid = null; lbState.editorAvatar = false; renderLbSide(); });
    const lblEl = document.getElementById('lb-ed-label');
    if (lblEl) lblEl.addEventListener('input', () => { lbState.editorLabel = lblEl.value; });
    const noteEl = document.getElementById('lb-ed-note');
    if (noteEl) noteEl.addEventListener('input', () => { lbState.editorNote = noteEl.value; });
    const uncEl = document.getElementById('lb-ed-uncertain');
    if (uncEl) uncEl.addEventListener('change', () => { lbState.editorUncertain = uncEl.checked; });
    const avEl = document.getElementById('lb-ed-avatar');
    if (avEl) avEl.addEventListener('change', () => { lbState.editorAvatar = avEl.checked; });
    const cancelBtn = document.getElementById('lb-ed-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeTagEditor);
    const saveBtn = document.getElementById('lb-ed-save');
    if (saveBtn) saveBtn.addEventListener('click', () => {
      const b = lbState.draftBox;
      const newTag = {
        x: Number(b.x.toFixed(2)),
        y: Number(b.y.toFixed(2)),
        w: Number(b.w.toFixed(2)),
        h: Number(b.h.toFixed(2)),
        pid: lbState.editorPid || null
      };
      if (!newTag.pid && lbState.editorLabel.trim()) newTag.label = lbState.editorLabel.trim();
      if (lbState.editorNote.trim()) newTag.note = lbState.editorNote.trim();
      if (lbState.editorUncertain) newTag.uncertain = true;
      if (newTag.pid && lbState.editorAvatar) {
        for (const list of Object.values(photoTagsState)) {
          if (Array.isArray(list)) list.forEach(ot => { if (ot && ot.pid === newTag.pid) delete ot.avatar; });
        }
        newTag.avatar = true;
      }
      if (!Array.isArray(photoTagsState[item.file])) photoTagsState[item.file] = [];
      if (lbState.editingIdx >= 0 && photoTagsState[item.file][lbState.editingIdx]) {
        photoTagsState[item.file][lbState.editingIdx] = newTag;
        lbState.activeTagIdx = lbState.editingIdx;
      } else {
        photoTagsState[item.file].push(newTag);
        lbState.activeTagIdx = photoTagsState[item.file].length - 1;
      }
      lbState.editingIdx = null;
      lbState.draftBox = null;
      savePhotoTagsDraft();
      renderLbTagOverlay();
      renderLbSide();
    });
    const edDelBtn = document.getElementById('lb-ed-delete');
    if (edDelBtn) edDelBtn.addEventListener('click', () => {
      if (lbState.editingIdx >= 0 && Array.isArray(photoTagsState[item.file])) {
        photoTagsState[item.file].splice(lbState.editingIdx, 1);
        if (!photoTagsState[item.file].length) delete photoTagsState[item.file];
        lbState.editingIdx = null;
        lbState.draftBox = null;
        lbState.activeTagIdx = -1;
        savePhotoTagsDraft();
        renderLbTagOverlay();
        renderLbSide();
      }
    });

    // Bind tag list rows
    lbSide.querySelectorAll('.lb-tag-row').forEach(row => {
      const i = Number(row.dataset.tidx);
      row.addEventListener('pointerenter', () => {
        lbTagLayer.querySelectorAll('.lb-tag-box').forEach(x => x.classList.toggle('active', Number(x.dataset.tidx) === i));
      });
      row.addEventListener('pointerleave', () => syncLbTagHighlights());
      row.addEventListener('click', e => {
        if (e.target.closest('button')) return;
        lbState.activeTagIdx = (lbState.activeTagIdx === i) ? -1 : i;
        syncLbTagHighlights();
      });
    });
    lbSide.querySelectorAll('.js-lb-jump').forEach(b => b.addEventListener('click', () => {
      closeLightbox();
      focusPersonFromSearch(b.dataset.pid);
    }));
    lbSide.querySelectorAll('.js-lb-edit').forEach(b => b.addEventListener('click', () => {
      openTagEditor(Number(b.dataset.tidx));
    }));
    lbSide.querySelectorAll('.js-lb-del').forEach(b => b.addEventListener('click', () => {
      const i = Number(b.dataset.tidx);
      if (Array.isArray(photoTagsState[item.file])) {
        photoTagsState[item.file].splice(i, 1);
        if (!photoTagsState[item.file].length) delete photoTagsState[item.file];
        if (lbState.editingIdx === i) { lbState.editingIdx = null; lbState.draftBox = null; }
        lbState.activeTagIdx = -1;
        savePhotoTagsDraft();
        renderLbTagOverlay();
        renderLbSide();
      }
    }));
    lbSide.querySelectorAll('.js-lb-avatar').forEach(b => b.addEventListener('click', () => {
      const i = Number(b.dataset.tidx);
      const t = (photoTagsState[item.file] || [])[i];
      if (!t || !t.pid) return;
      const turningOn = !t.avatar;
      for (const list of Object.values(photoTagsState)) {
        if (Array.isArray(list)) list.forEach(ot => { if (ot && ot.pid === t.pid) delete ot.avatar; });
      }
      if (turningOn) t.avatar = true;
      savePhotoTagsDraft();
      renderLbTagOverlay();
      renderLbSide();
    }));

    // Bind draft export bar
    const dlBtn = document.getElementById('lb-draft-download');
    if (dlBtn) dlBtn.addEventListener('click', () => {
      const jsonTxt = JSON.stringify(photoTagsState, null, 2) + '\n';
      const blob = new Blob([jsonTxt], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'bildtaggar.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 500);
    });
    const cpBtn = document.getElementById('lb-draft-copy');
    if (cpBtn) cpBtn.addEventListener('click', () => {
      const jsonTxt = JSON.stringify(photoTagsState, null, 2) + '\n';
      const done = () => {
        const orig = cpBtn.textContent;
        cpBtn.textContent = '✓ Kopierat!';
        setTimeout(() => { cpBtn.textContent = orig; }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(jsonTxt).then(done).catch(() => {});
      } else {
        const ta = document.createElement('textarea');
        ta.value = jsonTxt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch {}
        document.body.removeChild(ta);
        done();
      }
    });
    const rsBtn = document.getElementById('lb-draft-reset');
    if (rsBtn) rsBtn.addEventListener('click', () => {
      lbState.editingIdx = null;
      lbState.draftBox = null;
      lbState.activeTagIdx = -1;
      resetPhotoTagsDraft();
      renderLbTagOverlay();
      renderLbSide();
    });

    lbSide.querySelectorAll('.lb-person-chip').forEach(b => b.addEventListener('click', () => {
      closeLightbox();
      focusPersonFromSearch(b.dataset.pid);
    }));
  }
  function renderLightboxItem() {
    const item = lbState.items[lbState.idx];
    if (!item) return;
    resetLbTransform();
    lbState.editingIdx = null;
    lbState.draftBox = null;
    const tags = getPhotoTags(item.file);
    lbState.activeTagIdx = lbState.focusPid ? tags.findIndex(t => t.pid === lbState.focusPid) : -1;
    lbImg.onload = () => fitLbCanvas();
    lbImg.src = item.file;
    lbImg.alt = item.title || item.file;
    if (lbImg.complete && lbImg.naturalWidth) fitLbCanvas();
    lbTitle.textContent = item.title || item.file;
    lbCounter.textContent = lbState.items.length > 1 ? `${lbState.idx + 1} / ${lbState.items.length}` : '';
    lbPrev.style.display = lbState.items.length > 1 ? 'flex' : 'none';
    lbNext.style.display = lbState.items.length > 1 ? 'flex' : 'none';
    lbOpenRaw.setAttribute('href', item.file);
    if (item.url) {
      lbOpenSrc.setAttribute('href', item.url);
      lbOpenSrc.style.display = 'inline-flex';
    } else {
      lbOpenSrc.style.display = 'none';
    }
    renderLbTagOverlay();
    renderLbSide();
  }
  function openLightbox(items, idx = 0, opts = {}) {
    if (!items || !items.length) return;
    lbState.items = items;
    lbState.idx = Math.max(0, Math.min(idx, items.length - 1));
    lbState.focusPid = opts.focusPid || null;
    lbState.tagMode = Boolean(opts.startTagMode);
    lbState.showTags = true;
    lbModal.classList.add('open');
    lbModal.setAttribute('aria-hidden', 'false');
    renderLightboxItem();
    setTimeout(fitLbCanvas, 20);
  }
  function closeLightbox() {
    lbState.tagMode = false;
    lbState.editingIdx = null;
    lbState.draftBox = null;
    lbModal.classList.remove('open');
    lbModal.setAttribute('aria-hidden', 'true');
  }
  function stepLightbox(delta) {
    if (lbState.items.length < 2) return;
    lbState.idx = (lbState.idx + delta + lbState.items.length) % lbState.items.length;
    renderLightboxItem();
  }
  function zoomLightbox(factor) {
    lbState.scale = Math.min(5, Math.max(0.5, lbState.scale * factor));
    if (lbState.scale <= 1.01) { lbState.tx = 0; lbState.ty = 0; }
    applyLbTransform();
  }
  document.getElementById('lb-close').addEventListener('click', closeLightbox);
  lbPrev.addEventListener('click', () => stepLightbox(-1));
  lbNext.addEventListener('click', () => stepLightbox(1));
  document.getElementById('lb-zoom-in').addEventListener('click', () => zoomLightbox(1.3));
  document.getElementById('lb-zoom-out').addEventListener('click', () => zoomLightbox(1 / 1.3));
  lbZoomResetBtn.addEventListener('click', resetLbTransform);
  lbToggleTagsBtn.addEventListener('click', () => {
    lbState.showTags = !lbState.showTags;
    renderLbTagOverlay();
  });
  lbTagModeBtn.addEventListener('click', () => {
    lbState.tagMode = !lbState.tagMode;
    if (!lbState.tagMode) {
      lbState.editingIdx = null;
      lbState.draftBox = null;
    } else {
      lbState.showTags = true;
    }
    renderLbTagOverlay();
    renderLbSide();
  });
  window.addEventListener('resize', () => {
    if (lbModal.classList.contains('open')) fitLbCanvas();
  });
  lbStage.addEventListener('wheel', e => {
    e.preventDefault();
    zoomLightbox(e.deltaY < 0 ? 1.18 : 1 / 1.18);
  }, { passive: false });
  function clientToPct(clientX, clientY) {
    const r = lbCanvas.getBoundingClientRect();
    if (!r.width || !r.height) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100)),
      y: Math.max(0, Math.min(100, ((clientY - r.top) / r.height) * 100))
    };
  }
  lbTagLayer.addEventListener('pointerdown', e => {
    if (!lbState.tagMode || e.target.closest('.lb-tag-box')) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToPct(e.clientX, e.clientY);
    lbState.drawing = true;
    lbState.drawStart = pt;
    if (lbState.drawRectEl && lbState.drawRectEl.parentNode) lbState.drawRectEl.parentNode.removeChild(lbState.drawRectEl);
    const el = document.createElement('div');
    el.className = 'lb-draw-rect';
    el.style.left = `${pt.x}%`;
    el.style.top = `${pt.y}%`;
    el.style.width = '0%';
    el.style.height = '0%';
    lbTagLayer.appendChild(el);
    lbState.drawRectEl = el;
  });
  lbStage.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || e.target.closest('.lb-tag-box') || lbState.tagMode) return;
    lbState.dragging = true; lbState.sx = e.clientX; lbState.sy = e.clientY;
    lbState.stx = lbState.tx; lbState.sty = lbState.ty;
    lbStage.classList.add('dragging');
  });
  window.addEventListener('pointermove', e => {
    if (lbState.drawing && lbState.drawStart && lbState.drawRectEl) {
      const pt = clientToPct(e.clientX, e.clientY);
      const x = Math.min(lbState.drawStart.x, pt.x);
      const y = Math.min(lbState.drawStart.y, pt.y);
      const w = Math.abs(pt.x - lbState.drawStart.x);
      const h = Math.abs(pt.y - lbState.drawStart.y);
      lbState.drawRectEl.style.left = `${x}%`;
      lbState.drawRectEl.style.top = `${y}%`;
      lbState.drawRectEl.style.width = `${w}%`;
      lbState.drawRectEl.style.height = `${h}%`;
      return;
    }
    if (!lbState.dragging) return;
    lbState.tx = lbState.stx + (e.clientX - lbState.sx);
    lbState.ty = lbState.sty + (e.clientY - lbState.sy);
    applyLbTransform();
  });
  window.addEventListener('pointerup', e => {
    if (lbState.drawing && lbState.drawStart) {
      const pt = clientToPct(e.clientX, e.clientY);
      let x = Math.min(lbState.drawStart.x, pt.x);
      let y = Math.min(lbState.drawStart.y, pt.y);
      let w = Math.abs(pt.x - lbState.drawStart.x);
      let h = Math.abs(pt.y - lbState.drawStart.y);
      if (w < 2 && h < 2) {
        w = 10; h = 14;
        x = Math.max(0, Math.min(100 - w, pt.x - w / 2));
        y = Math.max(0, Math.min(100 - h, pt.y - h / 2));
      } else {
        w = Math.min(100 - x, Math.max(2, w));
        h = Math.min(100 - y, Math.max(2, h));
      }
      if (lbState.drawRectEl && lbState.drawRectEl.parentNode) lbState.drawRectEl.parentNode.removeChild(lbState.drawRectEl);
      lbState.drawRectEl = null;
      lbState.drawing = false;
      lbState.drawStart = null;
      openTagEditor(-1, { x, y, w, h });
    }
    lbState.dragging = false;
    lbStage.classList.remove('dragging');
  });

  function bindMediaLightbox(container, mediaItems, ownerPid, opts = {}) {
    const imgItems = (mediaItems || []).filter(m => !((m.form || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(m.file)))
      .map(m => ({ ...m, pids: m.pids || (ownerPid ? [ownerPid] : []) }));
    container.querySelectorAll('.js-open-lb').forEach(el => {
      el.addEventListener('click', e => {
        e.preventDefault();
        const idx = parseInt(el.dataset.lbIdx, 10) || 0;
        openLightbox(imgItems, idx, opts);
      });
    });
  }

  function renderMediaBlock(media) {
    const hasDocOrPhoto = media.some(m => (m.form || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(m.file) || /^kallor\/foton\//i.test(m.file));
    const hdrLabel = hasDocOrPhoto ? 'Sparade källor, dokument & foton' : 'Sparade källurklipp';
    let out = `<div class="section-hdr">${hdrLabel} (${media.length})</div><div class="media-grid">`;
    let imgIdx = 0;
    media.forEach(m => {
      const isPdf = (m.form || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(m.file);
      const isSoldatakt = /^kallor\/soldatakter\//i.test(m.file);
      const isPhoto = /^kallor\/foton\//i.test(m.file);
      let rows = '';
      if (m.origText) rows += `<tr><th>Originaltext</th><td class="media-orig">${esc(m.origText)}</td></tr>`;
      if (m.modernText) rows += `<tr><th>${(isPdf || isPhoto) && !m.origText ? 'Beskrivning' : 'Modern tolkning'}</th><td>${esc(m.modernText)}</td></tr>`;
      if (m.svText) rows += `<tr><th>Svensk översättning</th><td>${esc(m.svText)}</td></tr>`;
      if (isPdf) {
        const tagLbl = isSoldatakt ? 'SOLDATAKT · PDF' : 'DOKUMENT · PDF';
        out += `<div class="media-card">
          <div class="media-doc-head" style="${rows ? '' : 'border-bottom:none;'}">
            <div class="media-doc-left">
              <span class="media-doc-badge">${tagLbl}</span>
              <div style="min-width:0;">
                <div class="media-doc-title">${esc(m.title || m.file)}</div>
                <div class="media-doc-path">${esc(m.file)}</div>
              </div>
            </div>
            <span style="display:flex;gap:8px;white-space:nowrap;flex-shrink:0;">
              <a href="${esc(m.file)}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;font-size:0.75rem;font-weight:600;">Öppna PDF ↗</a>
              ${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;font-size:0.75rem;">Källa ↗</a>` : ''}
            </span>
          </div>
          ${rows ? `<table class="media-tbl"><tbody>${rows}</tbody></table>` : ''}
        </div>`;
      } else {
        const curIdx = imgIdx++;
        const openLbl = isPhoto ? 'Förstora 🔍' : 'Förstora 🔍';
        out += `<div class="media-card">
          <a class="media-link js-open-lb" href="${esc(m.file)}" data-lb-idx="${curIdx}" title="Klicka för helskärm &amp; zoom">
            <img class="media-img" src="${esc(m.file)}" alt="${esc(m.title || m.file)}" loading="lazy" />
          </a>
          <div class="media-cap" style="${rows ? '' : 'border-bottom:none;'}">
            <span>${isPhoto ? '<span class="media-doc-badge" style="margin-right:6px;">FOTO</span>' : ''}<strong>${esc(m.title || m.file)}</strong></span>
            <span style="display:flex;gap:8px;white-space:nowrap;">
              <a href="${esc(m.file)}" class="js-open-lb" data-lb-idx="${curIdx}" style="color:var(--accent);text-decoration:none;">${openLbl}</a>
              ${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;font-weight:600;">Riksarkivet ↗</a>` : ''}
            </span>
          </div>
          ${rows ? `<table class="media-tbl"><tbody>${rows}</tbody></table>` : ''}
        </div>`;
      }
    });
    out += `</div>`;
    return out;
  }

  function renderOccuKv(os, spanFull) {
    if (!os) return '';
    const lbl = (os.moreCount > 0 && os.primary.reason === 'duration') ? 'Yrke / Titel · längst' : 'Yrke / Titel';
    const periodHtml = (os.moreCount > 0 && os.primary.period)
      ? ` <span class="kv-resi-period">(${esc(os.primary.period)})</span>`
      : '';
    let moreHtml = '';
    if (os.moreCount > 0) {
      const n = os.moreCount;
      const closedTxt = os.isSummaryOnly
        ? `+${n} ${n === 1 ? 'detaljerat yrke' : 'yrken & tjänster'}`
        : `+${n} ${n === 1 ? 'annat yrke' : 'andra yrken'}`;
      const rows = os.items.map(it => {
        const dTxt = it.dateLabel ? esc(it.dateLabel) : 'Odaterad';
        const star = it.isPrimary ? ' <span class="kv-resi-star" title="Huvudyrke">★</span>' : '';
        const placLabel = occuPlaceLabel(it);
        const placHtml = placLabel ? `<span class="kv-occu-plac"> · ${esc(placLabel)}</span>` : '';
        const titleAttr = it.note ? ` title="${esc(it.note)}"` : '';
        return `<li class="kv-resi-item${it.isPrimary ? ' is-primary' : ''}"${titleAttr}><span class="kv-resi-date">${dTxt}</span><span class="kv-resi-place">${esc(it.val)}${placHtml}${star}</span></li>`;
      }).join('');
      moreHtml = `<details class="kv-resi-details"><summary class="kv-resi-toggle"><span class="kv-resi-txt-closed">${closedTxt}</span><span class="kv-resi-txt-open">Dölj yrken</span><span class="kv-resi-chev" aria-hidden="true">▾</span></summary><ul class="kv-resi-list">${rows}</ul></details>`;
    }
    return `<div${spanFull ? ' class="kv-full"' : ''}><div class="kv-label">${lbl}</div><div class="kv-val kv-resi-primary">${esc(os.primary.val)}${periodHtml}</div>${moreHtml}</div>`;
  }

  function renderResiKv(rs, spanFull) {
    if (!rs) return '';
    const lbl = rs.otherUniqueCount > 0 && rs.primary.totalYears >= 1 ? 'Hemort · längst bebodd' : 'Hemort';
    const periodHtml = rs.otherUniqueCount > 0 && rs.primary.period
      ? ` <span class="kv-resi-period">(${esc(rs.primary.period)})</span>`
      : '';
    let moreHtml = '';
    if (rs.otherUniqueCount > 0) {
      const n = rs.otherUniqueCount;
      const closedTxt = `+${n} ${n === 1 ? 'annan ort' : 'andra orter'}`;
      const rows = rs.items.map(it => {
        const dTxt = it.dateLabel ? esc(it.dateLabel) : 'Odaterad';
        const star = it.isPrimary ? ' <span class="kv-resi-star" title="Längst bebodd ort">★</span>' : '';
        return `<li class="kv-resi-item${it.isPrimary ? ' is-primary' : ''}"><span class="kv-resi-date">${dTxt}</span><span class="kv-resi-place">${esc(it.shortPlac)}${star}</span></li>`;
      }).join('');
      moreHtml = `<details class="kv-resi-details"><summary class="kv-resi-toggle"><span class="kv-resi-txt-closed">${closedTxt}</span><span class="kv-resi-txt-open">Dölj orter</span><span class="kv-resi-chev" aria-hidden="true">▾</span></summary><ul class="kv-resi-list">${rows}</ul></details>`;
    }
    return `<div${spanFull ? ' class="kv-full"' : ''}><div class="kv-label">${lbl}</div><div class="kv-val kv-resi-primary">${esc(rs.primary.plac)}${periodHtml}</div>${moreHtml}</div>`;
  }

  function renderDrawerTab() {
    const p = indis[state.selectedId];
    if (!p) return;
    document.querySelectorAll('.dtab').forEach(b => b.classList.toggle('active', b.dataset.tab === state.drawerTab));
    const body = document.getElementById('d-body');

    if (state.drawerTab === 'story') {
      let html = '';
      if (p.origin === 'ext_lead') {
        html += `<div class="lead-banner"><strong>? Overifierad ledtråd (annan forskare):</strong> Denna person och släktkoppling kommer från en extern släktforskningsdatabas och är <em>inte</em> verifierad i Riksarkivets primärkällor ännu. Du kan när som helst dölja alla ledtrådar via <strong>⚙ Filter</strong> uppe till höger.</div>`;
      }
      const occuSum = summarizeOccupations(p, svDate);
      const resiSum = summarizeResidences(p, svDate);
      const kvLayout = computeKvSpanLayout(occuSum, resiSum, Boolean(p.milAkt));
      html += `<div class="kv-grid">
        <div><div class="kv-label">Född</div><div class="kv-val">${esc(svDate(p.birtDate) || 'Okänt')}${p.birtPlac ? '<br><span style="font-weight:400;color:var(--ink-soft)">' + esc(p.birtPlac) + '</span>' : ''}</div></div>
        <div><div class="kv-label">Död</div><div class="kv-val">${esc(svDate(p.deatDate) || (p.birtYear && p.birtYear > 1930 ? '—' : 'Okänt'))}${p.deatPlac ? '<br><span style="font-weight:400;color:var(--ink-soft)">' + esc(p.deatPlac) + '</span>' : ''}</div></div>
        ${renderOccuKv(occuSum, kvLayout.occuFull)}
        ${p.milAkt ? `<div${kvLayout.milFull ? ' class="kv-full"' : ''}><div class="kv-label">Soldatakt (Centrala Soldatreg.)</div><div class="kv-val"><code>${esc(p.milAkt)}</code></div></div>` : ''}
        ${renderResiKv(resiSum, kvLayout.resiFull)}
        ${p.deatCaus ? `<div style="grid-column:1/-1"><div class="kv-label">Dödsorsak</div><div class="kv-val">${esc(p.deatCaus)}</div></div>` : ''}
      </div>`;
      const pTodos = getPersonTodos(p.id);
      if (pTodos.length) {
        html += `<details class="todo-box" open><summary><span>📋 Öppna TODOs (${pTodos.length})</span></summary><ul class="todo-box-list">${pTodos.map(it => `<li class="todo-box-item"><div class="todo-box-title">${esc(it.title || 'Öppen uppgift')}${it.urgent && it.urgentBadge ? ` <span class="ns-urgent-badge">${esc(it.urgentBadge)}</span>` : ''}</div>${it.detail ? `<div class="todo-box-detail">${esc(it.detail)}</div>` : ''}${it.section ? `<div class="todo-box-sec">${esc(it.section)}</div>` : ''}</li>`).join('')}</ul></details>`;
      }
      if (p.reports && p.reports.length) {
        html += renderReportsBlock(p.reports);
      }
      if (p.nick) {
        html += `<div style="font-size:0.75rem;color:var(--ink-soft);margin-bottom:8px;">Tilltalsnamn: <strong>${esc(p.nick)}</strong></div>`;
      }
      if (p.alt && p.alt.length) {
        html += `<div style="font-size:0.75rem;color:var(--ink-soft);margin-bottom:12px;">Alternativa namn: <strong>${esc(p.alt.join(', '))}</strong></div>`;
      }
      html += renderHistoricalStrip(p);
      const visibleNotes = searchableNotesOf(p);
      if (visibleNotes.length) {
        const linkify = s => esc(s)
          .replace(/(https?:\/\/[^\s\)]+)/g, '<a href="$1" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;">$1 ↗</a>')
          .replace(/((?:kallor|rapporter)\/[A-Za-z0-9_.\-\/]+\.(?:md|pdf))/g, (m) => {
            if (/\.md$/i.test(m) && reportTexts[m]) {
              const h1 = (reportTexts[m].match(/^#\s+(.+)$/m) || [])[1] || m;
              return `<a href="${m}" class="js-open-report" data-file="${m}" data-title="${esc(h1.trim())}" style="color:var(--accent);text-decoration:underline;cursor:pointer;" title="Öppna formaterat dokument i inbyggd läsare">📄 ${m}</a>`;
            }
            return `<a href="${m}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;">${m} ↗</a>`;
          });
        const storyNotes = [];
        const archiveNotes = [];
        visibleNotes.forEach(nt => {
          if (isArchiveNote(nt)) archiveNotes.push(nt);
          else storyNotes.push(nt);
        });
        if (storyNotes.length) {
          html += `<div class="section-hdr">Levnadsberättelse &amp; familjeminnen</div>`;
          storyNotes.forEach(nt => {
            const qm = nt.match(/^\[(DÖDSRUNA|DÖDSANNONS|TIDNINGSNOTIS|GRAVSTEN|KÄLLCITAT)([^\]]*)\]\s*([\s\S]*)$/i);
            if (qm) {
              const qTitle = (qm[1] + qm[2]).trim();
              const qBody = qm[3].trim();
              html += `<div class="quote-box"><div class="quote-hdr">${esc(qTitle)}</div><div class="quote-body">${linkify(qBody)}</div></div>`;
            } else if (nt.length >= 220) {
              html += `<div class="story-editorial"><div class="story-prose">${linkify(nt)}</div></div>`;
            } else {
              html += `<div class="story-block"><div class="story-prose">${linkify(nt)}</div></div>`;
            }
          });
        }
        if (archiveNotes.length) {
          const openAttr = storyNotes.length === 0 ? ' open' : '';
          html += `<details class="archive-notes-box"${openAttr}><summary>📋 Arkivnoteringar &amp; källforskning (${archiveNotes.length})</summary><div class="archive-notes-inner">`;
          archiveNotes.forEach(nt => {
            html += `<div class="story-block"><div class="story-prose">${linkify(formatArchiveNoteText(nt))}</div></div>`;
          });
          html += `</div></details>`;
        }
      } else {
        html += `<div style="color:var(--ink-muted);font-style:italic;padding:12px 0;">Inga längre anteckningar sparade för denna person.</div>`;
      }
      const docMedia = (p.media || []).filter(m => !isPhotoMedia(m));
      if (docMedia.length) {
        html += renderMediaBlock(docMedia);
      }
      body.innerHTML = html;
      bindReportCards(body);
      bindMediaLightbox(body, docMedia, p.id);
    }

    else if (state.drawerTab === 'photos') {
      const photos = getPersonPhotos(p.id);
      if (!photos.length) {
        body.innerHTML = `<div style="color:var(--ink-muted);font-size:0.8125rem;">Inga foton knutna till denna person ännu.</div>`;
      } else {
        let html = `<div class="photo-grid">`;
        photos.forEach((ph, idx) => {
          const tags = getPhotoTags(ph.file);
          const selfTag = tags.find(t => t.pid === p.id);
          const isAv = selfTag && selfTag.avatar;
          const badgeTxt = tags.length > 0 ? `🏷 ${tags.length} ${tags.length === 1 ? 'taggad' : 'taggade'}` : '📷 Foto';
          const pills = tags.map(t => {
            const tp = t.pid && indis[t.pid] ? indis[t.pid] : null;
            const cls = 'photo-pill' + (t.pid === p.id ? ' is-self' : '') + (t.uncertain ? ' is-uncertain' : '') + (!tp ? ' is-unknown' : '');
            const lbl = (tp ? tp.name : (t.label || 'Okänd person')) + (t.uncertain ? ' ?' : '');
            return tp
              ? `<button type="button" class="${cls}" data-pid="${esc(tp.id)}" title="${esc(t.note || 'Öppna profil')}">${esc(lbl)}</button>`
              : `<span class="${cls}" title="${esc(t.note || '')}">${esc(lbl)}</span>`;
          }).join('');
          html += `<div class="photo-card">
            <div class="photo-thumb-wrap js-photo-open" data-ph-idx="${idx}" title="Klicka för att visa fotot i helskärm">
              <img src="${esc(ph.file)}" alt="${esc(ph.title || ph.file)}" loading="lazy" />
              <span class="photo-corner-badge">${badgeTxt}</span>
              ${isAv ? '<span class="photo-corner-badge avatar-star">★ Profilbild</span>' : ''}
            </div>
            <div class="photo-card-body">
              <div class="photo-card-head">
                <div class="photo-card-title">${esc(ph.title || ph.file)}</div>
              </div>
              ${ph.modernText ? `<div class="photo-card-desc">${esc(ph.modernText)}</div>` : ''}
              ${pills ? `<div class="photo-tag-pills">${pills}</div>` : ''}
              <div class="photo-card-acts">
                <button type="button" class="btn-sm js-photo-open" data-ph-idx="${idx}">🔍 Visa</button>
                <button type="button" class="btn-sm js-photo-tag" data-ph-idx="${idx}">🏷 Tagga</button>
              </div>
            </div>
          </div>`;
        });
        html += `</div>`;
        body.innerHTML = html;
        body.querySelectorAll('.js-photo-open').forEach(el => el.addEventListener('click', () => {
          openLightbox(photos, parseInt(el.dataset.phIdx, 10) || 0, { focusPid: p.id });
        }));
        body.querySelectorAll('.js-photo-tag').forEach(el => el.addEventListener('click', () => {
          openLightbox(photos, parseInt(el.dataset.phIdx, 10) || 0, { focusPid: p.id, startTagMode: true });
        }));
        body.querySelectorAll('.photo-pill[data-pid]').forEach(el => el.addEventListener('click', () => {
          openPerson(el.dataset.pid);
        }));
      }
    }

    else if (state.drawerTab === 'family') {
      const { f, m } = getParents(p.id);
      let html = `<div class="section-hdr">Föräldrar</div>`;
      if (!f && !m) {
        html += `<div style="font-size:0.8125rem;color:var(--ink-muted);margin-bottom:12px;">Inga föräldrar registrerade (forskningskandidat bakåt i tiden).</div>`;
      } else {
        if (f && indis[f]) html += relCard(indis[f], 'Far');
        if (m && indis[m]) html += relCard(indis[m], 'Mor');
      }

      // Siblings (full siblings + half-siblings via either parent's other families)
      if (p.famc && fams[p.famc]) {
        const famcObj = fams[p.famc];
        const fullSibs = famcObj.chil.filter(cid => cid !== p.id && indis[cid]);
        const seenSibs = new Set([p.id, ...fullSibs]);
        const halfSibs = [];
        const addHalf = (parId, sideLbl) => {
          const par = parId && indis[parId];
          if (!par || !par.fams) return;
          for (const ofid of par.fams) {
            if (ofid === p.famc || !fams[ofid]) continue;
            for (const cid of fams[ofid].chil) {
              if (!seenSibs.has(cid) && indis[cid]) {
                seenSibs.add(cid);
                halfSibs.push({ cid, lbl: sideLbl });
              }
            }
          }
        };
        addHalf(famcObj.husb, 'Halvsyskon (fars sida)');
        addHalf(famcObj.wife, 'Halvsyskon (mors sida)');
        const totalSibs = fullSibs.length + halfSibs.length;
        if (totalSibs) {
          html += `<div class="section-hdr">Syskon (${totalSibs})</div>`;
          fullSibs.forEach(cid => html += relCard(indis[cid], 'Syskon'));
          halfSibs.forEach(({ cid, lbl }) => html += relCard(indis[cid], lbl));
        }
      }

      // Spouses & Children
      if (p.fams && p.fams.length) {
        p.fams.forEach((fid, idx) => {
          const fm = fams[fid]; if (!fm) return;
          const spId = fm.husb === p.id ? fm.wife : fm.husb;
          const marrInfo = [svDate(fm.marrDate), fm.marrPlac].filter(Boolean).join(', ');
          html += `<div class="section-hdr">${p.fams.length > 1 ? `Äktenskap / Familj ${idx + 1}` : 'Make / Maka &amp; Barn'}${marrInfo ? ' · Vigd ' + esc(marrInfo) : ''}</div>`;
          if (spId && indis[spId]) html += relCard(indis[spId], fm.husb === p.id ? 'Maka' : 'Make');
          fm.chil.filter(cid => indis[cid]).forEach(cid => html += relCard(indis[cid], 'Barn'));
        });
      }

      // FAN / ASSO links (outgoing & reverse)
      const fanLinks = [];
      (p.assos || []).forEach(a => {
        if (a && a.id && indis[a.id]) fanLinks.push({ pid: a.id, role: a.rela || 'Kopplad person' });
      });
      Object.values(indis).forEach(other => {
        if (!other || other.id === p.id || !other.assos) return;
        other.assos.forEach(a => {
          if (a && a.id === p.id) {
            const relaClean = (a.rela || '').trim();
            const revRole = /^(?:fadder|dopfadder|gudfar|gudmor)$/i.test(relaClean)
              ? 'Fadderbarn'
              : `${p.name} är ${relaClean || 'kopplad'} åt ${other.name}`;
            if (!fanLinks.some(x => x.pid === other.id && x.role === revRole)) {
              fanLinks.push({ pid: other.id, role: revRole });
            }
          }
        });
      });
      if (fanLinks.length) {
        html += `<div class="section-hdr">Kopplade personer (FAN)</div>`;
        fanLinks.forEach(({ pid, role }) => { html += relCard(indis[pid], role); });
      }
      body.innerHTML = html;
      body.querySelectorAll('.rel-card').forEach(c => c.addEventListener('click', () => openPerson(c.dataset.pid)));
    }

    else if (state.drawerTab === 'sources') {
      let html = '';
      if (p.reports && p.reports.length) {
        html += renderReportsBlock(p.reports);
      }
      const srcDocMedia = (p.media || []).filter(m => !isPhotoMedia(m));
      if (srcDocMedia.length) {
        html += renderMediaBlock(srcDocMedia);
      }
      html += `<div class="section-hdr">Källhänvisningar</div>`;
      if (p.sourceTexts && p.sourceTexts.length) {
        p.sourceTexts.forEach(st => {
          const linked = esc(st)
            .replace(/(https?:\/\/[^\s\)]+)/g, '<a href="$1" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;">$1 ↗</a>')
            .replace(/((?:kallor|rapporter)\/[A-Za-z0-9_.\-\/]+\.(?:md|pdf))/g, (m) => {
              if (/\.md$/i.test(m) && reportTexts[m]) {
                const h1 = (reportTexts[m].match(/^#\s+(.+)$/m) || [])[1] || m;
                return `<a href="${m}" class="js-open-report" data-file="${m}" data-title="${esc(h1.trim())}" style="color:var(--accent);text-decoration:underline;cursor:pointer;" title="Öppna formaterat dokument i inbyggd läsare">📄 ${m}</a>`;
              }
              return `<a href="${m}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;">${m} ↗</a>`;
            });
          html += `<div class="src-box">${linked}</div>`;
        });
      } else {
        html += `<div style="color:var(--ink-muted);font-size:0.8125rem;margin-bottom:14px;">Ingen separat källpost registrerad (källor kan ibland finnas inne i berättelsetexten).</div>`;
      }
      const parishHint = (p.birtPlac || p.deatPlac || '').split(',').pop().trim();
      const raUrl = parishHint
        ? `https://sok.riksarkivet.se/kyrkoarkiv?Arkivsok=${encodeURIComponent(parishHint)}`
        : `https://sok.riksarkivet.se/kyrkoarkiv`;
      html += `<div class="section-hdr">Forska vidare i originalkällor</div>
        <a class="btn-sm" href="${raUrl}" target="_blank" rel="noopener">🏛️ Öppna ${esc(parishHint || 'Kyrkoarkiv')} i Riksarkivet ↗</a>`;
      body.innerHTML = html;
      bindReportCards(body);
      bindMediaLightbox(body, srcDocMedia, p.id);
    }

    else if (state.drawerTab === 'events') {
      const journey = buildPersonJourney(p, state.showMinorEvents, state.showContextEvents);
      let html = '';
      if (journey.mappedCount > 0 || journey.minorCount > 0 || journey.contextCount > 0) {
        const infoTxt = journey.mappedCount > 0
          ? `${journey.mappedCount} av ${journey.steps.length} visade händelser har kartposition (${journey.pins.length} ${journey.pins.length === 1 ? 'plats' : 'platser'}).`
          : `${journey.steps.length} visade händelser.`;
        const minorBtn = journey.minorCount > 0
          ? `<button type="button" class="minor-toggle${state.showMinorEvents ? ' active' : ''}" id="ev-toggle-minor" title="Växla visning av husförhör, mantalslängder, mönsterrullor och mindre detaljnotiser">${state.showMinorEvents ? `✓ Husförhör &amp; detaljer (${journey.minorCount})` : `📜 Husförhör &amp; detaljer (+${journey.minorCount})`}</button>`
          : '';
        const contextBtn = journey.contextCount > 0
          ? `<button type="button" class="minor-toggle context-toggle${state.showContextEvents ? ' active' : ''}" id="ev-toggle-context" title="Växla visning av förbands- och kontexthändelser (sannolika utifrån historiska källor, ej direkt individbelagda)">${state.showContextEvents ? `✓ Förband &amp; kontext (${journey.contextCount})` : `🧭 Förband &amp; kontext (+${journey.contextCount})`}</button>`
          : '';
        const mapBtn = journey.mappedCount > 0
          ? `<button type="button" class="btn-sm primary" id="ev-open-map">🗺 Visa livsresa</button>`
          : '';
        html += `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <div style="font-size:0.75rem;color:var(--ink-soft);flex:1 1 180px;">${infoTxt}</div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${minorBtn}${contextBtn}${mapBtn}</div>
        </div>`;
      }
      if (journey.steps.length) {
        html += journey.steps.map(st => {
          const yr = svDate(st.date) || (st.kind === 'RESI' ? 'Hemort' : (st.kind === 'MARR' ? 'Vigsel' : '—'));
          const desc = [st.plac, st.detail].filter(Boolean).join(' · ');
          const mCls = (st.coord ? ' mappable' : '') + (st.minor ? ' minor' : '') + (st.context ? ' context' : '');
          const pinTag = st.stepNo ? `<span class="event-pin-tag">📍 #${st.stepNo}</span>` : '';
          const minorTag = st.minor ? `<span class="minor-badge">${st.kind === 'CENS' ? 'Husförhör / arkiv' : 'Detalj'}</span>` : '';
          const contextTag = st.context ? `<span class="context-badge">Förband / sannolikt</span>` : '';
          const srcHtml = (st.sources && st.sources.length)
            ? `<div class="event-sources">${st.sources.map(s => `<div class="event-src-item">📚 ${esc(s)}</div>`).join('')}</div>`
            : '';
          return `<div class="event-row${mCls}"${st.stepNo ? ` data-step="${st.stepNo}" title="Klicka för att visa stopp #${st.stepNo} på kartan"` : ''}>
            <div class="event-yr">${esc(yr)}</div>
            <div style="min-width:0;flex:1;">
              <div style="font-weight:600">${esc(st.label)}${minorTag}${contextTag}${pinTag}</div>
              ${desc ? `<div style="font-size:0.7813rem;color:var(--ink-soft)">${esc(desc)}</div>` : ''}
              ${srcHtml}
            </div>
          </div>`;
        }).join('');
        if (p.occu && !journey.steps.some(s => s.kind === 'OCCU')) {
          html += `<div class="event-row"><div class="event-yr">Yrke</div><div><div style="font-weight:600">${esc(p.occu)}</div></div></div>`;
        }
      } else if (p.occu) {
        html += `<div class="event-row"><div class="event-yr">Yrke</div><div><div style="font-weight:600">${esc(p.occu)}</div></div></div>`;
      } else {
        html = '<div style="color:var(--ink-muted)">Inga daterade händelser registrerade.</div>';
      }
      body.innerHTML = html;
      const evMapBtn = document.getElementById('ev-open-map');
      if (evMapBtn) evMapBtn.addEventListener('click', () => openPersonJourney(p.id));
      const evMinBtn = document.getElementById('ev-toggle-minor');
      if (evMinBtn) evMinBtn.addEventListener('click', () => toggleMinorEvents());
      const evCtxBtn = document.getElementById('ev-toggle-context');
      if (evCtxBtn) evCtxBtn.addEventListener('click', () => toggleContextEvents());
      body.querySelectorAll('.event-sources').forEach(el => el.addEventListener('click', e => e.stopPropagation()));
      body.querySelectorAll('.event-row.mappable').forEach(row => row.addEventListener('click', () => {
        openPersonJourney(p.id, Number(row.dataset.step));
      }));
    }
  }

  function relCard(p, role) {
    const aiPill = p.origin === 'ai_new'
      ? ' <span class="badge badge-ai-new" style="font-size:0.625rem;padding:1px 6px;">✦ NY (AI)</span>'
      : (p.origin === 'ext_lead'
        ? ' <span class="badge badge-ext-lead" style="font-size:0.625rem;padding:1px 6px;">? LEDTRÅD</span>'
        : '');
    const tagPills = (p.tags || []).map(t => ' ' + tagBadgeHtml(t, true)).join('');
    return `<div class="rel-card" data-pid="${p.id}">
      <div><div class="rel-name">${esc(p.name)}${aiPill}${tagPills}</div><div class="rel-sub">${esc(role)}${lifespan(p) ? ' · ' + esc(lifespan(p)) : ''}${p.birtPlac ? ' · ' + esc(p.birtPlac.split(',')[0]) : ''}</div></div>
      <span style="color:var(--ink-muted)">›</span>
    </div>`;
  }

  function closeDrawer() {
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('drawer-open');
    syncUrlHash();
  }
  document.getElementById('d-close').addEventListener('click', closeDrawer);
  const drawerBackdrop = document.getElementById('drawer-backdrop');
  if (drawerBackdrop) drawerBackdrop.addEventListener('click', closeDrawer);
  document.getElementById('d-search').addEventListener('click', () => openSearch(''));
  const copyLinkBtn = document.getElementById('d-copy-link');
  if (copyLinkBtn) {
    copyLinkBtn.addEventListener('click', () => {
      if (!state.selectedId) return;
      const slug = cleanPersonSlug(state.selectedId);
      const url = window.location.href.split('#')[0] + '#' + slug;
      const done = () => {
        copyLinkBtn.textContent = '✓';
        copyLinkBtn.title = `Kopierad: #${slug}`;
        setTimeout(() => {
          copyLinkBtn.textContent = '🔗';
          copyLinkBtn.title = 'Kopiera direktlänk till denna person';
        }, 1200);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(() => {
          const ta = document.createElement('textarea');
          ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); } catch {}
          document.body.removeChild(ta);
          done();
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch {}
        document.body.removeChild(ta);
        done();
      }
    });
  }
  document.querySelectorAll('.dtab').forEach(b => b.addEventListener('click', () => {
    state.drawerTab = b.dataset.tab; renderDrawerTab();
  }));

  // Top-center Google-style Live Search
  const searchWrap = document.getElementById('search-wrap');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const searchClear = document.getElementById('search-clear');
  let searchActiveIdx = -1;

  function syncSearchState() {
    searchWrap.classList.toggle('has-text', searchInput.value.trim().length > 0);
  }
  function openSearch(presetMode) {
    searchWrap.classList.add('open');
    if (typeof presetMode === 'string') {
      searchInput.value = presetMode === 'ai' ? '@ai' : (presetMode === 'lead' ? '@lead' : (presetMode.startsWith('@') || presetMode.startsWith('#') ? presetMode : presetMode));
    }
    syncSearchState();
    renderSearch(searchInput.value);
    setTimeout(() => { searchInput.focus(); if (!presetMode && searchInput.value) searchInput.select(); }, 20);
  }
  function closeSearch(blurInput = true) {
    searchWrap.classList.remove('open');
    searchActiveIdx = -1;
    syncSearchState();
    if (blurInput && document.activeElement === searchInput) searchInput.blur();
  }
  function updateSearchHighlight() {
    const items = [...searchResults.querySelectorAll('.sr-item')];
    items.forEach((el, idx) => el.classList.toggle('kbd-active', idx === searchActiveIdx));
    if (searchActiveIdx >= 0 && items[searchActiveIdx]) {
      items[searchActiveIdx].scrollIntoView({ block: 'nearest' });
    }
  }

  function matchTagFilter(term) {
    if (!term) return null;
    const norm = s => s.toLowerCase().replace(/^[@#]/, '').replace(/[åä]/g,'a').replace(/ö/g,'o').trim();
    const t = norm(term);
    if (t === 'militar' || t === 'soldater') return 'Soldat';
    if (t === 'krigsfange') return 'Krig';
    if (t === 'utvandrare' || t === 'emigranter') return 'Emigrant';
    if (t === 'hantverk') return 'Bruk & hantverk';
    if (t === 'brad dod' || t === 'braddod' || t === 'olycka' || t === 'onaturlig') return 'Bråd död';
    if (t === 'brott' || t === 'straff' || t === 'brottsling' || t === 'brottslingar' || t === 'brottmal' || t === 'domd') return 'Brott & straff';
    for (const tag of allTagNames) {
      if (term.startsWith('@') || term.startsWith('#')) {
        if (norm(tag) === t || tagMeta(tag).key === t) return tag;
      }
    }
    return null;
  }

  function renderSearch(q) {
    const term = q.trim().toLowerCase();
    const aiOnly = term === '@ai' || term === 'ai' || term === 'ny';
    const leadOnly = term === '@lead' || term === '@ledtrad' || term === 'ledtråd' || term === 'ledtrådar';
    const reportOnly = term === '@rapport' || term === '#rapport' || term === 'rapport' || term === 'rapporter';
    const todoOnly = term === '@todo' || term === '#todo' || term === 'todo' || term === 'todos';
    const tagFilter = (!aiOnly && !leadOnly && !reportOnly && !todoOnly) ? matchTagFilter(term) : null;
    document.querySelectorAll('#search-chips .search-chip').forEach(ch => {
      const pr = ch.dataset.preset;
      const isAct = (pr === '' && !aiOnly && !leadOnly && !reportOnly && !todoOnly && !tagFilter)
        || (pr === '@ai' && aiOnly) || (pr === '@lead' && leadOnly) || (pr === '@rapport' && reportOnly) || (pr === '@todo' && todoOnly)
        || (tagFilter && (pr === '#' + tagFilter || pr === '@' + tagFilter));
      ch.classList.toggle('active', isAct);
    });
    const matches = [];
    for (const p of Object.values(indis)) {
      if (leadOnly) {
        if (p.origin === 'ext_lead') matches.push({ p, score: 20 });
        continue;
      }
      if (!isVisible(p)) continue;
      if (reportOnly) {
        if (p.reports && p.reports.length) matches.push({ p, score: 25 + p.reports.length });
        continue;
      }
      if (todoOnly) {
        const cnt = getPersonTodos(p.id).length;
        if (cnt > 0) matches.push({ p, score: 25 + cnt });
        continue;
      }
      if (tagFilter) {
        if ((p.tags || []).includes(tagFilter)) matches.push({ p, score: 25 });
        continue;
      }
      if (aiOnly) {
        if (p.origin === 'ai_new' || p.origin === 'ai_updated') {
          matches.push({ p, score: p.origin === 'ai_new' ? 20 : 10 });
        }
        continue;
      }
      const cleanId = p.id.replace(/@/g, '').toLowerCase();
      const visibleNotes = searchableNotesOf(p);
      const hay = [p.id, cleanId, p.name, p.nick || '', (p.alt || []).join(' '), p.birtPlac, p.deatPlac, p.resi, p.occu, (p.tags || []).join(' '), p.milAkt || '', (p.reports || []).map(r => r.title + ' ' + r.file).join(' '), visibleNotes.join(' ')].join(' ').toLowerCase();
      if (!term || hay.includes(term)) {
        let score = 0;
        if (term && (p.id.toLowerCase() === term || cleanId === term)) score += 60;
        if (term && p.name.toLowerCase().includes(term)) score += 10;
        if (term && (p.tags || []).some(t => t.toLowerCase().includes(term))) score += 12;
        if (term && (p.milAkt || '').toLowerCase().includes(term)) score += 15;
        if (p.origin === 'ai_new') score += 3;
        if (visibleNotes.join('').length > 200) score += 2;
        matches.push({ p, score });
      }
    }
    matches.sort((a, b) => b.score - a.score || (a.p.birtYear || 9999) - (b.p.birtYear || 9999));
    const top = matches.slice(0, 60);
    const renderSrRow = p => `<div class="sr-item" data-pid="${p.id}">
      <div>
        <div style="font-weight:600">${esc(p.name)} <span style="font-family:ui-monospace,Consolas,monospace;font-size:0.6875rem;font-weight:500;color:var(--ink-muted);margin-left:4px;">${esc(p.id)}</span></div>
        <div style="font-size:0.75rem;color:var(--ink-soft)">${esc([lifespan(p), p.birtPlac, p.occu, p.milAkt ? 'Akt ' + p.milAkt : ''].filter(Boolean).join(' · '))}</div>
      </div>
      <span style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
        ${p.reports && p.reports.length ? `<span class="badge badge-report">📄 Rapport${p.reports.length > 1 ? ' (' + p.reports.length + ')' : ''}</span>` : ''}
        ${todoOnly && hasOpenTodo(p.id) ? `<span class="badge badge-todo">📋 TODO${getPersonTodos(p.id).length > 1 ? ' (' + getPersonTodos(p.id).length + ')' : ''}</span>` : ''}
        ${(p.tags || []).map(t => tagBadgeHtml(t, false)).join('')}
        ${p.origin === 'ai_new' ? '<span class="badge badge-ai-new">✦ Ny (AI)</span>' : (p.origin === 'ai_updated' ? '<span class="badge badge-ai-upd">✦ Kompletterad</span>' : (p.origin === 'ext_lead' ? '<span class="badge badge-ext-lead">? Ledtråd</span>' : ''))}
      </span>
    </div>`;
    let resHtml = '';
    const recentIds = !term ? getRecentIds().filter(id => isVisible(indis[id])) : [];
    if (recentIds.length) {
      resHtml += `<div class="sr-sec-hdr"><span>Senast besökta</span><button type="button" class="sr-sec-clear" id="sr-clear-recent">Rensa</button></div>`;
      resHtml += recentIds.map(id => renderSrRow(indis[id])).join('');
      resHtml += `<div class="sr-divider"></div><div class="sr-sec-hdr"><span>Alla personer</span></div>`;
    }
    resHtml += top.length
      ? top.map(({ p }) => renderSrRow(p)).join('')
      : '<div style="padding:18px;text-align:center;color:var(--ink-muted)">Inga träffar</div>';
    searchResults.innerHTML = resHtml;
    const clearRecBtn = document.getElementById('sr-clear-recent');
    if (clearRecBtn) {
      clearRecBtn.addEventListener('click', e => {
        e.stopPropagation();
        clearRecentIds();
        renderSearch(searchInput.value);
      });
    }
    searchActiveIdx = -1;
    searchResults.querySelectorAll('.sr-item').forEach(el => el.addEventListener('click', () => {
      searchInput.value = '';
      closeSearch(true);
      focusPersonFromSearch(el.dataset.pid);
    }));
  }
  searchInput.addEventListener('focus', () => {
    searchWrap.classList.add('open');
    syncSearchState();
    renderSearch(searchInput.value);
  });
  searchInput.addEventListener('input', e => {
    searchWrap.classList.add('open');
    syncSearchState();
    renderSearch(e.target.value);
  });
  searchInput.addEventListener('keydown', e => {
    const items = [...searchResults.querySelectorAll('.sr-item')];
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      searchActiveIdx = (searchActiveIdx + 1) % items.length;
      updateSearchHighlight();
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      searchActiveIdx = (searchActiveIdx <= 0 ? items.length - 1 : searchActiveIdx - 1);
      updateSearchHighlight();
    } else if (e.key === 'Enter' && items.length) {
      e.preventDefault();
      const target = items[searchActiveIdx >= 0 ? searchActiveIdx : 0];
      if (target) target.click();
    }
  });
  searchClear.addEventListener('click', () => {
    if (searchInput.value) {
      searchInput.value = '';
      syncSearchState();
      renderSearch('');
      searchInput.focus();
    } else {
      closeSearch(true);
    }
  });
  document.addEventListener('pointerdown', e => {
    if (searchWrap.classList.contains('open') && !searchWrap.contains(e.target)) {
      closeSearch(true);
    }
  });
  // Escape layering (depends on script order in web/index.html: app.js before chat.js):
  //   1. app.js document listener: lightbox → open menu (Settings/Filter)
  //   2. chat.js document listener: expanded chat → open chat
  //   3. this window listener (runs last): report modal → search → mobile Next Steps → drawer
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && e.defaultPrevented) return;
    if (lbModal.classList.contains('open')) {
      const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes((document.activeElement && document.activeElement.tagName) || '');
      if (inField) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); return; }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomLightbox(1.25); return; }
      if (e.key === '-') { e.preventDefault(); zoomLightbox(1 / 1.25); return; }
      if (e.key === '0') { e.preventDefault(); resetLbTransform(); return; }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      e.preventDefault(); openSearch(); return;
    }
    if (e.key === 'Escape') {
      if (e.defaultPrevented) return;
      if (reportModal.classList.contains('open')) { closeReportModal(); e.preventDefault(); return; }
      if (searchWrap.classList.contains('open')) { closeSearch(true); e.preventDefault(); return; }
      if (nextStepsOpen && window.innerWidth <= 1080) { nextStepsOpen = false; syncNextStepsVisibility(); e.preventDefault(); return; }
      if (drawer.classList.contains('open')) { closeDrawer(); e.preventDefault(); }
    }
  });

  function toggleMinorEvents() {
    state.showMinorEvents = !state.showMinorEvents;
    state.selectedJourneyStep = null;
    if (state.selectedId) renderDrawerTab();
    if (state.view === 'places') renderPlaces();
    if (state.view === 'timeline') renderTimeline();
  }

  function toggleContextEvents() {
    state.showContextEvents = !state.showContextEvents;
    state.selectedJourneyStep = null;
    if (state.selectedId) renderDrawerTab();
    if (state.view === 'places') renderPlaces();
    if (state.view === 'timeline') renderTimeline();
  }

  // VIEW 2: TIMELINE
  function renderTimeline() {
    const items = [];
    const hasAnyContext = Object.values(indis).some(p => isVisible(p) && (p.events || []).some(ev => ev.context));
    const tlMinBtn = document.getElementById('tl-minor-toggle');
    if (tlMinBtn) {
      tlMinBtn.style.display = state.tlFilter === 'events' ? '' : 'none';
      tlMinBtn.classList.toggle('active', state.showMinorEvents);
      tlMinBtn.textContent = state.showMinorEvents ? '✓ Husförhör & detaljer visas' : '📜 Visa husförhör & detaljer';
    }
    const tlCtxBtn = document.getElementById('tl-context-toggle');
    if (tlCtxBtn) {
      tlCtxBtn.style.display = (state.tlFilter === 'events' && hasAnyContext) ? '' : 'none';
      tlCtxBtn.classList.toggle('active', state.showContextEvents);
      tlCtxBtn.textContent = state.showContextEvents ? '✓ Förband & kontext visas' : '🧭 Visa förband & kontext';
    }
    if (state.tlFilter === 'stories') {
      for (const p of Object.values(indis)) {
        if (!isVisible(p)) continue;
        const longNote = storyNotesOf(p).find(n => n.length >= 160);
        if (!longNote || !p.birtYear) continue;
        const snippet = longNote.replace(/\s+/g, ' ').slice(0, 240) + (longNote.length > 240 ? '…' : '');
        items.push({
          year: p.birtYear, title: `${p.origin === 'ext_lead' ? '? ' : ''}${p.name} (${lifespan(p)})`,
          sub: [p.birtPlac, p.occu].filter(Boolean).join(' · '),
          excerpt: snippet, pids: [p.id]
        });
      }
    } else if (state.tlFilter === 'events') {
      const skipKinds = new Set(['BIRT', 'CHR', 'DEAT', 'BURI', 'MARR']);
      for (const p of Object.values(indis)) {
        if (!isVisible(p)) continue;
        for (const ev of (p.events || [])) {
          if (skipKinds.has(ev.kind)) continue;
          if (ev.minor && !state.showMinorEvents) continue;
          if (ev.context && !state.showContextEvents) continue;
          const yrM = String(ev.date || '').match(/\b(1[5-9]\d{2}|20\d{2})\b/);
          if (!yrM) continue;
          const year = Number(yrM[1]);
          const prefix = ev.context ? '🧭 ' : (ev.minor ? (ev.kind === 'CENS' ? '📜 ' : '· ') : '');
          items.push({
            year,
            title: `${prefix}${ev.label} — ${p.name}`,
            sub: [svDate(ev.date), ev.plac].filter(Boolean).join(' · '),
            excerpt: ev.detail || '',
            pids: [p.id]
          });
        }
      }
    } else if (state.tlFilter === 'marr') {
      for (const fm of Object.values(fams)) {
        if (!fm.marrYear) continue;
        const h = indis[fm.husb], w = indis[fm.wife];
        if ((h && !isVisible(h)) || (w && !isVisible(w))) continue;
        items.push({
          year: fm.marrYear,
          title: `Vigsel: ${h ? h.name : 'Okänd'} & ${w ? w.name : 'Okänd'}`,
          sub: [svDate(fm.marrDate), fm.marrPlac].filter(Boolean).join(' · '),
          excerpt: '', pids: [fm.husb, fm.wife].filter(Boolean)
        });
      }
    } else {
      for (const p of Object.values(indis)) {
        if (!isVisible(p)) continue;
        if (p.birtYear) items.push({ year: p.birtYear, title: `${p.origin === 'ext_lead' ? '? ' : ''}${p.name} föddes`, sub: [svDate(p.birtDate), p.birtPlac].filter(Boolean).join(' · '), excerpt: '', pids: [p.id] });
      }
    }
    items.sort((a, b) => a.year - b.year);
    const list = document.getElementById('tl-list');
    list.innerHTML = items.map(it => `<div class="tl-item">
      <div class="tl-year">${it.year}</div>
      <div class="tl-dot"></div>
      <div class="tl-card">
        <div class="tl-title">${esc(it.title)}</div>
        ${it.sub ? `<div style="font-size:0.75rem;color:var(--ink-soft)">${esc(it.sub)}</div>` : ''}
        ${it.excerpt ? `<div class="tl-excerpt">${esc(it.excerpt)}</div>` : ''}
        <div style="margin-top:6px;">${it.pids.map(pid => indis[pid] ? `<span class="chip" data-pid="${pid}">${esc(indis[pid].name)} ›</span>` : '').join('')}</div>
      </div>
    </div>`).join('');
    list.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => openPerson(c.dataset.pid)));
  }
  document.querySelectorAll('#tl-filters .pill-btn').forEach(b => b.addEventListener('click', () => {
    state.tlFilter = b.dataset.filter;
    document.querySelectorAll('#tl-filters .pill-btn').forEach(x => x.classList.toggle('active', x === b));
    renderTimeline();
  }));
  const tlMinToggleEl = document.getElementById('tl-minor-toggle');
  if (tlMinToggleEl) tlMinToggleEl.addEventListener('click', () => toggleMinorEvents());
  const tlCtxToggleEl = document.getElementById('tl-context-toggle');
  if (tlCtxToggleEl) tlCtxToggleEl.addEventListener('click', () => toggleContextEvents());

  // VIEW 3: PLACES MAP (Southern Sweden)
  const PARISHES = (TREE_DATA.mapParishes || []).map(p => ({
    key: p.key,
    region: p.region,
    lat: p.lat,
    lon: p.lon,
    match: new RegExp(p.matchPattern, 'i')
  }));

  // Map projection: Southern Sweden lat 56.1..60.0 -> y 370..18, lon 11.2..18.9 -> x 24..406
  function proj(lat, lon) {
    const x = 24 + ((lon - 11.2) / 7.7) * 382;
    const y = 372 - ((lat - 56.1) / 3.9) * 352;
    return [x, y];
  }

  let parishBuckets = null;
  let usaList = [];

  function splitMultiPlace(raw) {
    if (!raw) return [];
    const s = String(raw).trim();
    if (!s || /^dödsorsak:/i.test(s)) return [];
    const parts = [];
    for (const seg of s.split(/\s*;\s*|\s+&\s+|\s+samt\s+/i)) {
      const t = seg.trim();
      if (t) parts.push(t);
    }
    return parts.length ? parts : [s];
  }

  function buildPlaceBuckets() {
    const pins = [];
    usaList = [];
    for (const p of Object.values(indis)) {
      if (!isVisible(p)) continue;
      const rawSet = new Set();
      [p.birtPlac, p.deatPlac, p.resi].forEach(v => { if (v) rawSet.add(v); });
      (p.events || []).forEach(ev => { if (ev.plac && (state.showMinorEvents || !ev.minor) && (state.showContextEvents || !ev.context)) rawSet.add(ev.plac); });
      const combined = Array.from(rawSet).join(' | ');
      if (/usa|wisconsin|wiseconsin|minnesota|minnessota|illinois|connecticut|connection|amerika/i.test(combined) || (p.notes || []).some(n => /utvandrade till usa/i.test(n))) {
        usaList.push(p);
      }
      const addedPinsForPerson = new Set();
      for (const rawPlac of rawSet) {
        for (const seg of splitMultiPlace(rawPlac)) {
          const coord = resolvePlace(seg);
          if (!coord) continue;
          let pin = pins.find(pn => Math.abs(pn.lat - coord.lat) < 0.0025 && Math.abs(pn.lon - coord.lng) < 0.0025);
          if (!pin) {
            pin = {
              key: coord.matchedName,
              region: coord.region || coord.parish || 'Sverige',
              parish: coord.parish || '',
              precision: coord.precision || 'socken',
              isParishCenter: !!coord.isParishCenter,
              names: new Set([coord.matchedName]),
              lat: coord.lat,
              lon: coord.lng,
              people: []
            };
            pins.push(pin);
          } else {
            pin.names.add(coord.matchedName);
            if (coord.precision === 'exakt' && pin.precision !== 'exakt') {
              pin.key = coord.matchedName;
              pin.precision = 'exakt';
              pin.isParishCenter = false;
            } else if (pin.precision !== 'exakt' && (coord.isParishCenter || pin.names.size > 1) && (coord.parish || pin.parish)) {
              const pName = (coord.parish || pin.parish).replace(/\s*\([^)]*\)/g, '').trim();
              if (pName) {
                pin.key = pName;
                pin.isParishCenter = true;
              }
            }
          }
          if (!addedPinsForPerson.has(pin)) {
            addedPinsForPerson.add(pin);
            pin.people.push(p);
          }
        }
      }
    }
    parishBuckets = pins.sort((a, b) => b.people.length - a.people.length || a.key.localeCompare(b.key, 'sv'));
  }

  let osmMap = null;
  let osmMarkersLayer = null;
  let osmFittedOnce = false;
  let osmLastJourneyId = null;
  let osmJourneyMarkerMap = new Map();

  // Place geocoding & Personal Life Journey builder
  function normPlaceStr(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/\b(stockholms|uppsala|jönköpings|östergötlands|skaraborgs|västra\s+götalands|kalmar|hallands|kronobergs?)\s+län\b/g, ' ')
      .replace(/husby-?lyh(undra|:a|\.)?/g, 'husby-sjuhundra')
      .replace(/rosl\.?\s*bro|roslagsbro/g, 'roslags-bro')
      .replace(/nortelje|norrtelje|n\.?tälje/g, 'norrtälje')
      .replace(/s\.?\s*malma|söder\s+malma|södra\s+malma/g, 'söder-malma')
      .replace(/n\.?\s*söderby/g, 'nedersöderby')
      .replace(/upsala/g, 'uppsala')
      .replace(/sthlms?/g, 'stockholm')
      .replace(/wåxtorp/g, 'voxtorp')
      .replace(/thorskinge|torksinge/g, 'torskinge')
      .replace(/ö\.?\s*-?\s*ryd/g, 'östra ryd')
      .replace(/v\.?\s*ryd/g, 'västra ryd')
      .replace(/[vw]\.?\s*husby/g, 'västra husby')
      .replace(/n\.?\s*kedum/g, 'norra kedum')
      .replace(/s\.?\s*karl/g, 'söderby-karl')
      .replace(/sunnsersberg|sunnesberg/g, 'sunnersberg')
      .replace(/villlstad/g, 'villstad')
      .replace(/jönkping/g, 'jönköping')
      .replace(/liköping/g, 'lidköping')
      .replace(/ottertstad/g, 'otterstad')
      .replace(/dahlhem/g, 'dalhem')
      .replace(/söderköpng/g, 'söderköping')
      .replace(/wänahall|vännahall/g, 'vännahall')
      .replace(/återås/g, 'åtterås')
      .replace(/kålebo/g, 'kålabo')
      .replace(/bubbeltorp/g, 'bubbetorp')
      .replace(/rotenberg/g, 'rothenberg')
      .replace(/vesralund/g, 'vestralund')
      .replace(/wiseconsin/g, 'wisconsin')
      .replace(/minnessota/g, 'minnesota')
      .replace(/saint\s+louise/g, 'st. louis')
      .replace(/\bconnection\b/g, 'connecticut')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const placeResolveCache = new Map();
  const cleanSock = s => normPlaceStr(String(s || '').replace(/\([^)]*\)/g, ' '));
  const knownParishes = Array.from(new Set(placeCoords.map(pl => cleanSock(pl.s)).filter(s => s.length >= 3)));

  function containsWord(hay, needle) {
    if (!needle || needle.length < 3) return false;
    let pos = 0;
    while ((pos = hay.indexOf(needle, pos)) !== -1) {
      const before = pos === 0 ? ' ' : hay[pos - 1];
      const after = pos + needle.length >= hay.length ? ' ' : hay[pos + needle.length];
      if (!/[a-zåäö0-9]/i.test(before) && !/[a-zåäö0-9]/i.test(after)) return true;
      pos += needle.length;
    }
    return false;
  }

  function resolveSinglePlace(raw) {
    const q = normPlaceStr(raw);
    if (!q || /^dödsorsak:/i.test(q)) return null;

    // Priority institution overrides (when parish registration differs from actual hospital location)
    if (/ulleråker|uppsala\s+hospital/i.test(q)) {
      const u = placeCoords.find(pl => /ulleråker/i.test(pl.n));
      if (u) return { lat: u.lat, lng: u.lng, matchedName: u.n, precision: u.p, region: u.o || u.s, parish: u.s };
    }
    if (/stockholms?\s+hospital|konradsberg/i.test(q)) {
      const s = placeCoords.find(pl => /konradsberg/i.test(pl.n));
      if (s) return { lat: s.lat, lng: s.lng, matchedName: s.n, precision: s.p, region: s.o || s.s, parish: s.s };
    }

    // Detect explicitly mentioned parishes in the place string to avoid cross-parish collisions (e.g. Väsby in Frötuna vs Roslags-Bro)
    const mentionedParishes = knownParishes.filter(kp => containsWord(q, kp));

    let best = null;
    let bestScore = 0;

    for (const pl of placeCoords) {
      const sock = cleanSock(pl.s);
      const rawName = String(pl.n || '');
      const aliases = [];
      const base = normPlaceStr(rawName.replace(/\([^)]*\)/g, ' '));
      if (base) aliases.push(base);
      const stripped = base.replace(/^(torpet|soldattorpet|backstugan|f\.d\.)\s+/i, '').trim();
      if (stripped && stripped !== base) aliases.push(stripped);
      const parenRe = /\(([^)]+)\)/g;
      let pm;
      while ((pm = parenRe.exec(rawName)) !== null) {
        const pn = normPlaceStr(pm[1]);
        if (pn.length >= 3) aliases.push(pn);
      }
      // Also split comma parts like "Kvisthamra, Gullbacken"
      base.split(',').forEach(part => {
        const pt = part.trim();
        if (pt.length >= 4 && !aliases.includes(pt)) aliases.push(pt);
      });

      const sockMatch = sock && containsWord(q, sock);
      const otherParishExplicit = mentionedParishes.length > 0 && sock && !mentionedParishes.includes(sock);

      let nameMatchLen = 0;
      for (const al of aliases) {
        if (al.length >= 3 && containsWord(q, al)) {
          if (al.length > nameMatchLen) nameMatchLen = al.length;
        }
      }

      const isSubPlace = base && sock && base !== sock;
      let score = 0;
      if (nameMatchLen > 0 && sockMatch) {
        score = 120 + nameMatchLen + (isSubPlace ? 18 : 0) + (pl.p === 'exakt' ? 10 : 0);
      } else if (nameMatchLen >= 4 && !otherParishExplicit) {
        score = 70 + nameMatchLen + (isSubPlace ? 14 : 0) + (pl.p === 'exakt' ? 8 : 0);
      } else if (sockMatch) {
        score = 30 + sock.length + (base === sock ? 14 : 0) + (pl.p === 'socken' ? 6 : 0);
      }

      if (score > bestScore) {
        bestScore = score;
        const cleanN = rawName.replace(/\s*\(socknen\)/i, '').trim();
        const cleanS = String(pl.s || '').replace(/\s*\([^)]*\)/g, '').trim();
        const alreadyHasS = cleanS && cleanN.toLowerCase().includes(cleanS.toLowerCase());
        const dispName = (cleanS && !alreadyHasS) ? `${cleanN}, ${cleanS}` : cleanN;
        best = {
          lat: pl.lat,
          lng: pl.lng,
          matchedName: dispName,
          precision: pl.p,
          isParishCenter: (base === sock) || /\(socknen\)/i.test(rawName),
          region: pl.o || cleanS || 'Sverige',
          parish: cleanS || ''
        };
      }
    }

    if (best) return best;

    // Fallback to broad PARISHES buckets (against normalized string so "Stockholms län" never triggers Stockholm)
    for (const pr of PARISHES) {
      if (pr.match.test(q)) {
        return { lat: pr.lat, lng: pr.lon, matchedName: pr.key, precision: 'socken', region: pr.region, parish: pr.key };
      }
    }
    return null;
  }

  function resolvePlace(placStr) {
    if (!placStr) return null;
    if (placeResolveCache.has(placStr)) return placeResolveCache.get(placStr);
    let res = resolveSinglePlace(placStr);
    if (!res && placStr.includes(';')) {
      for (const seg of placStr.split(';')) {
        res = resolveSinglePlace(seg);
        if (res) break;
      }
    }
    placeResolveCache.set(placStr, res);
    return res;
  }

  function formatStepRange(nums) {
    if (!nums.length) return '';
    if (nums.length === 1) return String(nums[0]);
    const isConsecutive = nums.every((n, idx) => idx === 0 || n === nums[idx - 1] + 1);
    if (isConsecutive && nums.length >= 3) return `${nums[0]}–${nums[nums.length - 1]}`;
    if (nums.length <= 3) return nums.join(',');
    return `${nums[0]}…${nums[nums.length - 1]}`;
  }

  function buildPersonJourney(p, includeMinor = state.showMinorEvents, includeContext = state.showContextEvents) {
    if (!p) return { steps: [], pins: [], routePts: [], mappedCount: 0, minorCount: 0, contextCount: 0 };
    const allEvents = (p.events && p.events.length) ? p.events : [];
    const minorCount = allEvents.filter(ev => ev.minor).length;
    const contextCount = allEvents.filter(ev => ev.context).length;
    const rawEvents = allEvents.filter(ev => (!ev.minor || includeMinor) && (!ev.context || includeContext));
    const steps = [];
    let stepCounter = 0;

    rawEvents.forEach((ev, idx) => {
      // Split multi-place undated RESI strings like "Öjeby, Askeby; Melltorp, Björsäter" into individual stops
      if (ev.kind === 'RESI' && !ev.date && ev.plac && ev.plac.includes(';')) {
        ev.plac.split(';').map(s => s.trim()).filter(Boolean).forEach((seg, sIdx) => {
          const coord = resolvePlace(seg);
          const stepNo = coord ? ++stepCounter : null;
          steps.push({ ...ev, plac: seg, coord, stepNo, idx: `${idx}_${sIdx}` });
        });
      } else {
        const coord = ev.plac ? resolvePlace(ev.plac) : null;
        const stepNo = coord ? ++stepCounter : null;
        steps.push({ ...ev, coord, stepNo, idx });
      }
    });

    // Group co-located mappable steps into pins (within ~200m)
    const pins = [];
    const routePts = [];
    steps.forEach(st => {
      if (!st.coord) return;
      let pin = pins.find(pn => Math.abs(pn.lat - st.coord.lat) < 0.002 && Math.abs(pn.lng - st.coord.lng) < 0.002);
      if (!pin) {
        pin = {
          id: pins.length,
          lat: st.coord.lat,
          lng: st.coord.lng,
          matchedName: st.coord.matchedName,
          precision: st.coord.precision,
          steps: []
        };
        pins.push(pin);
      }
      pin.steps.push(st);
      st.pinId = pin.id;
      const lastPt = routePts[routePts.length - 1];
      if (!lastPt || Math.abs(lastPt[0] - pin.lat) >= 0.002 || Math.abs(lastPt[1] - pin.lng) >= 0.002) {
        routePts.push([pin.lat, pin.lng]);
      }
    });

    pins.forEach(pin => { pin.contextOnly = pin.steps.every(s => s.context); });

    return { steps, pins, routePts, mappedCount: stepCounter, minorCount, contextCount };
  }

  function populateJourneySelector() {
    const sel = document.getElementById('journey-select');
    if (!sel) return;
    const candidates = [];
    for (const p of Object.values(indis)) {
      if (!isVisible(p)) continue;
      const j = buildPersonJourney(p);
      if (j.mappedCount === 0) continue;
      candidates.push({ id: p.id, name: p.name, life: lifespan(p), pins: j.pins.length, mapped: j.mappedCount });
    }
    // Sort: multi-location journeys first (most locations -> fewest), then alphabetically
    candidates.sort((a, b) => (b.pins - a.pins) || (b.mapped - a.mapped) || a.name.localeCompare(b.name, 'sv'));
    let opts = `<option value="">— Visa hela släktkartan (alla församlingar) —</option>`;
    candidates.forEach(c => {
      const lbl = `${c.name}${c.life ? ` (${c.life})` : ''} · ${c.pins} ${c.pins === 1 ? 'plats' : 'platser'}`;
      opts += `<option value="${esc(c.id)}"${state.journeyPersonId === c.id ? ' selected' : ''}>${esc(lbl)}</option>`;
    });
    sel.innerHTML = opts;
    if (state.journeyPersonId) sel.value = state.journeyPersonId;
  }

  function openPersonJourney(id, focusStepNo) {
    if (!indis[id]) return;
    state.journeyPersonId = id;
    state.selectedJourneyStep = focusStepNo || null;
    osmLastJourneyId = null; // Force refit bounds
    if (window.innerWidth <= 960) closeDrawer();
    switchView('places');
  }

  const jSelEl = document.getElementById('journey-select');
  if (jSelEl) {
    jSelEl.addEventListener('change', () => {
      state.journeyPersonId = jSelEl.value || null;
      state.selectedJourneyStep = null;
      osmLastJourneyId = null;
      renderPlaces();
      syncUrlHash();
    });
  }
  const jClearBtn = document.getElementById('journey-clear-btn');
  if (jClearBtn) {
    jClearBtn.addEventListener('click', () => {
      state.journeyPersonId = null;
      state.selectedJourneyStep = null;
      osmLastJourneyId = null;
      osmFittedOnce = false;
      renderPlaces();
      syncUrlHash();
    });
  }
  const jProfBtn = document.getElementById('journey-profile-btn');
  if (jProfBtn) {
    jProfBtn.addEventListener('click', () => {
      if (state.journeyPersonId) openPerson(state.journeyPersonId);
    });
  }

  function ensureOsmMap(osmEl) {
    if (osmMap) return;
    osmMap = L.map('osm-map', { zoomControl: false, scrollWheelZoom: true }).setView([58.6, 13.8], 6);
    L.control.zoom({ position: 'bottomright' }).addTo(osmMap);
    const esriTopo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Kartdata &copy; Esri, HERE, Garmin, OpenStreetMap',
      maxZoom: 18
    });
    const osmStd = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      maxZoom: 18
    });
    const esriSat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Satellitbild &copy; Esri, Maxar, Earthstar Geographics',
      maxZoom: 18
    });
    esriTopo.addTo(osmMap);
    osmEl.classList.add('dark-tiles');
    osmMap.on('baselayerchange', ev => {
      osmEl.classList.toggle('dark-tiles', ev.name !== 'Satellitbild');
    });
    L.control.layers({ 'Topografisk karta': esriTopo, 'OpenStreetMap': osmStd, 'Satellitbild': esriSat }, null, { position: 'bottomright' }).addTo(osmMap);
    osmMarkersLayer = L.layerGroup().addTo(osmMap);
  }

  function renderOfflineSwedenBase(mapSvg) {
    mapSvg.innerHTML = '';
    const landCoords = [
      [59.95,11.8],[59.0,11.2],[58.3,11.4],[57.7,11.9],[57.1,12.25],[56.67,12.85],[56.28,12.85],
      [56.05,12.7],[55.9,13.0],[55.9,14.3],[56.15,14.8],[56.16,15.6],[56.25,16.05],
      [56.66,16.36],[57.26,16.45],[57.76,16.65],[58.15,16.8],[58.55,16.95],[58.75,17.3],
      [59.0,17.85],[59.35,18.45],[59.95,18.75]
    ];
    const landD = 'M ' + landCoords.map(c => proj(c[0], c[1]).map(n => n.toFixed(1)).join(' ')).join(' L ') + ' Z';
    mapSvg.appendChild(el('path', { d: landD, fill: '#EFE9DD', stroke: '#B5AA97', 'stroke-width': 1.4 }));

    const oland = [[57.36,17.09],[56.9,16.85],[56.2,16.42],[56.25,16.55],[56.9,16.96]];
    mapSvg.appendChild(el('path', { d: 'M ' + oland.map(c => proj(c[0], c[1]).map(n => n.toFixed(1)).join(' ')).join(' L ') + ' Z', fill: '#EFE9DD', stroke: '#B5AA97', 'stroke-width': 1 }));
    const gotland = [[57.95,19.1],[57.65,18.8],[56.92,18.2],[57.15,18.12],[57.64,18.28],[57.85,18.7]];
    mapSvg.appendChild(el('path', { d: 'M ' + gotland.map(c => proj(c[0], c[1]).map(n => n.toFixed(1)).join(' ')).join(' L ') + ' Z', fill: '#EFE9DD', stroke: '#B5AA97', 'stroke-width': 1 }));

    const vanern = [[59.35,13.5],[59.2,14.1],[58.85,13.95],[58.55,13.25],[58.42,12.55],[58.75,12.45],[59.15,12.95]];
    const vattern = [[58.88,14.9],[58.53,15.02],[58.15,14.65],[57.78,14.2],[57.85,14.12],[58.35,14.35],[58.75,14.55]];
    const malaren = [[59.6,16.5],[59.5,17.4],[59.33,18.0],[59.22,17.5],[59.38,16.6]];
    const hjalmaren = [[59.3,15.4],[59.27,16.1],[59.15,16.0],[59.17,15.35]];
    [vanern, vattern, malaren, hjalmaren].forEach(lk => {
      mapSvg.appendChild(el('path', {
        d: 'M ' + lk.map(c => proj(c[0], c[1]).map(n => n.toFixed(1)).join(' ')).join(' L ') + ' Z',
        fill: '#DFEAEE', stroke: '#C3D3DA', 'stroke-width': 1
      }));
    });

    (TREE_DATA.regionLabels || []).forEach(lb => {
      const [lx, ly] = proj(lb.lat, lb.lon);
      mapSvg.appendChild(el('text', {
        x: lx, y: ly, 'text-anchor': 'middle', 'font-size': 9, 'letter-spacing': '0.12em',
        fill: '#9C9486', 'font-weight': 600
      }, lb.t));
    });
  }

  function renderPlaces() {
    populateJourneySelector();
    const osmEl = document.getElementById('osm-map');
    const mapSvg = document.getElementById('sweden-map');
    const titleEl = document.getElementById('places-title');
    const subEl = document.getElementById('places-sub');
    const usaBtn = document.getElementById('usa-chip');
    const clearBtn = document.getElementById('journey-clear-btn');
    const profBtn = document.getElementById('journey-profile-btn');
    const panel = document.getElementById('parish-panel');

    // MODE A: Personal Life Journey on Map
    if (state.journeyPersonId && indis[state.journeyPersonId]) {
      const p = indis[state.journeyPersonId];
      const journey = buildPersonJourney(p);
      titleEl.textContent = `Livsresa: ${p.name}`;
      subEl.textContent = `${lifespan(p) ? lifespan(p) + ' · ' : ''}${journey.pins.length} kartlagda ${journey.pins.length === 1 ? 'plats' : 'platser'} (${journey.mappedCount} av ${journey.steps.length} händelser). Klicka på ett steg i listan eller på en markör.`;
      if (usaBtn) usaBtn.style.display = 'none';
      if (clearBtn) clearBtn.style.display = '';
      if (profBtn) profBtn.style.display = '';

      if (typeof window.L !== 'undefined') {
        osmEl.style.display = 'block';
        mapSvg.style.display = 'none';
        ensureOsmMap(osmEl);
        osmMarkersLayer.clearLayers();
        osmJourneyMarkerMap = new Map();

        // Chronological dashed route line (casing + dashed inner line)
        if (journey.routePts.length > 1) {
          L.polyline(journey.routePts, {
            color: isDark() ? '#141311' : '#FFFFFF',
            weight: 6,
            opacity: 0.65,
            lineCap: 'round',
            lineJoin: 'round'
          }).addTo(osmMarkersLayer);
          L.polyline(journey.routePts, {
            color: isDark() ? '#6BB896' : '#1F6E50',
            weight: 3,
            opacity: 0.92,
            dashArray: '8 7',
            lineCap: 'round',
            lineJoin: 'round'
          }).addTo(osmMarkersLayer);
        }

        const boundsPts = [];
        journey.pins.forEach(pin => {
          boundsPts.push([pin.lat, pin.lng]);
          const nums = pin.steps.map(s => s.stepNo);
          const lbl = formatStepRange(nums);
          const isAct = state.selectedJourneyStep && nums.includes(state.selectedJourneyStep);
          const icon = L.divIcon({
            className: 'osm-pin-wrap',
            html: `<div class="journey-pin${pin.contextOnly ? ' context-pin' : ''}${isAct ? ' active' : ''}">${esc(lbl)}</div>`,
            iconSize: [Math.max(26, lbl.length * 8 + 14), 26],
            iconAnchor: [Math.max(13, (lbl.length * 8 + 14) / 2), 13]
          });
          const mk = L.marker([pin.lat, pin.lng], { icon, zIndexOffset: isAct ? 800 : (300 + pin.id) });
          const popupRows = pin.steps.map(s => {
            const dStr = svDate(s.date) || (s.kind === 'RESI' ? 'Hemort' : 'Odaterad');
            const ctxNote = s.context ? ' <em style="color:#9A5D24;font-size:0.6875rem;">(Förband / sannolikt)</em>' : '';
            return `<div style="margin-bottom:5px;"><strong>#${s.stepNo} · ${esc(dStr)}</strong>${ctxNote}<br>${esc(s.label)}${s.plac ? `<br><span style="color:#666;font-size:0.7188rem;">${esc(s.plac)}</span>` : ''}</div>`;
          }).join('');
          const precNote = pin.precision === 'socken' ? '<div style="font-size:0.6563rem;color:#777;margin-top:4px;border-top:1px solid #eee;padding-top:3px;">Markör vid sockencentrum</div>' : '';
          mk.bindPopup(`<div style="min-width:190px;max-width:260px;font-family:var(--sans);font-size:0.7813rem;line-height:1.4;">${popupRows}${precNote}</div>`);
          mk.bindTooltip(`<strong>#${esc(lbl)} · ${esc(pin.matchedName)}</strong><br>${esc(pin.steps[0].label)}${pin.steps.length > 1 ? ` (+${pin.steps.length - 1})` : ''}`, { direction: 'top', offset: [0, -14] });
          mk.on('click', () => {
            state.selectedJourneyStep = pin.steps[0].stepNo;
            panel.querySelectorAll('.journey-step').forEach(el => {
              el.classList.toggle('active', Number(el.dataset.step) === state.selectedJourneyStep);
            });
          });
          mk.addTo(osmMarkersLayer);
          pin.steps.forEach(s => osmJourneyMarkerMap.set(s.stepNo, { mk, pin }));
        });

        setTimeout(() => {
          if (!osmMap) return;
          osmMap.invalidateSize();
          if (state.selectedJourneyStep && osmJourneyMarkerMap.has(state.selectedJourneyStep)) {
            const target = osmJourneyMarkerMap.get(state.selectedJourneyStep);
            osmMap.setView([target.pin.lat, target.pin.lng], 11, { animate: true });
            target.mk.openPopup();
            osmLastJourneyId = p.id;
          } else if (osmLastJourneyId !== p.id && boundsPts.length) {
            if (boundsPts.length === 1) {
              osmMap.setView(boundsPts[0], 11);
            } else {
              osmMap.fitBounds(boundsPts, { padding: [46, 46], maxZoom: 12 });
            }
            osmLastJourneyId = p.id;
          }
        }, 60);
      } else {
        // Offline SVG fallback for personal life journey
        osmEl.style.display = 'none';
        mapSvg.style.display = 'block';
        renderOfflineSwedenBase(mapSvg);
        if (journey.routePts.length > 1) {
          const ptsAttr = journey.routePts.map(pt => proj(pt[0], pt[1]).map(n => n.toFixed(1)).join(',')).join(' ');
          mapSvg.appendChild(el('polyline', {
            points: ptsAttr, fill: 'none', stroke: '#1F6E50', 'stroke-width': 2.2,
            'stroke-dasharray': '5 4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
          }));
        }
        journey.pins.forEach(pin => {
          const [x, y] = proj(pin.lat, pin.lng);
          const lbl = formatStepRange(pin.steps.map(s => s.stepNo));
          const g = el('g', { class: 'map-pin active' });
          g.appendChild(el('circle', { cx: x, cy: y, r: 10, fill: pin.contextOnly ? '#9A5D24' : '#1F6E50', stroke: '#FAF8F4', 'stroke-width': 1.8, ...(pin.contextOnly ? { 'stroke-dasharray': '3 2' } : {}) }));
          g.appendChild(el('text', { x, y: y + 3.5, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 700, fill: '#FFF' }, lbl));
          g.appendChild(el('title', {}, `#${lbl}: ${pin.matchedName}`));
          mapSvg.appendChild(g);
        });
      }

      // Render chronological life-journey sidebar
      const jMinorBtn = journey.minorCount > 0
        ? `<button type="button" id="journey-toggle-minor" class="minor-toggle${state.showMinorEvents ? ' active' : ''}" title="Växla visning av husförhör, mantalslängder, mönsterrullor och detaljnotiser">${state.showMinorEvents ? `✓ Husförhör &amp; detaljer (${journey.minorCount})` : `📜 Husförhör &amp; detaljer (+${journey.minorCount})`}</button>`
        : '';
      const jCtxBtn = journey.contextCount > 0
        ? `<button type="button" id="journey-toggle-context" class="minor-toggle context-toggle${state.showContextEvents ? ' active' : ''}" title="Växla visning av förbands- och kontexthändelser (sannolika utifrån historiska källor, ej direkt individbelagda)">${state.showContextEvents ? `✓ Förband &amp; kontext (${journey.contextCount})` : `🧭 Förband &amp; kontext (+${journey.contextCount})`}</button>`
        : '';
      const jToggles = (jMinorBtn || jCtxBtn) ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">${jMinorBtn}${jCtxBtn}</div>` : '';
      let sHtml = `<div class="section-hdr">Kronologisk livstidslinje</div>
        <h3 style="font-family:var(--serif);margin:0 0 4px;font-size:1.1875rem;">${esc(p.name)}</h3>
        <div style="font-size:0.75rem;color:var(--ink-soft);margin-bottom:10px;">${esc(lifespan(p) || 'Levnadsår okända')} · ${journey.mappedCount} kartlagda stopp${journey.steps.length > journey.mappedCount ? ` · ${journey.steps.length - journey.mappedCount} utan kartplats` : ''}</div>${jToggles}`;

      if (!journey.steps.length) {
        sHtml += `<div style="font-size:0.8125rem;color:var(--ink-muted);">Inga strukturerade livshändelser registrerade ännu.</div>`;
      } else {
        sHtml += journey.steps.map(st => {
          const dStr = svDate(st.date) || (st.kind === 'RESI' ? 'Hemort (odaterad)' : 'Odaterad');
          const isAct = state.selectedJourneyStep && st.stepNo === state.selectedJourneyStep;
          const cls = (st.coord ? (isAct ? ' active' : '') : ' unmapped') + (st.minor ? ' minor' : '') + (st.context ? ' context' : '');
          const precHint = st.coord && st.coord.precision === 'socken' ? ' · sockencentrum' : (!st.coord ? ' · saknar plats på kartan' : '');
          const minorTag = st.minor ? `<span class="minor-badge">${st.kind === 'CENS' ? 'Husförhör / arkiv' : 'Detalj'}</span>` : '';
          const contextTag = st.context ? `<span class="context-badge">Förband / sannolikt</span>` : '';
          return `<div class="journey-step${cls}"${st.stepNo ? ` data-step="${st.stepNo}"` : ''}>
            <span class="journey-num${st.stepNo ? '' : ' none'}">${st.stepNo ? st.stepNo : '·'}</span>
            <div class="journey-step-body">
              <div class="journey-step-date">${esc(dStr)}${esc(precHint)}</div>
              <div class="journey-step-title">${esc(st.label)}${minorTag}${contextTag}</div>
              ${st.plac ? `<div class="journey-step-plac">${esc(st.plac)}</div>` : ''}
              ${st.detail ? `<div class="journey-step-note">${esc(st.detail)}</div>` : ''}
            </div>
          </div>`;
        }).join('');
      }
      panel.innerHTML = sHtml;
      const jMinBtnEl = document.getElementById('journey-toggle-minor');
      if (jMinBtnEl) jMinBtnEl.addEventListener('click', () => toggleMinorEvents());
      const jCtxBtnEl = document.getElementById('journey-toggle-context');
      if (jCtxBtnEl) jCtxBtnEl.addEventListener('click', () => toggleContextEvents());
      panel.querySelectorAll('.journey-step[data-step]').forEach(card => card.addEventListener('click', () => {
        const sNo = Number(card.dataset.step);
        state.selectedJourneyStep = sNo;
        panel.querySelectorAll('.journey-step').forEach(el => el.classList.toggle('active', Number(el.dataset.step) === sNo));
        const entry = osmJourneyMarkerMap.get(sNo);
        if (entry && osmMap) {
          osmMap.setView([entry.pin.lat, entry.pin.lng], Math.max(osmMap.getZoom(), 11), { animate: true });
          entry.mk.openPopup();
        }
      }));
      return;
    }

    // MODE B: Full Family Map (exact places & parishes)
    buildPlaceBuckets();
    const nonEmpty = parishBuckets.filter(b => b.people.length > 0);
    titleEl.textContent = 'Släktens karta';
    subEl.textContent = `${nonEmpty.length} kartlagda platser (exakt by/gård där känt, annars sockencentrum). Klicka på en markör eller välj en person ovan för livsresa.`;
    if (clearBtn) clearBtn.style.display = 'none';
    if (profBtn) profBtn.style.display = 'none';

    if ((!state.selectedParish || (state.selectedParish !== '__USA__' && !nonEmpty.some(b => b.key === state.selectedParish))) && nonEmpty.length) {
      state.selectedParish = nonEmpty[0].key;
    }

    if (typeof window.L !== 'undefined') {
      osmEl.style.display = 'block';
      mapSvg.style.display = 'none';
      ensureOsmMap(osmEl);
      osmMarkersLayer.clearLayers();
      const swedenBoundsPts = [];
      nonEmpty.forEach(b => {
        if (b.lat >= 55 && b.lat <= 62 && b.lon >= 10 && b.lon <= 21) swedenBoundsPts.push([b.lat, b.lon]);
        const sz = Math.round(Math.min(34, 19 + Math.sqrt(b.people.length) * 2.3));
        const isAct = state.selectedParish === b.key;
        const icon = L.divIcon({
          className: 'osm-pin-wrap',
          html: `<div class="osm-pin${isAct ? ' active' : ''}" style="width:${sz}px;height:${sz}px;font-size:${sz >= 28 ? 11.5 : 10.5}px;">${b.people.length}</div>`,
          iconSize: [sz, sz],
          iconAnchor: [sz / 2, sz / 2]
        });
        const precLbl = b.precision === 'exakt' ? 'Exakt plats' : (b.precision === 'osaker' ? 'Ungefärlig plats' : 'Sockencentrum');
        const mk = L.marker([b.lat, b.lon], { icon, zIndexOffset: isAct ? 600 : Math.min(200, b.people.length * 4) });
        mk.bindTooltip(`<strong>${esc(b.key)}</strong><br>${esc(b.region)} · ${precLbl}<br>${b.people.length} ${b.people.length === 1 ? 'person' : 'personer'}`, { direction: 'top', offset: [0, -sz / 2] });
        mk.on('click', () => { state.selectedParish = b.key; renderPlaces(); });
        mk.addTo(osmMarkersLayer);
      });
      setTimeout(() => {
        if (!osmMap) return;
        osmMap.invalidateSize();
        if (!osmFittedOnce && swedenBoundsPts.length > 1) {
          osmMap.fitBounds(swedenBoundsPts, { padding: [36, 36], maxZoom: 8 });
          osmFittedOnce = true;
        }
      }, 60);
    } else {
      // Offline fallback: built-in SVG map (Sweden only)
      osmEl.style.display = 'none';
      mapSvg.style.display = 'block';
      renderOfflineSwedenBase(mapSvg);

      nonEmpty.filter(b => b.lat >= 55 && b.lat <= 61 && b.lon >= 10.5 && b.lon <= 20).forEach(b => {
        const [x, y] = proj(b.lat, b.lon);
        const r = Math.min(16, 7 + Math.sqrt(b.people.length) * 1.5);
        const g = el('g', { class: 'map-pin' + (state.selectedParish === b.key ? ' active' : '') });
        g.appendChild(el('circle', { cx: x, cy: y, r: r + 2.5, fill: 'rgba(31,30,27,0.09)' }));
        g.appendChild(el('circle', { cx: x, cy: y, r, class: 'pin-bg', fill: '#1F1E1B', stroke: '#FAF8F4', 'stroke-width': 1.5 }));
        g.appendChild(el('text', { x, y: y + 3.2, 'text-anchor': 'middle', 'font-size': 9.5, 'font-weight': 700, fill: '#FFF' }, String(b.people.length)));
        g.appendChild(el('title', {}, `${b.key} (${b.region}): ${b.people.length} personer`));
        g.addEventListener('click', () => { state.selectedParish = b.key; renderPlaces(); });
        mapSvg.appendChild(g);
      });
    }

    if (usaList.length) {
      usaBtn.style.display = '';
      usaBtn.textContent = `🌎 USA-emigranter (${usaList.length})`;
      usaBtn.onclick = () => { state.selectedParish = '__USA__'; renderPlaces(); };
    }

    // Place jump selector inside panel
    const placeSelectHtml = `<div style="margin-bottom:12px;">
      <select id="place-jump-select" class="journey-select" style="width:100%;" title="Hoppa direkt till en plats på kartan">
        ${nonEmpty.map(b => `<option value="${esc(b.key)}"${b.key === state.selectedParish ? ' selected' : ''}>${esc(b.key)} (${b.people.length})</option>`).join('')}
      </select>
    </div>`;

    // Render selected place side list
    if (state.selectedParish === '__USA__') {
      panel.innerHTML = placeSelectHtml + `<div class="section-hdr">Utvandrade till Amerika</div>
        <h3 style="font-family:var(--serif);margin:0 0 12px;font-size:1.1875rem;">USA (${usaList.length})</h3>` +
        usaList.map(p => relCard(p, p.deatPlac || p.birtPlac)).join('');
    } else {
      const sel = nonEmpty.find(b => b.key === state.selectedParish) || nonEmpty[0];
      if (sel) {
        const sorted = sel.people.slice().sort((a,b) => (a.birtYear || 9999) - (b.birtYear || 9999));
        const precBadge = sel.precision === 'exakt' ? 'Exakt plats' : (sel.precision === 'osaker' ? 'Ungefärlig plats' : 'Sockencentrum');
        panel.innerHTML = placeSelectHtml + `<div class="section-hdr">${esc(sel.region)} · ${precBadge}</div>
          <h3 style="font-family:var(--serif);margin:0 0 4px;font-size:1.25rem;">${esc(sel.key)}</h3>
          <div style="font-size:0.7813rem;color:var(--ink-soft);margin-bottom:14px;">${sorted.length} dokumenterade ${sorted.length === 1 ? 'släkting' : 'släktingar'}</div>` +
          sorted.map(p => relCard(p, p.occu || p.birtPlac)).join('');
      }
    }
    const pjSel = document.getElementById('place-jump-select');
    if (pjSel) {
      pjSel.addEventListener('change', () => {
        state.selectedParish = pjSel.value;
        const target = nonEmpty.find(b => b.key === state.selectedParish);
        if (target && osmMap) osmMap.setView([target.lat, target.lon], Math.max(osmMap.getZoom(), 11), { animate: true });
        renderPlaces();
      });
    }
    panel.querySelectorAll('.rel-card').forEach(c => c.addEventListener('click', () => openPerson(c.dataset.pid)));
  }

  // VIEW 4: SUMMARY CHRONICLE
  function pLink(id, fallback) {
    const p = indis[id];
    const lbl = p ? p.name : fallback;
    return `<span class="inline-person" data-pid="${id}">${esc(lbl)}</span>`;
  }
  const placesToggleBtn = document.getElementById('places-toggle');
  if (placesToggleBtn) {
    placesToggleBtn.addEventListener('click', () => {
      const ov = document.getElementById('places-overlay');
      if (!ov) return;
      const col = ov.classList.toggle('collapsed');
      placesToggleBtn.textContent = col ? '» Visa lista' : '«';
    });
  }

  // VIEW 4: GALLERY (Documents, Photos & Reports)
  function collectGalleryItems() {
    const byFile = new Map();
    for (const p of Object.values(indis)) {
      if (!isVisible(p)) continue;
      for (const m of (p.media || [])) {
        if (!m.file) continue;
        if (!byFile.has(m.file)) {
          const isPdf = (m.form || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(m.file);
          const isPhoto = /^kallor\/foton\//i.test(m.file);
          const isLetter = /^kallor\/dokument\//i.test(m.file);
          const cat = isPhoto ? 'photo' : (isLetter || isPdf ? 'letter' : 'church');
          byFile.set(m.file, { ...m, cat, isPdf, pids: [p.id] });
        } else {
          const ex = byFile.get(m.file);
          if (!ex.pids.includes(p.id)) ex.pids.push(p.id);
        }
      }
      for (const r of (p.reports || [])) {
        if (!r.file) continue;
        const key = 'REP::' + r.file;
        if (!byFile.has(key)) {
          byFile.set(key, { file: r.file, title: r.title, cat: 'report', isReport: true, pids: [p.id] });
        } else {
          const ex = byFile.get(key);
          if (!ex.pids.includes(p.id)) ex.pids.push(p.id);
        }
      }
    }
    for (const [file, list] of Object.entries(photoTagsState)) {
      if (!Array.isArray(list)) continue;
      if (!byFile.has(file)) {
        const meta = getPhotoMeta(file);
        byFile.set(file, { ...meta, cat: 'photo', isPdf: false });
      }
      const ex = byFile.get(file);
      for (const t of list) {
        if (t && t.pid && indis[t.pid] && isVisible(indis[t.pid]) && !ex.pids.includes(t.pid)) {
          ex.pids.push(t.pid);
        }
      }
    }
    return [...byFile.values()];
  }
  function renderGallery() {
    const grid = document.getElementById('gal-grid');
    if (!grid) return;
    const all = collectGalleryItems();
    const q = (state.galQuery || '').trim().toLowerCase();
    const filtered = all.filter(it => {
      if (state.galCat !== 'all' && it.cat !== state.galCat) return false;
      if (!q) return true;
      const hay = [it.title, it.file, it.modernText, it.origText, ...it.pids.map(pid => indis[pid] ? indis[pid].name : '')].join(' ').toLowerCase();
      return hay.includes(q);
    });
    // Sort: photos & reports & letters first when viewing 'all', then church records
    const catOrd = { photo: 0, report: 1, letter: 2, church: 3 };
    filtered.sort((a, b) => (catOrd[a.cat] - catOrd[b.cat]) || String(a.title || a.file).localeCompare(String(b.title || b.file), 'sv'));
    const lbImages = filtered.filter(it => !it.isReport && !it.isPdf);
    let lbIdxMap = new Map();
    lbImages.forEach((it, idx) => lbIdxMap.set(it.file, idx));

    grid.innerHTML = filtered.length ? filtered.map(it => {
      const pChips = it.pids.slice(0, 4).filter(pid => indis[pid]).map(pid =>
        `<span class="chip" data-pid="${esc(pid)}" style="font-size:0.6875rem;padding:2px 8px;">${esc(indis[pid].name)}</span>`
      ).join('') + (it.pids.length > 4 ? `<span style="font-size:0.6875rem;color:var(--ink-muted);align-self:center;">+${it.pids.length - 4}</span>` : '');
      if (it.isReport) {
        const isMd = /\.md$/i.test(it.file) && Boolean(reportTexts[it.file]);
        return `<div class="gal-card">
          <div class="gal-thumb-wrap ${isMd ? 'js-open-report' : ''}" data-file="${esc(it.file)}" data-title="${esc(it.title)}" style="background:linear-gradient(135deg,#2E231D 0%,#463228 100%);cursor:pointer;">
            <span class="gal-badge">📄 Rapport</span>
            <div style="text-align:center;padding:18px;color:#F3E6DE;">
              <div style="font-size:2rem;margin-bottom:6px;">📄</div>
              <div style="font-family:var(--serif);font-size:0.875rem;font-weight:700;line-height:1.3;">${esc(it.title)}</div>
            </div>
          </div>
          <div class="gal-body">
            <div class="gal-title">${esc(it.title)}</div>
            <div class="gal-sub">${esc(it.file)}</div>
            <div class="gal-chips">${pChips}</div>
          </div>
        </div>`;
      }
      if (it.isPdf) {
        return `<div class="gal-card">
          <a href="${esc(it.file)}" target="_blank" rel="noopener" class="gal-thumb-wrap" style="text-decoration:none;background:linear-gradient(135deg,#262420 0%,#3B362E 100%);cursor:pointer;">
            <span class="gal-badge">📑 PDF</span>
            <div style="text-align:center;padding:16px;color:#EDE6D8;"><div style="font-size:1.875rem;">📑</div><div style="font-size:0.75rem;margin-top:6px;">Öppna PDF ↗</div></div>
          </a>
          <div class="gal-body">
            <div class="gal-title">${esc(it.title || it.file)}</div>
            <div class="gal-sub">${esc(it.modernText || it.file)}</div>
            <div class="gal-chips">${pChips}</div>
          </div>
        </div>`;
      }
      const tCnt = it.cat === 'photo' ? getPhotoTags(it.file).length : 0;
      const badgeTxt = it.cat === 'photo' ? (tCnt > 0 ? `📷 Foto · ${tCnt} taggade` : '📷 Foto') : (it.cat === 'letter' ? '✉ Brev / Dok' : '📜 Kyrkbok / Rulla');
      const idx = lbIdxMap.get(it.file) || 0;
      return `<div class="gal-card">
        <div class="gal-thumb-wrap js-gal-lb" data-lb-idx="${idx}" title="Klicka för helskärm &amp; zoom">
          <span class="gal-badge">${badgeTxt}</span>
          <img class="gal-thumb ${it.cat === 'photo' ? '' : 'doc'}" src="${esc(it.file)}" alt="${esc(it.title || it.file)}" loading="lazy" />
        </div>
        <div class="gal-body">
          <div class="gal-title">${esc(it.title || it.file)}</div>
          <div class="gal-sub">${esc(it.modernText || it.origText || '')}</div>
          <div class="gal-chips">${pChips}</div>
        </div>
      </div>`;
    }).join('') : '<div style="grid-column:1/-1;padding:32px;text-align:center;color:var(--ink-muted);">Inga dokument eller bilder matchar filtret.</div>';

    grid.querySelectorAll('.js-gal-lb').forEach(el => el.addEventListener('click', () => {
      openLightbox(lbImages, parseInt(el.dataset.lbIdx, 10) || 0);
    }));
    bindReportCards(grid);
    grid.querySelectorAll('.gal-thumb-wrap:not(.js-open-report)[data-file]').forEach(el => el.addEventListener('click', () => {
      window.open(el.dataset.file, '_blank', 'noopener');
    }));
    grid.querySelectorAll('.chip[data-pid]').forEach(c => c.addEventListener('click', e => {
      e.stopPropagation();
      openPerson(c.dataset.pid);
    }));
  }
  document.querySelectorAll('#gal-toolbar .pill-btn').forEach(b => b.addEventListener('click', () => {
    state.galCat = b.dataset.gcat;
    document.querySelectorAll('#gal-toolbar .pill-btn').forEach(x => x.classList.toggle('active', x === b));
    renderGallery();
  }));
  const galSearchEl = document.getElementById('gal-search');
  if (galSearchEl) galSearchEl.addEventListener('input', e => { state.galQuery = e.target.value; renderGallery(); });

  // VIEW 5: STATISTICS DASHBOARD
  function collectHomeScope(homeId) {
    const pSet = new Set();
    const fSet = new Set();
    const anc = buildAncestors(homeId, 16);
    for (const n of anc.nodes) {
      if (indis[n.id] && isVisible(indis[n.id])) pSet.add(n.id);
    }
    // Include spouses & children (siblings of ancestors) for every ancestor
    for (const id of [...pSet]) {
      const p = indis[id];
      if (!p) continue;
      for (const fid of (p.fams || [])) {
        const fm = fams[fid];
        if (!fm) continue;
        fSet.add(fid);
        if (fm.husb && indis[fm.husb] && isVisible(indis[fm.husb])) pSet.add(fm.husb);
        if (fm.wife && indis[fm.wife] && isVisible(indis[fm.wife])) pSet.add(fm.wife);
        for (const cid of (fm.chil || [])) {
          if (indis[cid] && isVisible(indis[cid])) pSet.add(cid);
        }
      }
    }
    // Also include descendants of homeId
    const q = [homeId];
    const seenDesc = new Set([homeId]);
    while (q.length) {
      const cur = q.shift();
      const p = indis[cur];
      if (!p) continue;
      for (const fid of (p.fams || [])) {
        const fm = fams[fid];
        if (!fm) continue;
        fSet.add(fid);
        if (fm.husb && indis[fm.husb] && isVisible(indis[fm.husb])) pSet.add(fm.husb);
        if (fm.wife && indis[fm.wife] && isVisible(indis[fm.wife])) pSet.add(fm.wife);
        for (const cid of (fm.chil || [])) {
          if (indis[cid] && isVisible(indis[cid])) {
            pSet.add(cid);
            if (!seenDesc.has(cid)) { seenDesc.add(cid); q.push(cid); }
          }
        }
      }
    }
    return { people: [...pSet].map(id => indis[id]), famIds: fSet };
  }
  function renderStats() {
    const box = document.getElementById('stats-content');
    if (!box) return;
    const allVis = Object.values(indis).filter(isVisible);
    const homeScope = collectHomeScope(state.homeId);
    const useHome = state.statsScope !== 'all';
    const vis = useHome ? homeScope.people : allVis;
    const activeFams = useHome
      ? [...homeScope.famIds].map(fid => fams[fid]).filter(Boolean)
      : Object.values(fams);
    const totalP = vis.length;
    const verifiedP = vis.filter(p => p.origin !== 'ext_lead');
    const uniqueImgs = new Set();
    const uniqueReps = new Set();
    vis.forEach(p => {
      (p.media || []).forEach(m => { if (m.file) uniqueImgs.add(m.file); });
      (p.reports || []).forEach(r => { if (r.file) uniqueReps.add(r.file); });
    });
    const withBirth = vis.filter(p => p.birtYear);
    const oldest = withBirth.slice().sort((a, b) => a.birtYear - b.birtYear)[0];
    const lifespans = vis.filter(p => p.birtYear && p.deatYear && p.deatYear >= p.birtYear && (p.deatYear - p.birtYear) <= 110)
      .map(p => ({ p, age: p.deatYear - p.birtYear }));
    const longest = lifespans.slice().sort((a, b) => b.age - a.age)[0];

    // Generation completeness ALWAYS calculated from user's personalized Home person (state.homeId)
    const anc = buildAncestors(state.homeId, 12);
    const genSlots = new Map();
    for (const n of anc.nodes) {
      if (n.gen === 0) continue;
      if (!genSlots.has(n.gen)) genSlots.set(n.gen, new Set());
      genSlots.get(n.gen).add(n.slot);
    }
    const maxGenFound = Math.max(6, ...[...genSlots.keys(), 0]);
    const homeName = indis[state.homeId] ? indis[state.homeId].name : '';
    const homeFirst = homeName.split(' ')[0] || 'hem';
    document.getElementById('stats-sub').textContent = useHome
      ? `Beräknad utifrån ditt valda hem (${homeName}) — ${totalP} släktingar & anor i din gren.`
      : `Visar hela databasen (${totalP} personer) — antavlans täckning utgår från ditt hem (${homeName}).`;

    let genRows = '';
    for (let g = 1; g <= maxGenFound; g++) {
      const cap = Math.pow(2, g);
      const found = genSlots.has(g) ? genSlots.get(g).size : 0;
      const pct = Math.round((found / cap) * 100);
      genRows += `<div class="bar-row">
        <div class="bar-lbl">Gen ${g}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(pct, found ? 2 : 0)}%"></div></div>
        <div class="bar-val">${found} / ${cap} (${pct}%)</div>
      </div>`;
    }

    // Lifespan per generation backwards from user's Home person (state.homeId)
    const genPeople = new Map();
    for (const n of anc.nodes) {
      if (n.gen === 0) continue;
      if (!genPeople.has(n.gen)) genPeople.set(n.gen, new Set());
      genPeople.get(n.gen).add(n.id);
    }
    const genNames = { 1: 'Gen 1 (Föräldrar)', 2: 'Gen 2 (Far-/morför.)' };
    let centRows = '';
    for (let g = 1; g <= maxGenFound; g++) {
      const ids = genPeople.has(g) ? [...genPeople.get(g)] : [];
      const arr = ids.map(id => indis[id])
        .filter(p => p && p.birtYear && p.deatYear && p.deatYear >= p.birtYear && (p.deatYear - p.birtYear) <= 110)
        .map(p => p.deatYear - p.birtYear)
        .sort((a, b) => a - b);
      if (!arr.length) continue;
      const avg = Math.round(arr.reduce((s, v) => s + v, 0) / arr.length);
      const med = arr[Math.floor(arr.length / 2)];
      const lbl = genNames[g] || `Gen ${g}`;
      centRows += `<div class="bar-row">
        <div class="bar-lbl" title="${esc(lbl)}">${esc(lbl)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, Math.round(avg / 95 * 100))}%"></div></div>
        <div class="bar-val">${avg} år <span style="opacity:.7">(n=${arr.length})</span></div>
      </div>`;
      centRows += `<div style="font-size:0.6875rem;color:var(--ink-muted);margin:-4px 0 8px 125px;">Median: ${med} år · Span: ${arr[0]}–${arr[arr.length - 1]} år</div>`;
    }
    if (!centRows) {
      centRows = '<div style="font-size:0.7813rem;color:var(--ink-muted);padding:8px 0;">Inga avlidna anor med både födelse- och dödsår registrerade i dessa generationer ännu.</div>';
    }

    // Top first names (female & male)
    const fNames = new Map(), mNames = new Map();
    vis.forEach(p => {
      const first = (p.givn || p.name || '').trim().split(/\s+/)[0].replace(/[().,?]/g, '');
      if (!first || first.length < 2) return;
      const map = p.sex === 'F' ? fNames : (p.sex === 'M' ? mNames : null);
      if (map) map.set(first, (map.get(first) || 0) + 1);
    });
    const topF = [...fNames.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv')).slice(0, 15);
    const topM = [...mNames.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv')).slice(0, 15);
    const maxF = topF[0] ? topF[0][1] : 1;
    const maxM = topM[0] ? topM[0][1] : 1;

    // Grouped Occupations breakdown (normalizes similar titles & ignores non-occupation Holger notes)
    const OCCU_GROUPS = [
      { key: 'torpare',  lbl: 'Torpare & backstuga',   icon: '🏡', col: '#6E7F5E', colDk: '#93B07C', re: /torpar|backstug|inhyses/i },
      { key: 'bonde',    lbl: 'Bonde & hemmansägare',  icon: '🌾', col: '#8F6A3A', colDk: '#D4A566', re: /bonde|hemmans|rusthåll|åbo|arrendator|jordbrukare|brukare/i },
      { key: 'soldat',   lbl: 'Indelt soldat & militär', icon: '⚔', col: '#3B5C82', colDk: '#83B2E3', re: /soldat|livgren|lifgr|dragon|corpral|korpral|klarinett/i },
      { key: 'jordarb',  lbl: 'Dräng, piga & jordbruksarbete', icon: '🪵', col: '#7A6855', colDk: '#BFA78E', re: /dräng|rättare|piga|jordbruksarb|daglön|ängvakt|dikning|\barbetaren\b/i },
      { key: 'bruk',     lbl: 'Bruk, verkstad & hantverk', icon: '⚒', col: '#9B5B3B', colDk: '#DE9670', re: /masmäst|hyttdräng|halldräng|bruksarb|verkstad|rörmok|sömmersk|snick|smed|banvakt|järnväg/i },
      { key: 'kontor',   lbl: 'Kontor, teknik & IT',   icon: '💼', col: '#4E5D73', colDk: '#92A8C9', re: /ingenjör|sekreterare|assistent|kontorist|dataoperatör/i },
      { key: 'vard',     lbl: 'Vård & omsorg',         icon: '🩺', col: '#3C7A75', colDk: '#78C4BE', re: /barnmorsk|underskötersk|sjukvård|sjuksköt/i },
      { key: 'hushall',  lbl: 'Hushåll & hem',         icon: '🏠', col: '#8D5B6E', colDk: '#CFA0B3', re: /hemmafru|\bfru\b|hushållersk|hemmadotter/i },
      { key: 'kyrka',    lbl: 'Kyrka & förtroendeuppdrag', icon: '⚖', col: '#67568C', colDk: '#B5A3DE', re: /nämndeman|kyrkvärd|kyrkoväkt|klockare|sexman/i }
    ];
    const isJunkOccu = s => !s || /^(döpt|begravd|mormor|farfar|\(?\d+\s*barn)/i.test(s.trim());
    const occuBuckets = new Map(OCCU_GROUPS.map(g => [g.key, { ...g, people: [] }]));
    const occuOther = { key: 'other', lbl: 'Övriga yrken', icon: '•', col: '#777268', colDk: '#A69F91', people: [] };
    let occuPeopleCount = 0;
    vis.forEach(p => {
      const raw = (p.occu || '').trim();
      if (isJunkOccu(raw)) return;
      occuPeopleCount++;
      let matchedAny = false;
      for (const g of OCCU_GROUPS) {
        if (g.re.test(raw)) {
          // Avoid counting bruk/verkstad workers as generic jordarb just because of "dräng"
          if (g.key === 'jordarb' && /hyttdräng|halldräng|bruksarb|verkstad/i.test(raw) && !/rättare|statardräng|jordbruksarb|daglön/i.test(raw)) continue;
          occuBuckets.get(g.key).people.push({ p, raw });
          matchedAny = true;
        }
      }
      if (!matchedAny) occuOther.people.push({ p, raw });
    });
    const occuList = [...occuBuckets.values(), ...(occuOther.people.length ? [occuOther] : [])]
      .filter(g => g.people.length > 0)
      .sort((a, b) => b.people.length - a.people.length);
    const maxOcc = occuList[0] ? occuList[0].people.length : 1;
    const occuRows = occuList.map(g => `
      <div class="occu-row js-occu-toggle" data-okey="${esc(g.key)}" title="${esc(g.lbl)} – klicka för att visa personerna">
        <div class="occu-row-top">
          <span class="occu-row-lbl">${g.icon} ${esc(g.lbl)}</span>
          <span class="occu-row-val">${g.people.length} pers ▾</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round(g.people.length / maxOcc * 100)}%;background:${isDark() ? g.colDk : g.col}"></div></div>
      </div>
      <div class="occu-detail" id="occu-det-${esc(g.key)}">
        ${g.people.map(({ p, raw }) => `<div class="occu-person" data-pid="${esc(p.id)}"><strong>${esc(p.name)}</strong><span title="${esc(raw)}">${esc(raw)}</span></div>`).join('')}
      </div>
    `).join('');

    // Largest families (top 15 with >= 3 children)
    const bigFams = activeFams.map(fm => {
      const kids = (fm.chil || []).filter(cid => indis[cid] && isVisible(indis[cid]));
      const h = fm.husb && indis[fm.husb] ? indis[fm.husb] : null;
      const w = fm.wife && indis[fm.wife] ? indis[fm.wife] : null;
      const yrs = kids.map(cid => indis[cid].birtYear).filter(Boolean).sort((a, b) => a - b);
      const span = yrs.length >= 2 ? `${yrs[0]}–${yrs[yrs.length - 1]}` : (yrs.length === 1 ? String(yrs[0]) : '');
      return { fm, count: kids.length, h, w, span };
    }).filter(x => x.count >= 3 && (x.h || x.w)).sort((a, b) => b.count - a.count || a.span.localeCompare(b.span)).slice(0, 15);

    box.innerHTML = `
      <div class="filter-bar" style="margin-bottom:16px;">
        <button class="pill pill-btn ${useHome ? 'active' : ''}" data-sscope="home">🏠 Utifrån ditt hem: ${esc(homeFirst)} (${homeScope.people.length})</button>
        <button class="pill pill-btn ${!useHome ? 'active' : ''}" data-sscope="all">🌳 Hela databasen (${allVis.length})</button>
      </div>
      <div class="stat-kpis">
        <div class="kpi-card"><div class="kpi-lbl">${useHome ? 'Personer i din gren' : 'Personer i databasen'}</div><div class="kpi-val">${totalP}</div><div class="kpi-sub">${verifiedP.length} verifierade · ${activeFams.length} familjer</div></div>
        <div class="kpi-card"><div class="kpi-lbl">Källbilder &amp; foton</div><div class="kpi-val">${uniqueImgs.size}</div><div class="kpi-sub">${uniqueReps.size} kopplade rapporter</div></div>
        <div class="kpi-card" style="cursor:pointer;" id="kpi-oldest"><div class="kpi-lbl">Äldsta kända födelseår</div><div class="kpi-val">${oldest ? oldest.birtYear : '—'}</div><div class="kpi-sub">${oldest ? esc(oldest.name) : ''}</div></div>
        <div class="kpi-card" style="cursor:pointer;" id="kpi-longest"><div class="kpi-lbl">Längsta livslängd</div><div class="kpi-val">${longest ? longest.age + ' år' : '—'}</div><div class="kpi-sub">${longest ? esc(longest.p.name) + ' (' + lifespan(longest.p) + ')' : ''}</div></div>
      </div>
      <div class="stat-grid">
        <div class="stat-card">
          <h2>Antavla – täckning per generation</h2>
          <p class="stat-card-sub">Hur många anor vi hittat bakåt från ditt hem (${esc(homeName)}).</p>
          <div class="stat-card-body">${genRows}</div>
        </div>
        <div class="stat-card stat-fill">
          <h2>Vanligaste kvinnonamnen</h2>
          <p class="stat-card-sub">Topp ${topF.length} förnamn — klicka på ett namn för att söka alla bärare i trädet.</p>
          <div class="stat-card-body-wrap"><div class="stat-card-body">${topF.map(([nm, cnt]) => `<div class="bar-row click js-stat-search" data-q="${esc(nm)}"><div class="bar-lbl">${esc(nm)}</div><div class="bar-track"><div class="bar-fill" style="width:${Math.round(cnt / maxF * 100)}%;background:#A85D4E"></div></div><div class="bar-val">${cnt} st</div></div>`).join('')}</div></div>
        </div>
        <div class="stat-card stat-fill">
          <h2>Vanligaste mansnamnen</h2>
          <p class="stat-card-sub">Topp ${topM.length} förnamn — klicka på ett namn för att söka alla bärare i trädet.</p>
          <div class="stat-card-body-wrap"><div class="stat-card-body">${topM.map(([nm, cnt]) => `<div class="bar-row click js-stat-search" data-q="${esc(nm)}"><div class="bar-lbl">${esc(nm)}</div><div class="bar-track"><div class="bar-fill" style="width:${Math.round(cnt / maxM * 100)}%;background:#4B6B8A"></div></div><div class="bar-val">${cnt} st</div></div>`).join('')}</div></div>
        </div>
        <div class="stat-card">
          <h2>Medellivslängd per generation</h2>
          <p class="stat-card-sub">Baserat på direkta anor bakåt från ditt hem (${esc(homeName)}) med både födelse- och dödsår.</p>
          <div class="stat-card-body">${centRows}</div>
        </div>
        <div class="stat-card">
          <h2>Vanligaste yrkena i släkten</h2>
          <p class="stat-card-sub">Snarlika titlar sammanslagna (${occuPeopleCount} personer med registrerat yrke). Klicka på en rad för att se personerna.</p>
          <div class="stat-card-body">${occuRows}</div>
        </div>
        <div class="stat-card stat-fill">
          <h2>Barnrikaste familjerna</h2>
          <p class="stat-card-sub">Topp ${bigFams.length} barnrikaste föräldraparen med flest registrerade barn.</p>
          <div class="stat-card-body-wrap"><div class="stat-card-body">${bigFams.map(x => {
            const lbl = [x.h ? x.h.name : 'Okänd far', x.w ? x.w.name : 'Okänd mor'].join(' & ');
            const pid = x.h ? x.h.id : x.w.id;
            return `<div class="stat-list-item" data-pid="${esc(pid)}"><span>${esc(lbl)}${x.span ? ` <span style="color:var(--ink-muted);font-size:0.6875rem;">(${esc(x.span)})</span>` : ''}</span><strong>${x.count} barn</strong></div>`;
          }).join('')}</div></div>
        </div>
      </div>
    `;
    box.querySelectorAll('[data-sscope]').forEach(b => b.addEventListener('click', () => {
      state.statsScope = b.dataset.sscope;
      renderStats();
    }));
    if (oldest) document.getElementById('kpi-oldest').addEventListener('click', () => openPerson(oldest.id));
    if (longest) document.getElementById('kpi-longest').addEventListener('click', () => openPerson(longest.p.id));
    box.querySelectorAll('.js-stat-search').forEach(el => el.addEventListener('click', () => openSearch(el.dataset.q)));
    box.querySelectorAll('.js-occu-toggle').forEach(el => el.addEventListener('click', () => {
      const det = document.getElementById('occu-det-' + el.dataset.okey);
      if (det) det.classList.toggle('open');
    }));
    box.querySelectorAll('.occu-person[data-pid]').forEach(el => el.addEventListener('click', () => openPerson(el.dataset.pid)));
    box.querySelectorAll('.stat-list-item[data-pid]').forEach(el => el.addEventListener('click', () => openPerson(el.dataset.pid)));
  }

  // Shareable Direct Links (URL Hash Routing: #I333, #karta, #livsresa/I333, #statistik, #tidslinje, #galleri, #rapport/...)
  const VIEW_TO_HASH = { tree: '', timeline: 'tidslinje', places: 'karta', gallery: 'galleri', stats: 'statistik' };
  const HASH_TO_VIEW = {
    trad: 'tree', tree: 'tree',
    tidslinje: 'timeline', timeline: 'timeline',
    karta: 'places', platser: 'places', places: 'places',
    galleri: 'gallery', gallery: 'gallery',
    statistik: 'stats', stats: 'stats'
  };
  let isApplyingHash = false;
  let activeReportFile = null;

  function cleanPersonSlug(id) {
    return String(id || '').replace(/@/g, '');
  }
  function resolvePersonIdFromSlug(raw) {
    if (!raw) return null;
    const cleaned = raw.trim().replace(/^person[-/]/i, '').replace(/^@|@$/g, '').toUpperCase();
    if (!/^I\d+$/.test(cleaned)) return null;
    const full = '@' + cleaned + '@';
    return indis[full] ? full : null;
  }
  function computeCurrentHash() {
    if (activeReportFile && reportModal && reportModal.classList.contains('open')) {
      return 'rapport/' + encodeURI(activeReportFile);
    }
    if (state.view === 'places' && state.journeyPersonId) {
      return 'livsresa/' + cleanPersonSlug(state.journeyPersonId);
    }
    if (state.selectedId && drawer && drawer.classList.contains('open')) {
      const slug = cleanPersonSlug(state.selectedId);
      if (state.view === 'tree') return slug;
      return (VIEW_TO_HASH[state.view] || state.view) + '/' + slug;
    }
    return VIEW_TO_HASH[state.view] || '';
  }
  function syncUrlHash(replace) {
    if (isApplyingHash) return;
    const next = computeCurrentHash();
    let cur = '';
    try { cur = decodeURI((window.location.hash || '').replace(/^#/, '')); }
    catch { cur = (window.location.hash || '').replace(/^#/, ''); }
    if (cur === next) return;
    try {
      const target = next ? '#' + next : (window.location.pathname + window.location.search);
      if (replace) history.replaceState(null, '', target);
      else history.pushState(null, '', target);
    } catch {
      window.location.hash = next;
    }
  }
  function applyUrlHash(isInitial) {
    let raw = '';
    try { raw = decodeURI((window.location.hash || '').replace(/^#/, '')).trim(); }
    catch { raw = (window.location.hash || '').replace(/^#/, '').trim(); }
    isApplyingHash = true;
    try {
      if (!raw) {
        if (reportModal.classList.contains('open')) closeReportModal();
        if (drawer.classList.contains('open')) closeDrawer();
        if (state.view !== 'tree') switchView('tree');
        else if (isInitial) renderTree(true);
        return;
      }
      if (/^rapport\//i.test(raw)) {
        const file = raw.replace(/^rapport\//i, '');
        if (isInitial) renderTree(true);
        if (reportTexts[file]) openReportModal(file, file.split('/').pop());
        return;
      }
      if (reportModal.classList.contains('open')) closeReportModal();

      const directPid = resolvePersonIdFromSlug(raw);
      if (directPid) {
        if (isInitial) renderTree(true);
        focusPersonFromSearch(directPid);
        return;
      }

      const parts = raw.split('/');
      const head = parts[0].toLowerCase();
      if (head === 'livsresa' && parts[1]) {
        const jPid = resolvePersonIdFromSlug(parts[1]);
        if (jPid) {
          if (isInitial) renderTree(true);
          openPersonJourney(jPid);
          return;
        }
      }

      const mappedView = HASH_TO_VIEW[head];
      if (mappedView) {
        if (mappedView === 'places') {
          state.journeyPersonId = null;
          state.selectedJourneyStep = null;
        }
        if (isInitial) renderTree(true);
        if (state.view !== mappedView) switchView(mappedView);
        const subPid = parts[1] ? resolvePersonIdFromSlug(parts[1]) : null;
        if (subPid) openPerson(subPid);
        else if (drawer.classList.contains('open')) closeDrawer();
        return;
      }

      if (isInitial) renderTree(true);
    } finally {
      isApplyingHash = false;
    }
  }

  // View Switching & Controls
  function switchView(v) {
    state.view = v;
    document.body.dataset.view = v;
    document.querySelectorAll('.view-layer').forEach(x => x.classList.toggle('active', x.id === 'view-' + v));
    document.querySelectorAll('#mode-bar .pill-btn').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    document.getElementById('tree-controls').style.display = v === 'tree' ? 'flex' : 'none';
    syncNextStepsVisibility();
    if (v === 'timeline') renderTimeline();
    if (v === 'places') renderPlaces();
    if (v === 'gallery') renderGallery();
    if (v === 'stats') renderStats();
    if (v === 'tree') fitView();
    syncUrlHash();
  }

  document.querySelectorAll('#mode-bar .pill-btn').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
  document.getElementById('gen-select').addEventListener('change', e => {
    state.maxGen = e.target.value === 'all' ? 99 : parseInt(e.target.value, 10);
    renderTree(true);
  });
  document.getElementById('layout-select').addEventListener('change', e => { state.layout = e.target.value; renderTree(true); });

  let lastWinW = window.innerWidth, lastWinH = window.innerHeight;
  window.addEventListener('resize', () => {
    const nw = window.innerWidth, nh = window.innerHeight;
    const widthChanged = Math.abs(nw - lastWinW) > 12;
    const activeTag = (document.activeElement && document.activeElement.tagName) || '';
    const bigHeightChanged = Math.abs(nh - lastWinH) > 140 && activeTag !== 'INPUT' && !searchWrap.classList.contains('open');
    lastWinW = nw; lastWinH = nh;
    if (state.view === 'tree' && (widthChanged || bigHeightChanged)) fitView();
    if (state.view === 'places' && osmMap) osmMap.invalidateSize();
  });

  const aiNewCount = Object.values(indis).filter(p => p.origin === 'ai_new').length;
  const extLeadCount = Object.values(indis).filter(p => p.origin === 'ext_lead').length;
  const mediaPersonCount = Object.values(indis).filter(p => p.media && p.media.length > 0).length;
  const reportPersonCount = Object.values(indis).filter(p => p.reports && p.reports.length > 0).length;
  const todoPersonCount = Object.values(indis).filter(p => hasOpenTodo(p.id)).length;

  // Dynamically discover all tags present in GEDCOM
  const tagCounts = new Map();
  for (const p of Object.values(indis)) {
    for (const t of (p.tags || [])) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  }
  const preferredTagOrder = Object.keys(TAG_META);
  const allTagNames = [...tagCounts.keys()].sort((a, b) => {
    const ia = preferredTagOrder.indexOf(a), ib = preferredTagOrder.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'sv');
  });

  // Populate dynamic search chips
  const searchChipsEl = document.getElementById('search-chips');
  searchChipsEl.innerHTML = [
    `<button class="search-chip active" data-preset="">Alla</button>`,
    `<button class="search-chip" data-preset="@ai">✦ Nya AI-fynd (${aiNewCount})</button>`,
    `<button class="search-chip" data-preset="@lead">? Ledtrådar (${extLeadCount})</button>`,
    ...(reportPersonCount ? [`<button class="search-chip" data-preset="@rapport">📄 Har rapport (${reportPersonCount})</button>`] : []),
    ...(todoPersonCount ? [`<button class="search-chip" data-preset="@todo">📋 Öppen TODO (${todoPersonCount})</button>`] : []),
    ...allTagNames.map(t => `<button class="search-chip" data-preset="#${esc(t)}">${tagMeta(t).icon} ${esc(t)} (${tagCounts.get(t)})</button>`)
  ].join('');
  searchChipsEl.querySelectorAll('.search-chip').forEach(ch => ch.addEventListener('click', () => {
    searchInput.value = ch.dataset.preset;
    syncSearchState();
    renderSearch(searchInput.value);
    searchInput.focus();
  }));

  // Populate dynamic tag checkboxes in Filter menu
  const fltTagList = document.getElementById('flt-tag-list');
  fltTagList.innerHTML = allTagNames.map(t =>
    `<label class="fm-opt"><input type="checkbox" data-tag="${esc(t)}" /><span>${tagMeta(t).icon} ${esc(t)}</span><span class="fm-cnt">${tagCounts.get(t)}</span></label>`
  ).join('');
  const tagCheckboxes = [...fltTagList.querySelectorAll('input[data-tag]')];

  document.getElementById('cnt-ai').textContent = aiNewCount;
  document.getElementById('cnt-hl-ai').textContent = aiNewCount;
  document.getElementById('cnt-lead').textContent = extLeadCount;
  document.getElementById('cnt-media').textContent = mediaPersonCount;
  document.getElementById('cnt-report').textContent = reportPersonCount;
  const cntTodo = document.getElementById('cnt-todo');
  if (cntTodo) cntTodo.textContent = todoPersonCount;
  const fltTodoRow = document.getElementById('flt-todo-row');
  if (fltTodoRow && !todoPersonCount) fltTodoRow.style.display = 'none';

  const filterTrigger = document.getElementById('filter-trigger');
  const filterMenu = document.getElementById('filter-menu');
  const filterCountBadge = document.getElementById('filter-count');
  const fltAi = document.getElementById('flt-ai');
  const fltHlAi = document.getElementById('flt-hl-ai');
  const fltLead = document.getElementById('flt-lead');
  const fltTodo = document.getElementById('flt-todo');
  const fltMedia = document.getElementById('flt-media');
  const fltReport = document.getElementById('flt-report');

  function syncFilterUI() {
    fltAi.checked = state.showAiNew;
    fltHlAi.checked = state.highlightAiNew;
    fltLead.checked = state.showExternalLeads;
    if (fltTodo) fltTodo.checked = state.highlightTodos;
    fltMedia.checked = state.highlightMedia;
    fltReport.checked = state.highlightReports;
    tagCheckboxes.forEach(cb => { cb.checked = state.highlightTags.has(cb.dataset.tag); });
    const activeChanges = (!state.showAiNew ? 1 : 0) + (!state.showExternalLeads ? 1 : 0)
      + (state.highlightAiNew ? 1 : 0) + state.highlightTags.size + (state.highlightTodos ? 1 : 0) + (state.highlightMedia ? 1 : 0) + (state.highlightReports ? 1 : 0);
    filterCountBadge.style.display = activeChanges > 0 ? 'inline-flex' : 'none';
    filterCountBadge.textContent = activeChanges > 0 ? String(activeChanges) : '';
  }
  function applyFilters() {
    syncFilterUI();
    if (state.view === 'tree') renderTree(false);
    else if (state.view === 'timeline') renderTimeline();
    else if (state.view === 'places') renderPlaces();
    if (state.selectedId && drawer.classList.contains('open')) openPerson(state.selectedId);
  }

  const settingsTrigger = document.getElementById('settings-trigger');
  const settingsMenu = document.getElementById('settings-menu');

  function setFilterMenuOpen(open) {
    filterMenu.classList.toggle('open', open);
    filterMenu.setAttribute('aria-hidden', String(!open));
    filterTrigger.setAttribute('aria-expanded', String(open));
    if (open && settingsMenu) setSettingsMenuOpen(false);
  }
  function setSettingsMenuOpen(open) {
    if (!settingsMenu || !settingsTrigger) return;
    settingsMenu.classList.toggle('open', open);
    settingsMenu.setAttribute('aria-hidden', String(!open));
    settingsTrigger.setAttribute('aria-expanded', String(open));
    if (open) {
      filterMenu.classList.remove('open');
      filterMenu.setAttribute('aria-hidden', 'true');
      filterTrigger.setAttribute('aria-expanded', 'false');
    }
  }

  filterTrigger.addEventListener('click', e => {
    e.stopPropagation();
    setFilterMenuOpen(!filterMenu.classList.contains('open'));
  });
  filterMenu.addEventListener('click', e => e.stopPropagation());
  if (settingsTrigger && settingsMenu) {
    settingsTrigger.addEventListener('click', e => {
      e.stopPropagation();
      setSettingsMenuOpen(!settingsMenu.classList.contains('open'));
    });
    settingsMenu.addEventListener('click', e => e.stopPropagation());
  }
  document.addEventListener('click', () => {
    if (filterMenu.classList.contains('open')) setFilterMenuOpen(false);
    if (settingsMenu && settingsMenu.classList.contains('open')) setSettingsMenuOpen(false);
  });
  // Escape layering: runs on document BEFORE web/chat.js (script order in web/index.html)
  // and BEFORE the window listener above. Full order:
  //   lightbox → open menu (Settings/Filter) → expanded chat → open chat
  //   → report modal → search → mobile Next Steps → drawer.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (lbModal.classList.contains('open')) {
      e.preventDefault();
      if (lbState.editingIdx !== null) { closeTagEditor(); return; }
      if (lbState.tagMode) {
        lbState.tagMode = false;
        renderLbTagOverlay();
        renderLbSide();
        return;
      }
      closeLightbox();
      return;
    }
    if (settingsMenu && settingsMenu.classList.contains('open')) { setSettingsMenuOpen(false); e.preventDefault(); return; }
    if (filterMenu.classList.contains('open')) { setFilterMenuOpen(false); e.preventDefault(); }
  });
  fltAi.addEventListener('change', () => { state.showAiNew = fltAi.checked; applyFilters(); });
  fltHlAi.addEventListener('change', () => { state.highlightAiNew = fltHlAi.checked; applyFilters(); });
  fltLead.addEventListener('change', () => { state.showExternalLeads = fltLead.checked; applyFilters(); });
  if (fltTodo) fltTodo.addEventListener('change', () => { state.highlightTodos = fltTodo.checked; applyFilters(); });
  fltMedia.addEventListener('change', () => { state.highlightMedia = fltMedia.checked; applyFilters(); });
  fltReport.addEventListener('change', () => { state.highlightReports = fltReport.checked; applyFilters(); });
  tagCheckboxes.forEach(cb => cb.addEventListener('change', () => {
    if (cb.checked) state.highlightTags.add(cb.dataset.tag);
    else state.highlightTags.delete(cb.dataset.tag);
    applyFilters();
  }));
  document.getElementById('flt-reset').addEventListener('click', () => {
    state.showAiNew = true;
    state.showExternalLeads = true;
    state.highlightAiNew = false;
    state.highlightTags.clear();
    state.highlightTodos = false;
    state.highlightMedia = false;
    state.highlightReports = false;
    applyFilters();
  });

  // Settings: Theme (system / light / dark) + UI font size (sm / md / lg / xl)
  const mqDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const themeSegBtns = Array.from(document.querySelectorAll('#theme-seg [data-theme-pref]'));
  const fontSizeSegBtns = Array.from(document.querySelectorAll('#font-size-seg [data-font-size-pref]'));
  const fontSizeValEl = document.getElementById('font-size-val');
  const FONT_SIZE_LABELS = { sm: '90 %', md: '100 %', lg: '115 %', xl: '130 %' };

  function getSavedTheme() {
    try {
      const v = localStorage.getItem('slakttrad_theme');
      return (v === 'light' || v === 'dark') ? v : null;
    } catch { return null; }
  }
  function setSavedTheme(val) {
    try { if (val === 'light' || val === 'dark') localStorage.setItem('slakttrad_theme', val); else localStorage.removeItem('slakttrad_theme'); } catch {}
  }
  function syncThemeSeg(pref) {
    themeSegBtns.forEach(btn => {
      const active = btn.dataset.themePref === pref;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
  function applyTheme(theme, rerender) {
    document.documentElement.dataset.theme = theme;
    syncThemeSeg(getSavedTheme() || 'system');
    if (rerender) {
      if (state.view === 'tree') renderTree(false);
      if (state.selectedId && drawer.classList.contains('open')) openPerson(state.selectedId);
    }
  }
  const initialTheme = getSavedTheme() || (mqDark && mqDark.matches ? 'dark' : 'light');
  applyTheme(initialTheme, false);
  if (mqDark && mqDark.addEventListener) {
    mqDark.addEventListener('change', e => {
      if (!getSavedTheme()) applyTheme(e.matches ? 'dark' : 'light', true);
    });
  }
  themeSegBtns.forEach(btn => btn.addEventListener('click', () => {
    const pref = btn.dataset.themePref;
    if (pref === 'system') {
      setSavedTheme(null);
      applyTheme(mqDark && mqDark.matches ? 'dark' : 'light', true);
    } else if (pref === 'light' || pref === 'dark') {
      setSavedTheme(pref);
      applyTheme(pref, true);
    }
  }));

  function getSavedFontSize() {
    try {
      const v = localStorage.getItem('slakttrad_font_size');
      return FONT_SIZE_LABELS[v] ? v : 'md';
    } catch { return 'md'; }
  }
  function setSavedFontSize(val) {
    try { if (val && val !== 'md' && FONT_SIZE_LABELS[val]) localStorage.setItem('slakttrad_font_size', val); else localStorage.removeItem('slakttrad_font_size'); } catch {}
  }
  function applyFontSize(pref) {
    const valid = FONT_SIZE_LABELS[pref] ? pref : 'md';
    document.documentElement.dataset.fontSize = valid;
    if (fontSizeValEl) fontSizeValEl.textContent = FONT_SIZE_LABELS[valid];
    fontSizeSegBtns.forEach(btn => {
      const active = btn.dataset.fontSizePref === valid;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
  applyFontSize(getSavedFontSize());
  fontSizeSegBtns.forEach(btn => btn.addEventListener('click', () => {
    const pref = btn.dataset.fontSizePref;
    setSavedFontSize(pref);
    applyFontSize(pref);
  }));

  const settingsResetBtn = document.getElementById('settings-reset');
  if (settingsResetBtn) {
    settingsResetBtn.addEventListener('click', () => {
      setSavedTheme(null);
      applyTheme(mqDark && mqDark.matches ? 'dark' : 'light', true);
      setSavedFontSize('md');
      applyFontSize('md');
    });
  }

  document.body.dataset.view = state.view;
  if (meta.title) document.title = meta.title;
  const tlSubEl = document.getElementById('timeline-sub');
  if (tlSubEl && meta.timelineSubtitle) tlSubEl.textContent = meta.timelineSubtitle;
  const galSubEl = document.getElementById('gallery-sub');
  if (galSubEl && meta.gallerySubtitle) galSubEl.textContent = meta.gallerySubtitle;
  const updatedStampEl = document.getElementById('updated-stamp');
  if (updatedStampEl && TREE_DATA.meta && TREE_DATA.meta.updatedAt) {
    updatedStampEl.textContent = `Senast uppdaterad ${TREE_DATA.meta.updatedAt}`;
    updatedStampEl.title = `Trädet synkades ${TREE_DATA.meta.updatedAt} (svensk tid) från gedcom/Slakttrad_sammanfogat.ged`;
  }
  renderNextSteps();
  syncNextStepsVisibility();
  syncFilterUI();
  window.addEventListener('hashchange', () => applyUrlHash(false));
  window.addEventListener('popstate', () => applyUrlHash(false));
  applyUrlHash(true);
  window.SLAKTTRAD_APP = {
    getData: () => TREE_DATA,
    getHomeId: () => state.homeId,
    openPerson: (id) => { const pid = resolvePersonIdFromSlug(id); if (pid) openPerson(pid); },
    focusPerson: (id) => { const pid = resolvePersonIdFromSlug(id); if (pid) focusPersonFromSearch(pid); }
  };
})();
