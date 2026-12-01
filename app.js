/* Undercover — web app (PWA) sans dépendance.
 * Un seul appareil qu'on se passe entre joueurs.
 */
(() => {
  "use strict";

  // ---------- Stockage ----------
  const KEYS = {
    settings: "uc.settings.v1",
    custom: "uc.customLibraries.v1",
    used: "uc.usedPairs.v1",
    game: "uc.game.v1",
    session: "uc.session.v1",
  };
  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota / navigation privée */ }
    },
    del(key) { try { localStorage.removeItem(key); } catch {} },
  };

  const DEFAULT_SETTINGS = {
    players: [],
    undercovers: 1,
    whites: 0,
    selected: null, // clés "theme/sous-genre" cochées (null = valeur par défaut au premier lancement)
    scores: {},
  };

  const state = {
    screen: "setup",
    settings: { ...DEFAULT_SETTINGS, ...store.get(KEYS.settings, {}) },
    custom: store.get(KEYS.custom, []),
    game: store.get(KEYS.game, null),
    editing: null, // bibliothèque en cours d'édition
    expanded: {},  // thèmes dépliés dans le sélecteur
    ui: {},        // état temporaire d'écran
  };
  if (state.game) state.screen = state.game.phase;

  const saveSettings = () => store.set(KEYS.settings, state.settings);
  const saveCustom = () => store.set(KEYS.custom, state.custom);
  const saveGame = () => (state.game ? store.set(KEYS.game, state.game) : store.del(KEYS.game));

  // ---------- Utilitaires ----------
  const $app = document.getElementById("app");
  const $modal = document.getElementById("modal-root");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const normalize = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
  const AVATARS = ["🦊", "🐼", "🐸", "🐙", "🦁", "🐯", "🐨", "🐵", "🦄", "🐲", "🐧", "🦉", "🐺", "🐻", "🐰", "🐮", "🐷", "🐔", "🦖", "🐳"];
  const avatarFor = (name) => {
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return AVATARS[h % AVATARS.length];
  };
  const ROLE_LABEL = { civil: "Civil", undercover: "Undercover", white: "Mr. White" };
  const POINTS = { civil: 2, undercover: 10, white: 6 };

  function toast(msg) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  function vibrate(ms = 15) { try { navigator.vibrate && navigator.vibrate(ms); } catch {} }

  // ---------- Bibliothèques ----------
  // Une bibliothèque = { id, name, emoji, subgenres: [{ name, pairs }] }.
  // Chaque sous-genre reçoit une clé stable "idTheme/slug" utilisée pour la sélection.
  function normLib(l, builtin) {
    const seen = new Set();
    const subgenres = (l.subgenres || []).map((sg) => {
      const slug = normalize(sg.name) || "sg";
      let k = slug, i = 2;
      while (seen.has(k)) k = slug + i++;
      seen.add(k);
      return { ...sg, key: `${l.id}/${k}` };
    });
    return { ...l, builtin, subgenres, pairCount: subgenres.reduce((n, sg) => n + sg.pairs.length, 0) };
  }
  const allLibraries = () => [
    ...window.BUILTIN_LIBRARIES.map((l) => normLib(l, true)),
    ...state.custom.map((l) => normLib(l, false)),
  ];
  const libById = (id) => allLibraries().find((l) => l.id === id);
  const selectedSet = () => new Set(state.settings.selected || []);
  function selectedSubs() {
    const sel = selectedSet();
    const out = [];
    allLibraries().forEach((lib) => lib.subgenres.forEach((sg) => { if (sel.has(sg.key)) out.push({ lib, sg }); }));
    return out;
  }
  // Libellés lisibles de la sélection : "🍥 Animés" ou "🍥 Animés (Naruto, One Piece)".
  function selectionLabels() {
    const sel = selectedSet();
    return allLibraries().map((lib) => {
      const on = lib.subgenres.filter((sg) => sel.has(sg.key));
      if (!on.length) return null;
      return on.length === lib.subgenres.length ? `${lib.emoji} ${lib.name}` : `${lib.emoji} ${lib.name} (${on.map((sg) => sg.name).join(", ")})`;
    }).filter(Boolean);
  }
  function selectLib(lib, on) {
    const sel = selectedSet();
    lib.subgenres.forEach((sg) => (on ? sel.add(sg.key) : sel.delete(sg.key)));
    state.settings.selected = [...sel];
  }

  // Texte d'édition : une ligne [Sous-genre] puis ses paires "mot / mot".
  function parseLibraryText(text) {
    const subs = [];
    const errors = [];   // lignes illisibles
    const orphans = [];  // paires sans sous-genre au-dessus
    let cur = null;
    text.split(/\r?\n/).forEach((line, i) => {
      const t = line.trim();
      if (!t || t.startsWith("#")) return;
      const h = t.match(/^\[(.*)\]$/);
      if (h) {
        const name = h[1].trim().slice(0, 40);
        if (!name) { errors.push(i + 1); cur = null; return; }
        cur = subs.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!cur) { cur = { name, pairs: [] }; subs.push(cur); }
        return;
      }
      const m = t.match(/^(.+?)\s*[\/;|\t]\s*(.+)$/);
      if (!m || !m[1].trim() || !m[2].trim()) { errors.push(i + 1); return; }
      if (!cur) { orphans.push(i + 1); return; }
      cur.pairs.push([m[1].trim().slice(0, 60), m[2].trim().slice(0, 60)]);
    });
    const empty = subs.filter((x) => !x.pairs.length).map((x) => x.name);
    return { subgenres: subs.filter((x) => x.pairs.length), errors, orphans, empty };
  }
  const libraryToText = (subgenres) =>
    subgenres.map((sg) => `[${sg.name}]\n` + sg.pairs.map(([a, b]) => `${a} / ${b}`).join("\n")).join("\n\n");
  const exportable = (lib) => ({ name: lib.name, emoji: lib.emoji, subgenres: lib.subgenres.map(({ name, pairs }) => ({ name, pairs })) });

  function cleanPairs(list) {
    return Array.isArray(list)
      ? list
          .filter((p) => Array.isArray(p) && p.length >= 2 && String(p[0]).trim() && String(p[1]).trim())
          .map((p) => [String(p[0]).trim().slice(0, 60), String(p[1]).trim().slice(0, 60)])
      : [];
  }
  function sanitizeLibrary(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = String(raw.name || "").trim().slice(0, 40);
    let subgenres = Array.isArray(raw.subgenres)
      ? raw.subgenres
          .filter((sg) => sg && typeof sg === "object")
          .map((sg) => ({ name: String(sg.name || "").trim().slice(0, 40) || "Divers", pairs: cleanPairs(sg.pairs) }))
          .filter((sg) => sg.pairs.length)
      : [];
    // Ancien format (sans sous-genres) : tout va dans « Divers ».
    if (!subgenres.length && Array.isArray(raw.pairs)) {
      const pairs = cleanPairs(raw.pairs);
      if (pairs.length) subgenres = [{ name: "Divers", pairs }];
    }
    if (!name || !subgenres.length) return null;
    return { id: "c-" + uid(), name, emoji: String(raw.emoji || "📚").slice(0, 4), subgenres };
  }

  // Encodage pour lien de partage (#import=...)
  const b64encode = (str) => btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const b64decode = (str) => decodeURIComponent(escape(atob(str.replace(/-/g, "+").replace(/_/g, "/"))));

  function shareLink(lib) {
    const payload = b64encode(JSON.stringify(exportable(lib)));
    return `${location.origin}${location.pathname}#import=${payload}`;
  }

  // ---------- Logique de jeu ----------
  function roleCounts() {
    const n = state.settings.players.length;
    const { undercovers, whites } = state.settings;
    return { n, undercovers, whites, civils: n - undercovers - whites };
  }

  function setupProblems() {
    const { n, undercovers, whites, civils } = roleCounts();
    const problems = [];
    if (n < 3) problems.push("Il faut au moins 3 joueurs.");
    if (undercovers + whites < 1) problems.push("Il faut au moins 1 imposteur.");
    if (n >= 3 && civils <= undercovers + whites) problems.push("Il faut plus de civils que d'imposteurs.");
    if (!selectedSubs().length) problems.push("Choisis au moins un thème.");
    else if (!candidatePairs().length) problems.push("Tous les mots de ces thèmes ont été écartés : choisis d'autres thèmes ou arrête la séance.");
    return problems;
  }

  // ---------- Séance : mots écartés (« je ne connais pas ce mot ») ----------
  // Les paires écartées ne sont plus proposées jusqu'à l'arrêt de la séance,
  // ou automatiquement si aucune partie n'est lancée pendant 1 h.
  const SESSION_TTL = 60 * 60 * 1000;
  function getSession() {
    const sess = store.get(KEYS.session, null);
    if (!sess || !Array.isArray(sess.excluded) || Date.now() - sess.last > SESSION_TTL) {
      if (sess) store.del(KEYS.session);
      return { excluded: [], last: 0 };
    }
    return sess;
  }
  function touchSession() {
    const sess = getSession();
    if (sess.excluded.length) { sess.last = Date.now(); store.set(KEYS.session, sess); }
  }
  function excludePair(key) {
    const sess = getSession();
    if (!sess.excluded.includes(key)) sess.excluded.push(key);
    sess.last = Date.now();
    store.set(KEYS.session, sess);
  }
  const stopSession = () => store.del(KEYS.session);

  function sessionCard() {
    const sess = getSession();
    const n = sess.excluded.length;
    if (!n) return "";
    const mins = Math.max(1, Math.ceil((sess.last + SESSION_TTL - Date.now()) / 60000));
    const words = sess.excluded.map((k) => k.split("|").slice(1).join(" / "));
    return `
      <section class="card session-card">
        <div class="card-head">
          <h3>🚫 ${n} mot${n > 1 ? "s" : ""} écarté${n > 1 ? "s" : ""}</h3>
          <button class="btn-ghost small" style="padding:6px 10px" data-a="stop-session">Arrêter la séance</button>
        </div>
        <p class="muted small">Ces mots ne seront plus proposés pendant cette séance. Ils reviendront si tu arrêtes la séance, ou si aucune partie n'est lancée pendant 1 h (encore ${mins} min).</p>
        <details class="small"><summary class="muted">Voir les mots écartés</summary><p class="muted">${words.map(esc).join(" · ")}</p></details>
      </section>`;
  }

  function candidatePairs() {
    const excluded = new Set(getSession().excluded);
    const all = [];
    selectedSubs().forEach(({ lib, sg }) => sg.pairs.forEach((p) => {
      const key = `${lib.id}|${p[0]}|${p[1]}`;
      if (!excluded.has(key)) all.push({ label: `${lib.emoji} ${lib.name} · ${sg.name}`, pair: p, key });
    }));
    return all;
  }

  // Renvoie null si toutes les paires des thèmes choisis ont été écartées.
  function pickPair() {
    const all = candidatePairs();
    if (!all.length) return null;
    let used = new Set(store.get(KEYS.used, []));
    let fresh = all.filter((x) => !used.has(x.key));
    if (!fresh.length) { used = new Set(); fresh = all; }
    const choice = fresh[Math.floor(Math.random() * fresh.length)];
    used.add(choice.key);
    store.set(KEYS.used, [...used].slice(-500));
    return choice;
  }

  function startGame() {
    const { n, undercovers, whites } = roleCounts();
    const pick = pickPair();
    if (!pick) { toast("Plus aucun mot disponible dans ces thèmes"); return; }
    touchSession();
    const { label, pair, key } = pick;
    const [civilWord, underWord] = Math.random() < 0.5 ? pair : [pair[1], pair[0]];
    const roles = shuffle([
      ...Array(undercovers).fill("undercover"),
      ...Array(whites).fill("white"),
      ...Array(n - undercovers - whites).fill("civil"),
    ]);
    const players = state.settings.players.map((name, i) => ({
      name,
      role: roles[i],
      word: roles[i] === "civil" ? civilWord : roles[i] === "undercover" ? underWord : null,
      alive: true,
      seen: false,
    }));
    // Le premier à parler ne doit pas être Mr. White.
    const candidates = players.map((p, i) => i).filter((i) => players[i].role !== "white");
    const starter = candidates[Math.floor(Math.random() * candidates.length)];
    state.game = {
      phase: "reveal",
      players,
      civilWord,
      underWord,
      libName: label,
      pairKey: key,
      starter,
      round: 1,
      eliminated: null,
      winner: null,
      log: [],
    };
    saveGame();
    go("reveal");
  }

  // Un joueur ne connaît pas son mot : on écarte la paire et on en tire une autre (mêmes rôles).
  function rerollLocal(index) {
    const g = state.game;
    if (g.pairKey) excludePair(g.pairKey);
    const pick = pickPair();
    if (!pick) { toast("Plus aucun autre mot disponible dans ces thèmes"); return false; }
    const [civilWord, underWord] = Math.random() < 0.5 ? pick.pair : [pick.pair[1], pick.pair[0]];
    Object.assign(g, { civilWord, underWord, libName: pick.label, pairKey: pick.key, rerolled: (g.rerolled || 0) + 1 });
    g.players.forEach((p) => {
      p.word = p.role === "civil" ? civilWord : p.role === "undercover" ? underWord : null;
      p.seen = false;
    });
    saveGame();
    return true;
  }

  function speakingOrder() {
    const g = state.game;
    const n = g.players.length;
    const order = [];
    for (let k = 0; k < n; k++) {
      const i = (g.starter + k) % n;
      if (g.players[i].alive) order.push(i);
    }
    // Si le premier vivant est Mr. White, on le décale.
    if (order.length > 1 && g.players[order[0]].role === "white") order.push(order.shift());
    return order;
  }

  function checkWinner() {
    const alive = state.game.players.filter((p) => p.alive);
    const civils = alive.filter((p) => p.role === "civil").length;
    const impostors = alive.length - civils;
    if (impostors === 0) return "civil";
    if (civils <= 1) return "impostors";
    return null;
  }

  function finishGame(winner) {
    const g = state.game;
    g.winner = winner;
    g.phase = "end";
    const scores = state.settings.scores;
    g.players.forEach((p) => {
      let won = false;
      if (winner === "civil") won = p.role === "civil";
      else if (winner === "impostors") won = p.role !== "civil";
      else if (winner === "white") won = p.role === "white";
      if (won) scores[p.name] = (scores[p.name] || 0) + POINTS[p.role];
    });
    saveSettings();
    saveGame();
    go("end");
  }

  function eliminate(index) {
    const g = state.game;
    const p = g.players[index];
    p.alive = false;
    g.eliminated = index;
    g.log.push({ round: g.round, name: p.name, role: p.role });
    g.phase = p.role === "white" ? "whiteGuess" : "eliminated";
    saveGame();
    vibrate(40);
    go(g.phase);
  }

  function afterElimination() {
    const w = checkWinner();
    if (w) return finishGame(w);
    const g = state.game;
    g.round += 1;
    g.phase = "play";
    g.eliminated = null;
    saveGame();
    go("play");
  }

  // ---------- Navigation ----------
  function go(screen, ui = {}) {
    state.screen = screen;
    state.ui = ui;
    closeModal();
    render();
    window.scrollTo(0, 0);
  }

  // ---------- Modale ----------
  function openModal(html, onAction) {
    $modal.innerHTML = `<div class="modal-backdrop" data-backdrop><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
    state.modalHandler = onAction;
    const first = $modal.querySelector("input, textarea, button");
    if (first && first.tagName !== "BUTTON") setTimeout(() => first.focus(), 50);
  }
  function closeModal() { $modal.innerHTML = ""; state.modalHandler = null; }
  function confirmModal({ title, text = "", ok = "Confirmer", danger = false }) {
    return new Promise((resolve) => {
      openModal(
        `<h2>${esc(title)}</h2>${text ? `<p class="muted">${text}</p>` : ""}
         <div class="row">
           <button data-m="no" class="btn-ghost">Annuler</button>
           <button data-m="yes" class="${danger ? "btn-danger" : "btn-primary"}">${esc(ok)}</button>
         </div>`,
        (act) => { closeModal(); resolve(act === "yes"); }
      );
    });
  }

  $modal.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-m]");
    if (btn && state.modalHandler) return state.modalHandler(btn.dataset.m, btn);
    if (e.target.matches("[data-backdrop]") && state.modalHandler) state.modalHandler("no");
  });

  // ---------- Écrans ----------
  const screens = {};

  // Sélecteur de thèmes : thème entier (tout / partiel / rien) + sous-genres dépliables.
  function themePicker() {
    const sel = selectedSet();
    return `
      <p class="muted small">Touche un thème pour le prendre en entier, ou ▾ pour choisir des sous-genres précis.</p>
      <div class="theme-list">
        ${allLibraries().map((lib) => {
          const on = lib.subgenres.filter((sg) => sel.has(sg.key)).length;
          const all = on === lib.subgenres.length;
          const pressed = all ? "true" : on ? "mixed" : "false";
          const open = !!state.expanded[lib.id];
          return `
          <div class="theme-item ${on ? "on" : ""}">
            <div class="theme-head">
              <button class="theme-toggle" data-a="toggle-lib" data-id="${esc(lib.id)}" aria-pressed="${pressed}">
                <span class="emoji">${esc(lib.emoji)}</span>
                <span class="info">
                  <b>${esc(lib.name)}${lib.builtin ? "" : ` <span class="badge">perso</span>`}</b>
                  <span class="count">${all ? "Thème entier" : on ? `${on} sous-genre${on > 1 ? "s" : ""} sur ${lib.subgenres.length}` : `${lib.subgenres.length} sous-genres`} · ${lib.pairCount} paires</span>
                </span>
                <span class="check" aria-hidden="true">${all ? "✓" : on ? "–" : ""}</span>
              </button>
              <button class="icon-btn expand" data-a="expand-lib" data-id="${esc(lib.id)}" aria-expanded="${open}" aria-label="Sous-genres de ${esc(lib.name)}">${open ? "▴" : "▾"}</button>
            </div>
            ${open ? `
            <div class="sub-chips">
              ${lib.subgenres.map((sg) => `
                <button class="sub-chip" data-a="toggle-sub" data-id="${esc(sg.key)}" aria-pressed="${sel.has(sg.key)}">
                  ${esc(sg.name)} <span class="n">${sg.pairs.length}</span>
                </button>`).join("")}
            </div>` : ""}
          </div>`;
        }).join("")}
      </div>`;
  }

  screens.setup = () => {
    const s = state.settings;
    const { n, civils } = roleCounts();
    const problems = setupProblems();
    const maxImpostors = Math.max(0, Math.ceil(n / 2) - 1);
    const scoreEntries = Object.entries(s.scores).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    return `
      <header class="topbar">
        <div class="logo grow">Undercover</div>
        <button class="icon-btn" data-a="rules" aria-label="Règles">❓</button>
      </header>

      <button class="online-cta" data-a="online-home">
        <span class="emoji">🌐</span>
        <span class="grow"><b>Jouer en ligne</b><br><span class="muted small">Chacun sur son téléphone, avec un code de salon</span></span>
        <span aria-hidden="true">›</span>
      </button>
      <h2 style="margin-top:4px">Sur un seul téléphone</h2>

      <section class="card">
        <div class="card-head"><h3>Joueurs (${n})</h3>
          ${n ? `<button class="btn-ghost small" style="padding:6px 10px" data-a="shuffle-players">🔀 Mélanger</button>` : ""}
        </div>
        <form class="row" data-form="add-player" autocomplete="off">
          <input type="text" name="name" placeholder="Prénom du joueur" maxlength="20" enterkeyhint="done" aria-label="Prénom du joueur" />
          <button class="icon-btn btn-secondary" type="submit" aria-label="Ajouter">＋</button>
        </form>
        <div class="player-list">
          ${s.players.map((p, i) => `
            <div class="player-item">
              <span>${avatarFor(p)}</span>
              <span class="name">${esc(p)}</span>
              <button class="icon-btn" data-a="player-up" data-i="${i}" aria-label="Monter" ${i === 0 ? "disabled" : ""}>↑</button>
              <button class="icon-btn" data-a="player-del" data-i="${i}" aria-label="Retirer ${esc(p)}">✕</button>
            </div>`).join("")}
          ${!n ? `<p class="muted small">Ajoute au moins 3 joueurs. Les noms sont gardés pour la prochaine fois.</p>` : ""}
        </div>
      </section>

      <section class="card">
        <h3>Rôles</h3>
        <div class="stepper">
          <div class="label"><b>Undercover</b><br><span class="muted small">Ont un mot proche</span></div>
          <div class="ctrl">
            <button class="icon-btn" data-a="dec" data-k="undercovers" ${s.undercovers <= 0 ? "disabled" : ""} aria-label="Moins d'undercovers">−</button>
            <span class="val">${s.undercovers}</span>
            <button class="icon-btn" data-a="inc" data-k="undercovers" ${s.undercovers + s.whites >= maxImpostors ? "disabled" : ""} aria-label="Plus d'undercovers">+</button>
          </div>
        </div>
        <div class="stepper">
          <div class="label"><b>Mr. White</b><br><span class="muted small">N'a aucun mot</span></div>
          <div class="ctrl">
            <button class="icon-btn" data-a="dec" data-k="whites" ${s.whites <= 0 ? "disabled" : ""} aria-label="Moins de Mr. White">−</button>
            <span class="val">${s.whites}</span>
            <button class="icon-btn" data-a="inc" data-k="whites" ${s.undercovers + s.whites >= maxImpostors ? "disabled" : ""} aria-label="Plus de Mr. White">+</button>
          </div>
        </div>
        <div class="role-summary">
          <span class="pill civil">👤 ${Math.max(0, civils)} civil${civils > 1 ? "s" : ""}</span>
          <span class="pill under">🕵️ ${s.undercovers} undercover</span>
          ${s.whites ? `<span class="pill white">👻 ${s.whites} Mr. White</span>` : ""}
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <h3>Thèmes</h3>
          <button class="btn-ghost small" style="padding:6px 10px" data-a="libraries">✏️ Gérer</button>
        </div>
        ${themePicker()}
        <button class="btn-ghost" data-a="new-lib">➕ Créer un thème</button>
      </section>

      ${scoreEntries.length ? `
      <section class="card">
        <div class="card-head"><h3>Scores</h3><button class="btn-ghost small" style="padding:6px 10px" data-a="reset-scores">Remettre à zéro</button></div>
        <div class="score-list">${scoreEntries.map(([name, v]) => `<div class="score-row"><span>${avatarFor(name)} ${esc(name)}</span><b>${v} pts</b></div>`).join("")}</div>
      </section>` : ""}

      ${sessionCard()}

      <div class="sticky-bottom">
        ${problems.length ? `<p class="muted small center" style="margin-bottom:8px">${esc(problems[0])}</p>` : ""}
        <button class="btn-primary btn-block btn-big" data-a="start" ${problems.length ? "disabled" : ""}>Lancer la partie</button>
      </div>
    `;
  };

  screens.rules = () => `
    <header class="topbar">
      <button class="icon-btn" data-a="home" aria-label="Retour">←</button>
      <h2>Règles</h2>
    </header>
    <section class="card rules">
      <h3>Le principe</h3>
      <p>Les <b>civils</b> reçoivent tous le même mot. Les <b>undercovers</b> reçoivent un mot proche, mais différent — et ne savent pas qu'ils sont undercover. <b>Mr. White</b> ne reçoit aucun mot et doit bluffer.</p>
    </section>
    <section class="card rules">
      <h3>Déroulement</h3>
      <ol>
        <li>Chacun regarde son mot en secret, puis passe le téléphone.</li>
        <li>À tour de rôle, chaque joueur dit <b>un mot ou une courte phrase</b> qui décrit son mot, sans le dire.</li>
        <li>Après le tour, on débat, puis on vote pour éliminer un joueur.</li>
        <li>Le rôle du joueur éliminé est révélé. On recommence jusqu'à la victoire d'un camp.</li>
      </ol>
    </section>
    <section class="card rules">
      <h3>Victoire</h3>
      <ul>
        <li><b>Civils</b> : éliminer tous les undercovers et Mr. White. (+${POINTS.civil} pts)</li>
        <li><b>Imposteurs</b> : survivre jusqu'à ce qu'il ne reste qu'un seul civil. (Undercover +${POINTS.undercover}, Mr. White +${POINTS.white})</li>
        <li><b>Mr. White</b> : s'il est éliminé, il peut deviner le mot des civils. S'il trouve, il gagne seul !</li>
      </ul>
    </section>
    <section class="card rules">
      <h3>Installer l'app</h3>
      <ul>
        <li><b>iPhone / iPad</b> : dans Safari, bouton Partager → « Sur l'écran d'accueil ».</li>
        <li><b>Android</b> : dans Chrome, menu ⋮ → « Installer l'application ».</li>
        <li><b>PC / Mac</b> : dans Chrome ou Edge, icône d'installation dans la barre d'adresse.</li>
      </ul>
      <p class="muted small">Une fois installée, l'app fonctionne aussi hors-ligne.</p>
    </section>
  `;

  screens.libraries = () => {
    const libs = allLibraries();
    return `
      <header class="topbar">
        <button class="icon-btn" data-a="home" aria-label="Retour">←</button>
        <h2>Thèmes</h2>
      </header>
      <div class="row">
        <button class="btn-primary" data-a="new-lib">➕ Nouveau thème</button>
        <button class="btn-ghost" data-a="import-lib">📥 Importer</button>
      </div>
      <section class="card">
        <h3>Mes thèmes</h3>
        ${state.custom.length ? "" : `<p class="muted small">Aucun thème perso pour l'instant. Crée-en un, ou duplique un thème existant pour le modifier.</p>`}
        ${libs.filter((l) => !l.builtin).map(libRow).join("")}
      </section>
      <section class="card">
        <h3>Thèmes inclus</h3>
        ${libs.filter((l) => l.builtin).map(libRow).join("")}
      </section>
    `;
  };

  function libRow(l) {
    return `
      <div class="lib-row">
        <span class="emoji">${esc(l.emoji)}</span>
        <div class="info"><b>${esc(l.name)}</b><span class="muted small">${l.subgenres.length} sous-genre${l.subgenres.length > 1 ? "s" : ""} · ${l.pairCount} paires</span></div>
        ${l.builtin
          ? `<button class="icon-btn" data-a="dup-lib" data-id="${esc(l.id)}" aria-label="Dupliquer ${esc(l.name)}" title="Dupliquer pour modifier">⧉</button>`
          : `<button class="icon-btn" data-a="share-lib" data-id="${esc(l.id)}" aria-label="Partager ${esc(l.name)}" title="Partager">🔗</button>
             <button class="icon-btn" data-a="edit-lib" data-id="${esc(l.id)}" aria-label="Modifier ${esc(l.name)}" title="Modifier">✏️</button>`}
      </div>`;
  }

  screens.editLib = () => {
    const l = state.editing;
    return `
      <header class="topbar">
        <button class="icon-btn" data-a="libraries" aria-label="Retour">←</button>
        <h2>${l.isNew ? "Nouveau thème" : "Modifier le thème"}</h2>
      </header>
      <form class="card" data-form="save-lib" autocomplete="off">
        <div class="row">
          <input type="text" name="emoji" value="${esc(l.emoji)}" maxlength="4" aria-label="Emoji" style="flex:0 0 64px;text-align:center;font-size:1.4rem" />
          <input type="text" name="name" value="${esc(l.name)}" placeholder="Nom du thème (ex : Super-héros)" maxlength="40" aria-label="Nom du thème" required />
        </div>
        <label for="pairs-input"><b>Sous-genres et paires de mots</b><br>
          <span class="muted small">Chaque paire doit être rangée dans un sous-genre. Écris le nom du sous-genre entre crochets, puis ses paires en dessous, une par ligne, séparées par <code>/</code>. Les deux mots d'une paire doivent être proches.</span>
        </label>
        <pre class="example small">[Marvel]
Iron Man / Captain America
Thor / Loki

[DC]
Batman / Superman
Joker / Harley Quinn</pre>
        <textarea id="pairs-input" name="pairs" placeholder="[Nom du sous-genre]&#10;Mot 1 / Mot 2">${esc(libraryToText(l.subgenres))}</textarea>
        <button class="btn-ghost" type="button" data-a="add-sub">➕ Ajouter un sous-genre</button>
        <p class="small" data-pair-count></p>
        <button class="btn-primary btn-block" type="submit">Enregistrer</button>
        ${l.isNew ? "" : `<button class="btn-danger btn-block" type="button" data-a="delete-lib">Supprimer ce thème</button>`}
      </form>
    `;
  };

  screens.reveal = () => {
    const g = state.game;
    const allSeen = g.players.every((p) => p.seen);
    return `
      <header class="topbar">
        <h2 class="grow">Distribution</h2>
        <button class="icon-btn" data-a="quit" aria-label="Quitter la partie">✕</button>
      </header>
      <p class="muted">Chaque joueur touche son nom, regarde son mot en secret, puis passe le téléphone au suivant.</p>
      ${g.rerolled ? `<div class="banner">🔄 Le mot a été changé : tout le monde doit revoir son mot.</div>` : ""}
      <div class="reveal-grid">
        ${g.players.map((p, i) => `
          <button class="reveal-card ${p.seen ? "done" : ""}" data-a="peek" data-i="${i}" ${p.seen ? "disabled" : ""}>
            <span class="avatar">${avatarFor(p.name)}</span>
            <b>${esc(p.name)}</b>
          </button>`).join("")}
      </div>
      <div class="sticky-bottom">
        <button class="btn-primary btn-block btn-big" data-a="begin" ${allSeen ? "" : "disabled"}>
          ${allSeen ? "Tout le monde est prêt !" : `${g.players.filter((p) => p.seen).length} / ${g.players.length} ont vu leur mot`}
        </button>
      </div>
    `;
  };

  screens.secret = () => {
    const g = state.game;
    const p = g.players[state.ui.index];
    const back = state.ui.back || "reveal";
    if (!state.ui.shown) {
      return `
        <div class="secret card">
          <div class="big-emoji">${avatarFor(p.name)}</div>
          <h2>Passe le téléphone à<br><span style="font-size:2rem">${esc(p.name)}</span></h2>
          <p class="muted">Vérifie que personne d'autre ne regarde l'écran.</p>
          <button class="btn-primary btn-big btn-block" data-a="show-word">👀 Voir mon mot</button>
          <button class="btn-ghost btn-block" data-a="${back}">Ce n'est pas moi</button>
        </div>`;
    }
    return `
      <div class="secret card">
        <p class="muted">${esc(p.name)}, ${p.role === "white" ? "tu es…" : "ton mot est :"}</p>
        ${p.role === "white"
          ? `<div class="white-title">👻 Mr. White</div>
             <p class="muted">Tu n'as pas de mot. Écoute les autres et fais semblant ! Si tu es éliminé, tu pourras tenter de deviner le mot des civils.</p>`
          : `<div class="word">${esc(p.word)}</div>
             <p class="muted small">Tu ne sais pas si tu es civil ou undercover…</p>`}
        <button class="btn-secondary btn-big btn-block" data-a="hide-word">C'est mémorisé, je cache</button>
        ${p.role !== "white" && back === "reveal"
          ? `<button class="btn-ghost btn-block" data-a="unknown-word">🤔 Je ne connais pas ce mot</button>` : ""}
      </div>`;
  };

  screens.play = () => {
    const g = state.game;
    const order = speakingOrder();
    const dead = g.players.map((p, i) => i).filter((i) => !g.players[i].alive);
    return `
      <header class="topbar">
        <h2 class="grow">Tour ${g.round}</h2>
        <button class="icon-btn" data-a="see-again" aria-label="Revoir mon mot" title="Revoir mon mot">👁️</button>
        <button class="icon-btn" data-a="quit" aria-label="Quitter la partie">✕</button>
      </header>
      <section class="card">
        <p><b>1.</b> Chacun décrit son mot à tour de rôle, dans cet ordre.<br><b>2.</b> Débattez, puis votez : touchez <b>Éliminer</b> sur le joueur désigné.</p>
      </section>
      <div class="play-list">
        ${order.map((i, k) => {
          const p = g.players[i];
          return `
          <div class="play-item">
            <span class="order">${k + 1}</span>
            <span>${avatarFor(p.name)}</span>
            <span class="name">${esc(p.name)} ${k === 0 ? `<span class="first">commence</span>` : ""}</span>
            <button class="btn-danger btn-vote" data-a="vote" data-i="${i}">Éliminer</button>
          </div>`;
        }).join("")}
      </div>
      ${dead.length ? `
        <h3 class="muted">Éliminés</h3>
        <div class="play-list">
          ${dead.map((i) => {
            const p = g.players[i];
            return `<div class="play-item dead"><span>${avatarFor(p.name)}</span><span class="name">${esc(p.name)}</span><span class="role-tag ${p.role}">${ROLE_LABEL[p.role]}</span></div>`;
          }).join("")}
        </div>` : ""}
    `;
  };

  screens.eliminated = () => {
    const g = state.game;
    const p = g.players[g.eliminated];
    const isCivil = p.role === "civil";
    return `
      <div class="secret card">
        <div class="big-emoji">${isCivil ? "😬" : "🎯"}</div>
        <div class="result-title">${esc(p.name)} est éliminé·e</div>
        <span class="role-tag ${p.role}" style="font-size:1rem;padding:6px 14px">${ROLE_LABEL[p.role]}</span>
        <p class="muted">${isCivil ? "Oups, c'était un civil…" : "Bien vu, c'était un imposteur !"}</p>
        <button class="btn-primary btn-big btn-block" data-a="continue">Continuer</button>
      </div>`;
  };

  screens.whiteGuess = () => {
    const g = state.game;
    const p = g.players[g.eliminated];
    return `
      <div class="secret card">
        <div class="big-emoji">👻</div>
        <div class="result-title">${esc(p.name)} était Mr. White !</div>
        <p class="muted">Dernière chance : devine le mot des civils pour gagner seul.</p>
        <form class="row" data-form="white-guess" autocomplete="off" style="width:100%">
          <input type="text" name="guess" placeholder="Le mot des civils…" aria-label="Proposition de Mr. White" autocapitalize="off" />
        </form>
        <button class="btn-primary btn-big btn-block" data-a="submit-guess">Valider</button>
        <button class="btn-ghost btn-block" data-a="skip-guess">Pas d'idée</button>
      </div>`;
  };

  screens.end = () => {
    const g = state.game;
    const titles = {
      civil: ["🎉", "Les civils gagnent !"],
      impostors: ["🕵️", "Les imposteurs gagnent !"],
      white: ["👻", "Mr. White gagne !"],
    };
    const [emoji, title] = titles[g.winner];
    const scores = state.settings.scores;
    return `
      <div class="big-emoji">${emoji}</div>
      <div class="result-title">${title}</div>
      <section class="card">
        <div class="words-reveal">
          <div><span class="muted small">Mot des civils</span><b>${esc(g.civilWord)}</b></div>
          <div><span class="muted small">Mot undercover</span><b>${esc(g.underWord)}</b></div>
        </div>
        <p class="muted small center">Thème : ${esc(g.libName)}</p>
      </section>
      <section class="card">
        <h3>Rôles</h3>
        <div class="play-list">
          ${g.players.map((p) => `
            <div class="play-item ${p.alive ? "" : "dead"}">
              <span>${avatarFor(p.name)}</span>
              <span class="name">${esc(p.name)}</span>
              <span class="role-tag ${p.role}">${ROLE_LABEL[p.role]}</span>
              <b class="small" style="min-width:52px;text-align:right">${scores[p.name] || 0} pts</b>
            </div>`).join("")}
        </div>
      </section>
      <div class="sticky-bottom" style="display:flex;flex-direction:column;gap:10px">
        <button class="btn-primary btn-big btn-block" data-a="replay">🔁 Rejouer</button>
        <button class="btn-ghost btn-block" data-a="end-home">Retour à l'accueil</button>
      </div>
    `;
  };

  function render() {
    const fn = screens[state.screen] || screens.setup;
    // Conserve la saisie en cours quand l'écran est redessiné (utile en ligne : mises à jour en direct).
    const active = document.activeElement;
    const keep = active && $app.contains(active) && active.name && /^(INPUT|TEXTAREA)$/.test(active.tagName)
      ? { name: active.name, value: active.value, start: active.selectionStart, end: active.selectionEnd }
      : null;
    $app.innerHTML = fn();
    if (keep) {
      const el = $app.querySelector(`[name="${keep.name}"]`);
      if (el) {
        el.value = keep.value;
        el.focus();
        try { el.setSelectionRange(keep.start, keep.end); } catch {}
      }
    }
    if (state.screen === "editLib") updatePairCount();
  }

  function updatePairCount() {
    const ta = $app.querySelector("textarea[name=pairs]");
    const out = $app.querySelector("[data-pair-count]");
    if (!ta || !out) return;
    const { subgenres, errors, orphans, empty } = parseLibraryText(ta.value);
    const n = subgenres.reduce((k, sg) => k + sg.pairs.length, 0);
    const lines = (arr) => arr.slice(0, 5).join(", ") + (arr.length > 5 ? "…" : "");
    const parts = [`<span class="muted">${subgenres.length} sous-genre${subgenres.length > 1 ? "s" : ""} · ${n} paire${n > 1 ? "s" : ""}</span>`];
    if (orphans.length) parts.push(`<span style="color:var(--danger)">⚠️ Paire${orphans.length > 1 ? "s" : ""} sans sous-genre (ligne${orphans.length > 1 ? "s" : ""} ${lines(orphans)}) : ajoute une ligne <code>[Nom du sous-genre]</code> au-dessus.</span>`);
    if (errors.length) parts.push(`<span style="color:var(--warn)">Ligne${errors.length > 1 ? "s" : ""} ignorée${errors.length > 1 ? "s" : ""} : ${lines(errors)}</span>`);
    if (empty.length) parts.push(`<span style="color:var(--warn)">Sous-genre${empty.length > 1 ? "s" : ""} vide${empty.length > 1 ? "s" : ""} : ${empty.map(esc).join(", ")}</span>`);
    out.innerHTML = parts.join("<br>");
  }

  // Après tout changement de réglage (le mode en ligne s'y abonne pour synchroniser le salon).
  function settingsChanged() {
    saveSettings();
    if (window.UC && window.UC.onSettingsChange) window.UC.onSettingsChange();
    render();
  }

  // ---------- Actions ----------
  const actions = {
    home: () => go("setup"),
    rules: () => go("rules"),
    libraries: () => go("libraries"),

    "player-del": (el) => {
      state.settings.players.splice(+el.dataset.i, 1);
      clampRoles();
      saveSettings(); render();
    },
    "player-up": (el) => {
      const i = +el.dataset.i, p = state.settings.players;
      [p[i - 1], p[i]] = [p[i], p[i - 1]];
      saveSettings(); render();
    },
    "shuffle-players": () => {
      state.settings.players = shuffle(state.settings.players);
      saveSettings(); render();
    },
    inc: (el) => { state.settings[el.dataset.k]++; saveSettings(); render(); },
    dec: (el) => { state.settings[el.dataset.k] = Math.max(0, state.settings[el.dataset.k] - 1); saveSettings(); render(); },
    "toggle-lib": (el) => {
      const lib = libById(el.dataset.id);
      const sel = selectedSet();
      selectLib(lib, !lib.subgenres.every((sg) => sel.has(sg.key)));
      settingsChanged();
    },
    "toggle-sub": (el) => {
      const sel = selectedSet(), k = el.dataset.id;
      sel.has(k) ? sel.delete(k) : sel.add(k);
      state.settings.selected = [...sel];
      settingsChanged();
    },
    "add-sub": () => {
      const ta = $app.querySelector("textarea[name=pairs]");
      const label = "[Nouveau sous-genre]";
      ta.value = ta.value.replace(/\s*$/, "") + (ta.value.trim() ? "\n\n" : "") + label + "\n";
      ta.focus();
      const start = ta.value.lastIndexOf(label) + 1;
      ta.setSelectionRange(start, start + label.length - 2); // sélectionne « Nouveau sous-genre » pour le renommer
      updatePairCount();
    },
    "expand-lib": (el) => {
      state.expanded[el.dataset.id] = !state.expanded[el.dataset.id];
      render();
    },
    "reset-scores": async () => {
      if (await confirmModal({ title: "Remettre les scores à zéro ?", ok: "Réinitialiser", danger: true })) {
        state.settings.scores = {}; saveSettings(); render();
      }
    },
    start: () => { if (!setupProblems().length) startGame(); },

    // Bibliothèques
    "new-lib": () => { state.editing = { isNew: true, id: null, name: "", emoji: "📚", subgenres: [] }; go("editLib"); },
    "edit-lib": (el) => {
      const l = state.custom.find((x) => x.id === el.dataset.id);
      if (!l) return;
      state.editing = { id: l.id, name: l.name, emoji: l.emoji, subgenres: l.subgenres.map((sg) => ({ name: sg.name, pairs: sg.pairs.map((p) => p.slice()) })), isNew: false };
      go("editLib");
    },
    "dup-lib": (el) => {
      const l = libById(el.dataset.id);
      state.editing = { isNew: true, id: null, name: `${l.name} (perso)`, emoji: l.emoji, subgenres: l.subgenres.map((sg) => ({ name: sg.name, pairs: sg.pairs.map((p) => p.slice()) })) };
      go("editLib");
    },
    "delete-lib": async () => {
      const l = state.editing;
      if (!(await confirmModal({ title: `Supprimer « ${l.name} » ?`, text: "Cette action est définitive.", ok: "Supprimer", danger: true }))) return;
      state.custom = state.custom.filter((x) => x.id !== l.id);
      state.settings.selected = (state.settings.selected || []).filter((k) => !k.startsWith(l.id + "/"));
      saveCustom(); saveSettings();
      toast("Thème supprimé");
      go("libraries");
    },
    "share-lib": (el) => {
      const l = libById(el.dataset.id);
      const link = shareLink(l);
      const json = JSON.stringify(exportable(l), null, 2);
      openModal(`
        <h2>Partager « ${esc(l.name)} »</h2>
        <p class="muted small">Envoie ce lien à tes amis : en l'ouvrant, ils pourront importer le thème dans leur app.</p>
        <input type="text" readonly value="${esc(link)}" aria-label="Lien de partage" onclick="this.select()" />
        <div class="row">
          ${navigator.share ? `<button data-m="native" class="btn-secondary">Partager…</button>` : ""}
          <button data-m="copy" class="btn-primary">Copier le lien</button>
        </div>
        <button data-m="download" class="btn-ghost">💾 Télécharger en fichier .json</button>
        <button data-m="no" class="btn-ghost">Fermer</button>
      `, async (act) => {
        if (act === "no") return closeModal();
        if (act === "copy") {
          try { await navigator.clipboard.writeText(link); toast("Lien copié !"); }
          catch { toast("Copie impossible, sélectionne le lien à la main"); }
        }
        if (act === "native") {
          try { await navigator.share({ title: `Thème Undercover : ${l.name}`, url: link }); } catch {}
        }
        if (act === "download") {
          const blob = new Blob([json], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `undercover-${normalize(l.name) || "theme"}.json`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }
      });
    },
    "import-lib": () => {
      openModal(`
        <h2>Importer un thème</h2>
        <p class="muted small">Colle un lien de partage ou le contenu d'un fichier .json, ou choisis un fichier.</p>
        <textarea data-import-text style="min-height:120px" placeholder="https://…#import=…"></textarea>
        <input type="file" accept=".json,application/json" data-import-file aria-label="Fichier .json" />
        <div class="row">
          <button data-m="no" class="btn-ghost">Annuler</button>
          <button data-m="go" class="btn-primary">Importer</button>
        </div>
      `, async (act) => {
        if (act === "no") return closeModal();
        const fileInput = $modal.querySelector("[data-import-file]");
        let text = $modal.querySelector("[data-import-text]").value.trim();
        if (fileInput.files[0]) text = await fileInput.files[0].text();
        const ok = importFromText(text);
        if (ok) { closeModal(); render(); }
      });
    },

    // Partie
    peek: (el) => go("secret", { index: +el.dataset.i, shown: false, back: "reveal" }),
    "show-word": () => { state.ui.shown = true; vibrate(); render(); },
    "unknown-word": async () => {
      const index = state.ui.index;
      const ok = await confirmModal({
        title: "Changer de mot ?",
        text: "Ce mot sera écarté pour la séance et un nouveau mot sera tiré. Tous les joueurs devront revoir leur mot (les rôles ne changent pas).",
        ok: "Changer de mot",
      });
      if (!ok || !rerollLocal(index)) return;
      toast("Nouveau mot ! Tout le monde devra revoir le sien.");
      go("secret", { index, shown: true, back: "reveal" });
    },
    "stop-session": async () => {
      const ok = await confirmModal({ title: "Arrêter la séance ?", text: "Les mots écartés pourront de nouveau être proposés.", ok: "Arrêter la séance" });
      if (!ok) return;
      stopSession();
      if (window.UC.onSettingsChange) window.UC.onSettingsChange();
      toast("Séance terminée : tous les mots sont de nouveau disponibles");
      render();
    },
    "hide-word": () => {
      const g = state.game;
      const back = state.ui.back || "reveal";
      if (back === "reveal") { g.players[state.ui.index].seen = true; saveGame(); }
      go(back);
    },
    begin: () => { state.game.phase = "play"; saveGame(); go("play"); },
    "see-again": () => {
      const g = state.game;
      openModal(`
        <h2>Revoir son mot</h2>
        <p class="muted small">Qui veut revoir son mot ?</p>
        <div class="player-list">
          ${g.players.map((p, i) => p.alive ? `<button data-m="p" data-i="${i}" class="btn-ghost" style="text-align:left">${avatarFor(p.name)} ${esc(p.name)}</button>` : "").join("")}
        </div>
        <button data-m="no" class="btn-ghost">Annuler</button>
      `, (act, btn) => {
        if (act === "p") go("secret", { index: +btn.dataset.i, shown: false, back: "play" });
        else closeModal();
      });
    },
    vote: async (el) => {
      const p = state.game.players[+el.dataset.i];
      if (await confirmModal({ title: `Éliminer ${p.name} ?`, text: "Son rôle sera révélé à tout le monde.", ok: "Éliminer", danger: true })) {
        eliminate(+el.dataset.i);
      }
    },
    continue: () => afterElimination(),
    "submit-guess": () => submitWhiteGuess(),
    "skip-guess": () => afterElimination(),
    quit: async () => {
      if (await confirmModal({ title: "Quitter la partie ?", text: "La partie en cours sera perdue.", ok: "Quitter", danger: true })) {
        state.game = null; saveGame(); go("setup");
      }
    },
    replay: () => { state.game = null; saveGame(); startGame(); },
    "end-home": () => { state.game = null; saveGame(); go("setup"); },
  };

  function clampRoles() {
    const n = state.settings.players.length;
    const max = Math.max(0, Math.ceil(n / 2) - 1);
    const s = state.settings;
    while (s.undercovers + s.whites > max && s.whites > 0) s.whites--;
    while (s.undercovers + s.whites > max && s.undercovers > 1) s.undercovers--;
  }

  function submitWhiteGuess() {
    const input = $app.querySelector("input[name=guess]");
    const guess = input ? input.value.trim() : "";
    if (!guess) return input && input.focus();
    const g = state.game;
    if (normalize(guess) === normalize(g.civilWord)) {
      toast("Incroyable, Mr. White a trouvé !");
      finishGame("white");
    } else {
      // Le mot n'est pas révélé (la partie peut continuer) : les civils, qui le connaissent, tranchent.
      confirmModal({
        title: `Mr. White propose « ${guess} »`,
        text: "Ce n'est pas exactement le mot. Civils : est-ce quand même votre mot (variante, faute de frappe) ?",
        ok: "Oui, c'est notre mot",
      }).then((accepted) => (accepted ? finishGame("white") : afterElimination()));
    }
  }

  function importFromText(text) {
    if (!text) { toast("Rien à importer"); return false; }
    let data = null;
    try {
      const m = text.match(/#import=([A-Za-z0-9_-]+)/);
      data = JSON.parse(m ? b64decode(m[1]) : text);
    } catch { toast("Format non reconnu"); return false; }
    const list = Array.isArray(data) ? data : [data];
    const libs = list.map(sanitizeLibrary).filter(Boolean);
    if (!libs.length) { toast("Aucun thème valide trouvé"); return false; }
    state.custom.push(...libs);
    libs.forEach((l) => selectLib(normLib(l, false), true));
    saveCustom(); saveSettings();
    toast(libs.length > 1 ? `${libs.length} thèmes importés` : `Thème « ${libs[0].name} » importé`);
    return true;
  }

  const forms = {}; // formulaires ajoutés par d'autres modules (ex. online.js)

  // ---------- Événements ----------
  $app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-a]");
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.a];
    if (fn) fn(el);
  });

  $app.addEventListener("input", (e) => {
    if (e.target.name === "pairs") updatePairCount();
  });

  $app.addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.target;
    const kind = form.dataset.form;
    if (forms[kind]) return forms[kind](form);
    if (kind === "add-player") {
      const name = form.name.value.trim().replace(/\s+/g, " ");
      if (!name) return;
      if (state.settings.players.some((p) => p.toLowerCase() === name.toLowerCase())) { toast("Ce nom est déjà pris"); return; }
      if (state.settings.players.length >= 20) { toast("20 joueurs maximum"); return; }
      state.settings.players.push(name);
      saveSettings(); render();
      const input = $app.querySelector("form[data-form=add-player] input");
      input && input.focus();
    }
    if (kind === "save-lib") {
      const name = form.name.value.trim();
      const emoji = form.emoji.value.trim() || "📚";
      const { subgenres, orphans } = parseLibraryText(form.pairs.value);
      if (!name) { toast("Donne un nom au thème"); return; }
      if (orphans.length) { toast("Chaque paire doit être dans un sous-genre : ajoute une ligne [Nom du sous-genre] au-dessus"); updatePairCount(); return; }
      if (!subgenres.length) { toast("Ajoute au moins un sous-genre avec une paire de mots"); return; }
      const l = state.editing;
      let lib;
      if (l.isNew) {
        lib = { id: "c-" + uid(), name, emoji, subgenres };
        state.custom.push(lib);
      } else {
        lib = state.custom.find((x) => x.id === l.id);
        Object.assign(lib, { name, emoji, subgenres });
        state.settings.selected = (state.settings.selected || []).filter((k) => !k.startsWith(lib.id + "/"));
      }
      selectLib(normLib(lib, false), true);
      saveCustom(); saveSettings();
      toast("Thème enregistré");
      go("libraries");
    }
    if (kind === "white-guess") submitWhiteGuess();
  });

  // Import via lien partagé
  function handleHashImport() {
    const m = location.hash.match(/^#import=([A-Za-z0-9_-]+)/);
    if (!m) return;
    history.replaceState(null, "", location.pathname + location.search);
    let lib;
    try { lib = sanitizeLibrary(JSON.parse(b64decode(m[1]))); } catch { lib = null; }
    if (!lib) { toast("Lien de thème invalide"); return; }
    confirmModal({
      title: `Importer « ${lib.name} » ?`,
      text: `${esc(lib.emoji)} ${lib.subgenres.length} sous-genre${lib.subgenres.length > 1 ? "s" : ""} (${lib.subgenres.map((sg) => esc(sg.name)).join(", ")}), ${lib.subgenres.reduce((n, sg) => n + sg.pairs.length, 0)} paires.`,
      ok: "Importer",
    }).then((ok) => {
      if (!ok) return;
      state.custom.push(lib);
      selectLib(normLib(lib, false), true);
      saveCustom(); saveSettings();
      toast("Thème importé !");
      if (state.screen === "setup" || state.screen === "libraries") render();
    });
  }

  // ---------- API partagée avec online.js ----------
  window.UC = {
    state, screens, actions, forms, render, go, esc, uid, shuffle, normalize, avatarFor, toast, vibrate,
    openModal, closeModal, confirmModal, allLibraries, libById, pickPair, saveSettings, ROLE_LABEL, POINTS,
    themePicker, selectedSubs, selectionLabels, onSettingsChange: null,
    excludePair, touchSession, sessionCard, candidatePairs,
  };

  // ---------- Démarrage ----------
  // Une partie en cours sur un écran de secret ne doit pas réafficher un mot après rechargement.
  if (state.screen === "secret") state.screen = state.game ? state.game.phase : "setup";
  // Migration : anciens thèmes perso sans sous-genres, ancienne sélection par thème entier.
  let migrated = false;
  state.custom.forEach((l) => {
    if (!Array.isArray(l.subgenres)) { l.subgenres = [{ name: "Divers", pairs: l.pairs || [] }]; delete l.pairs; migrated = true; }
  });
  if (migrated) saveCustom();
  if (!Array.isArray(state.settings.selected)) {
    const old = state.settings.selectedLibs || ["series", "jeux-video", "animes"];
    state.settings.selected = [];
    old.map(libById).filter(Boolean).forEach((l) => selectLib(l, true));
  }
  delete state.settings.selectedLibs;
  const validKeys = new Set(allLibraries().flatMap((l) => l.subgenres.map((sg) => sg.key)));
  state.settings.selected = state.settings.selected.filter((k) => validKeys.has(k));
  saveSettings();
  render();
  handleHashImport();
  window.addEventListener("hashchange", handleHashImport);

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
