/* Undercover — mode en ligne (Firebase Realtime Database).
 * Chaque joueur est sur son propre appareil. Le téléphone de l'hôte fait office
 * d'arbitre : il distribue les rôles, compte les votes et fait avancer la partie.
 *
 * Données :
 *   rooms/{code}            état public du salon (lisible par tous les joueurs)
 *   secrets/{code}/{uid}    le mot d'un joueur (lisible par lui seul)
 *   hostData/{code}         rôles + mots (lisible par l'hôte seul)
 */
(() => {
  "use strict";

  const UC = window.UC;
  const { state, screens, actions, forms, esc, avatarFor, normalize, shuffle, toast, vibrate, confirmModal, openModal, closeModal, ROLE_LABEL, POINTS } = UC;

  const FIREBASE_VERSION = "10.14.1";
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyCYLUPcrmT-7gcc17bAepJEYut9qgTGevY",
    authDomain: "underkpuche.firebaseapp.com",
    databaseURL: "https://underkpuche-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "underkpuche",
    storageBucket: "underkpuche.firebasestorage.app",
    messagingSenderId: "31649802493",
    appId: "1:31649802493:web:c646fdf557002841a13694",
  };
  const ROOM_KEY = "uc.online.room.v1";
  const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

  const O = (state.online = { code: null, room: null, secret: null, hostData: null, showWord: false, unsubs: [], busy: false });
  const settings = state.settings;
  if (!settings.clueMode) settings.clueMode = "oral";

  // ---------- Connexion Firebase ----------
  let fb = null;
  let connecting = null;
  function connect() {
    if (fb) return Promise.resolve(fb);
    if (connecting) return connecting;
    connecting = (async () => {
      const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
      const [appMod, authMod, dbMod] = await Promise.all([
        import(`${base}/firebase-app.js`),
        import(`${base}/firebase-auth.js`),
        import(`${base}/firebase-database.js`),
      ]);
      const app = appMod.initializeApp(FIREBASE_CONFIG);
      const auth = authMod.getAuth(app);
      const db = dbMod.getDatabase(app);
      // ?emu=127.0.0.1 : utiliser les émulateurs Firebase locaux (tests).
      const emu = new URLSearchParams(location.search).get("emu");
      if (emu) {
        authMod.connectAuthEmulator(auth, `http://${emu}:9099`, { disableWarnings: true });
        dbMod.connectDatabaseEmulator(db, emu, 9000);
      }
      await authMod.signInAnonymously(auth);
      fb = { db, uid: auth.currentUser.uid, ...dbMod };
      return fb;
    })();
    connecting.catch(() => { connecting = null; });
    return connecting;
  }

  const r = (path) => fb.ref(fb.db, path);
  const now = () => fb.serverTimestamp();
  const me = () => fb && fb.uid;
  const room = () => O.room;
  const isHost = () => !!(O.room && fb && O.room.hostUid === fb.uid);
  const game = () => (O.room && O.room.game) || null;
  const playersSorted = () =>
    Object.entries((O.room && O.room.players) || {})
      .map(([uid, p]) => ({ uid, ...p }))
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  const nameOf = (uid) => (O.room && O.room.players && O.room.players[uid] && O.room.players[uid].name) || "?";
  const aliveUids = () => {
    const g = game();
    return g ? g.order.filter((u) => g.alive && g.alive[u]) : [];
  };

  function friendlyError(e) {
    const msg = String((e && (e.code || e.message)) || e);
    if (/permission/i.test(msg)) return "Accès refusé par la base de données.";
    if (/network|fetch|import|failed to load/i.test(msg)) return "Connexion impossible. Vérifie ta connexion internet.";
    if (/admin-restricted|operation-not-allowed|configuration-not-found/i.test(msg)) return "La connexion anonyme n'est pas activée dans Firebase (Authentication → Méthode de connexion → Anonyme).";
    return "Erreur : " + msg;
  }

  // ---------- Salon : entrer / sortir ----------
  function stopListening() {
    O.unsubs.forEach((u) => { try { u(); } catch {} });
    O.unsubs = [];
  }

  function enterRoom(code) {
    stopListening();
    Object.assign(O, { code, room: null, secret: null, hostData: null, showWord: false, busy: false, hostSub: false, lastRerolls: null });
    try { localStorage.setItem(ROOM_KEY, code); } catch {}
    let first = true;

    O.unsubs.push(fb.onValue(r(`rooms/${code}`), (snap) => {
      const val = snap.val();
      if (!val) { leftRoom(first ? "Ce salon n'existe plus." : "Le salon a été fermé par l'hôte."); return; }
      if (!val.players || !val.players[me()]) { leftRoom(first ? "Tu ne fais plus partie de ce salon." : "Tu as été retiré du salon."); return; }
      first = false;
      const prevStatus = O.room && O.room.status;
      O.room = val;
      if (val.status !== prevStatus) { O.showWord = false; if (prevStatus) vibrate(30); }
      const rerolls = (val.game && val.game.rerolls) || 0;
      if (O.lastRerolls != null && rerolls > O.lastRerolls) {
        O.showWord = false;
        toast("Un joueur ne connaissait pas le mot : nouveau mot pour tout le monde !");
        vibrate(40);
      }
      O.lastRerolls = rerolls;
      if (isHost() && !O.hostSub) {
        O.hostSub = true;
        O.unsubs.push(fb.onValue(r(`hostData/${code}`), (s) => { O.hostData = s.val(); hostTick(); }));
      }
      if (state.screen === "online") UC.render();
      else UC.go("online");
      hostTick();
    }, (err) => { toast(friendlyError(err)); leftRoom(); }));

    O.unsubs.push(fb.onValue(r(`secrets/${code}/${me()}`), (snap) => {
      O.secret = snap.val();
      if (state.screen === "online") UC.render();
    }, () => {}));

    // Présence : indique aux autres si on est connecté.
    O.unsubs.push(fb.onValue(r(".info/connected"), (snap) => {
      if (snap.val() !== true || !O.code) return;
      const presence = r(`rooms/${code}/players/${me()}/connected`);
      fb.onDisconnect(presence).set(false).catch(() => {});
      fb.set(presence, true).catch(() => {});
    }));
  }

  function leftRoom(message) {
    stopListening();
    O.hostSub = false;
    try { localStorage.removeItem(ROOM_KEY); } catch {}
    Object.assign(O, { code: null, room: null, secret: null, hostData: null });
    if (message) toast(message);
    if (state.screen === "online" || state.screen === "onlineLoading") UC.go("onlineHome");
  }

  function genCode() {
    let c = "";
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return c;
  }

  function roomSettings() {
    return {
      undercovers: settings.undercovers,
      whites: settings.whites,
      clueMode: settings.clueMode,
      themes: UC.selectionLabels(),
    };
  }

  async function createRoom(name) {
    UC.go("onlineLoading");
    try {
      await connect();
      let code;
      for (let i = 0; i < 8; i++) {
        code = genCode();
        if (!(await fb.get(r(`rooms/${code}`))).exists()) break;
      }
      await fb.set(r(`rooms/${code}`), {
        hostUid: me(),
        createdAt: now(),
        status: "lobby",
        settings: roomSettings(),
        players: { [me()]: { name, joinedAt: now(), connected: true, ready: false } },
      });
      enterRoom(code);
    } catch (e) {
      toast(friendlyError(e));
      UC.go("onlineHome");
    }
  }

  async function joinRoom(code, name) {
    code = code.toUpperCase().replace(/[^A-Z]/g, "");
    if (code.length !== 4) { toast("Le code fait 4 lettres"); return; }
    UC.go("onlineLoading");
    try {
      await connect();
      const snap = await fb.get(r(`rooms/${code}`));
      if (!snap.exists()) { toast("Salon introuvable"); UC.go("onlineHome", { code }); return; }
      const val = snap.val();
      const players = val.players || {};
      if (!players[me()]) {
        if (val.status !== "lobby") { toast("La partie a déjà commencé dans ce salon"); UC.go("onlineHome", { code }); return; }
        if (Object.values(players).some((p) => p.name.toLowerCase() === name.toLowerCase())) {
          toast("Ce prénom est déjà pris dans le salon"); UC.go("onlineHome", { code }); return;
        }
        if (Object.keys(players).length >= 20) { toast("Le salon est plein (20 joueurs)"); UC.go("onlineHome", { code }); return; }
        await fb.set(r(`rooms/${code}/players/${me()}`), { name, joinedAt: now(), connected: true, ready: false });
      }
      enterRoom(code);
    } catch (e) {
      toast(friendlyError(e));
      UC.go("onlineHome", { code });
    }
  }

  async function resume() {
    let code = null;
    try { code = localStorage.getItem(ROOM_KEY); } catch {}
    if (!code || state.game) return;
    UC.go("onlineLoading");
    try {
      await connect();
      enterRoom(code);
    } catch (e) {
      toast(friendlyError(e));
      leftRoom();
      UC.go("setup");
    }
  }

  // ---------- Logique de l'hôte ----------
  const hostUpdate = (updates) => fb.update(r("/"), updates).catch((e) => toast(friendlyError(e)));
  const P = (path) => `rooms/${O.code}/${path}`;

  function onlineProblems() {
    const n = playersSorted().length;
    const { undercovers, whites } = settings;
    const problems = [];
    if (n < 3) problems.push(`Il faut au moins 3 joueurs (${n} pour l'instant).`);
    if (undercovers + whites < 1) problems.push("Il faut au moins 1 imposteur.");
    if (n >= 3 && n - undercovers - whites <= undercovers + whites) problems.push("Il faut plus de civils que d'imposteurs.");
    if (!UC.selectedSubs().length) problems.push("Choisis au moins un thème.");
    else if (!UC.candidatePairs().length) problems.push("Tous les mots de ces thèmes ont été écartés : choisis d'autres thèmes ou arrête la séance.");
    return problems;
  }

  // Les réglages de thèmes (actions communes de app.js) sont aussi envoyés au salon.
  UC.onSettingsChange = () => {
    if (fb && isHost() && O.room.status === "lobby") fb.set(r(P("settings")), roomSettings()).catch(() => {});
  };

  function syncSettings() {
    UC.saveSettings();
    if (isHost() && room().status === "lobby") fb.set(r(P("settings")), roomSettings()).catch(() => {});
    UC.render();
  }

  async function startOnlineGame() {
    if (onlineProblems().length) return;
    const players = playersSorted();
    const uids = players.map((p) => p.uid);
    const { undercovers, whites } = settings;
    const pick = UC.pickPair();
    if (!pick) { toast("Plus aucun mot disponible dans ces thèmes"); return; }
    UC.touchSession();
    const { label, pair, key } = pick;
    const [civilWord, underWord] = Math.random() < 0.5 ? pair : [pair[1], pair[0]];
    const rolesList = shuffle([
      ...Array(undercovers).fill("undercover"),
      ...Array(whites).fill("white"),
      ...Array(uids.length - undercovers - whites).fill("civil"),
    ]);
    const roles = {};
    uids.forEach((u, i) => (roles[u] = rolesList[i]));
    const candidates = uids.filter((u) => roles[u] !== "white");
    const starter = uids.indexOf(candidates[Math.floor(Math.random() * candidates.length)]);
    const order = uids.slice(starter).concat(uids.slice(0, starter));

    const updates = {
      [`hostData/${O.code}`]: { roles, civilWord, underWord, pairKey: key },
      [P("game")]: {
        round: 1,
        order,
        alive: Object.fromEntries(uids.map((u) => [u, true])),
        step: settings.clueMode === "written" ? "clues" : "vote",
        clueMode: settings.clueMode,
        voteKey: "1-0",
        libName: label,
      },
      [P("clues")]: null,
      [P("votes")]: null,
      [P("settings")]: roomSettings(),
      [P("status")]: "reveal",
    };
    uids.forEach((u) => {
      updates[`secrets/${O.code}/${u}`] = roles[u] === "white" ? { white: true } : { word: roles[u] === "civil" ? civilWord : underWord };
      updates[P(`players/${u}/ready`)] = false;
      updates[P(`players/${u}/unknown`)] = null;
    });
    await hostUpdate(updates);
  }

  // Un joueur ne connaît pas son mot : l'hôte écarte la paire (pour sa séance) et redistribue, mêmes rôles.
  async function rerollOnline() {
    const hd = O.hostData;
    const players = playersSorted();
    const clearFlags = {};
    players.forEach((p) => (clearFlags[P(`players/${p.uid}/unknown`)] = null));
    if (hd.pairKey) UC.excludePair(hd.pairKey);
    const pick = UC.pickPair();
    if (!pick) {
      toast("Un joueur ne connaît pas le mot, mais il n'y a plus d'autre mot dans ces thèmes");
      await hostUpdate({ ...clearFlags, [P("game/noMoreWords")]: true });
      return;
    }
    const [civilWord, underWord] = Math.random() < 0.5 ? pick.pair : [pick.pair[1], pick.pair[0]];
    const updates = {
      ...clearFlags,
      [`hostData/${O.code}`]: { roles: hd.roles, civilWord, underWord, pairKey: pick.key },
      [P("game/libName")]: pick.label,
      [P("game/rerolls")]: (game().rerolls || 0) + 1,
      [P("game/noMoreWords")]: null,
    };
    players.forEach((p) => {
      const role = hd.roles[p.uid];
      updates[`secrets/${O.code}/${p.uid}`] = role === "white" ? { white: true } : { word: role === "civil" ? civilWord : underWord };
      updates[P(`players/${p.uid}/ready`)] = false;
    });
    await hostUpdate(updates);
  }

  function similar(a, b) {
    a = normalize(a); b = normalize(b);
    if (!a || !b) return false;
    if (a === b) return true;
    const max = b.length >= 9 ? 2 : b.length >= 5 ? 1 : 0;
    if (!max || Math.abs(a.length - b.length) > max) return false;
    // distance de Levenshtein
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length] <= max;
  }

  function currentSpeaker() {
    const g = game();
    const clues = ((room().clues || {})[g.round]) || {};
    return aliveUids().find((u) => clues[u] == null) || null;
  }

  function voteCandidates() {
    const g = game();
    return g.tie || aliveUids();
  }

  function currentVotes() {
    const g = game();
    return ((room().votes || {})[g.voteKey]) || {};
  }

  // Appelée à chaque changement : l'hôte fait avancer la partie quand les conditions sont remplies.
  async function hostTick() {
    if (!isHost() || O.busy || !O.room) return;
    const rm = O.room, g = rm.game;
    let action = null;
    if (rm.status === "reveal") {
      if (O.hostData && playersSorted().some((p) => p.unknown)) action = () => rerollOnline();
      else if (playersSorted().every((p) => p.ready)) action = () => hostUpdate({ [P("status")]: "play" });
    } else if (rm.status === "play" && g.step === "clues") {
      if (!currentSpeaker()) action = () => hostUpdate({ [P("game/step")]: "vote" });
    } else if (rm.status === "play" && g.step === "vote") {
      const votes = currentVotes();
      if (aliveUids().every((u) => votes[u])) action = () => resolveVote();
    } else if (rm.status === "whiteGuess" && g.whiteGuess != null && !g.whiteResult && O.hostData) {
      action = () => (similar(g.whiteGuess, O.hostData.civilWord)
        ? finishOnline("white")
        : hostUpdate({ [P("game/whiteResult")]: "wrong", [P("status")]: "eliminated" }));
    }
    if (!action) return;
    O.busy = true;
    try { await action(); } finally { O.busy = false; }
  }

  async function resolveVote() {
    const g = game();
    const votes = currentVotes();
    const cands = voteCandidates();
    const tally = Object.fromEntries(cands.map((u) => [u, 0]));
    const alive = aliveUids();
    Object.entries(votes).forEach(([voter, t]) => { if (alive.includes(voter) && t in tally) tally[t]++; });
    const max = Math.max(...Object.values(tally));
    if (max === 0) { toast("Personne n'a encore voté"); return; }
    const top = cands.filter((u) => tally[u] === max);
    if (top.length > 1 && !g.tie) {
      // Égalité : on revote entre les ex æquo.
      await hostUpdate({ [P("game/tie")]: top, [P("game/voteKey")]: `${g.round}-1`, [P("game/tieTally")]: tally });
      return;
    }
    const target = top[Math.floor(Math.random() * top.length)]; // 2e égalité : tirage au sort
    await eliminateOnline(target, tally, top.length > 1);
  }

  async function eliminateOnline(uid, tally, random) {
    if (!O.hostData) return;
    const role = O.hostData.roles[uid];
    await hostUpdate({
      [P(`game/alive/${uid}`)]: false,
      [P(`game/revealed/${uid}`)]: role,
      [P("game/eliminated")]: uid,
      [P("game/tally")]: tally,
      [P("game/randomPick")]: !!random,
      [P("game/tie")]: null,
      [P("game/tieTally")]: null,
      [P("game/whiteGuess")]: null,
      [P("game/whiteResult")]: null,
      [P("status")]: role === "white" ? "whiteGuess" : "eliminated",
    });
  }

  function onlineWinner() {
    const roles = O.hostData.roles;
    const alive = aliveUids();
    const civils = alive.filter((u) => roles[u] === "civil").length;
    if (alive.length - civils === 0) return "civil";
    if (civils <= 1) return "impostors";
    return null;
  }

  async function finishOnline(winner) {
    const roles = O.hostData.roles;
    const scores = { ...(room().scores || {}) };
    Object.entries(roles).forEach(([u, role]) => {
      const won = winner === "civil" ? role === "civil" : winner === "impostors" ? role !== "civil" : role === "white";
      if (won) scores[u] = (scores[u] || 0) + POINTS[role];
    });
    await hostUpdate({
      [P("game/winner")]: winner,
      [P("game/reveal")]: { roles, civilWord: O.hostData.civilWord, underWord: O.hostData.underWord },
      [P("scores")]: scores,
      [P("status")]: "end",
    });
  }

  async function nextRound() {
    const w = onlineWinner();
    if (w) return finishOnline(w);
    const g = game();
    const round = g.round + 1;
    await hostUpdate({
      [P("game/round")]: round,
      [P("game/step")]: g.clueMode === "written" ? "clues" : "vote",
      [P("game/voteKey")]: `${round}-0`,
      [P("game/eliminated")]: null,
      [P("game/tally")]: null,
      [P("game/randomPick")]: null,
      [P("game/whiteGuess")]: null,
      [P("game/whiteResult")]: null,
      [P("status")]: "play",
    });
  }

  async function backToLobby() {
    const updates = {
      [P("status")]: "lobby",
      [P("game")]: null,
      [P("clues")]: null,
      [P("votes")]: null,
      [P("settings")]: roomSettings(),
      [`secrets/${O.code}`]: null,
      [`hostData/${O.code}`]: null,
    };
    playersSorted().forEach((p) => (updates[P(`players/${p.uid}/ready`)] = false));
    await hostUpdate(updates);
  }

  // ---------- Écrans ----------
  screens.onlineLoading = () => `
    <div class="secret"><div class="spinner"></div><p class="muted">Connexion…</p></div>`;

  screens.onlineHome = () => {
    const code = (state.ui && state.ui.code) || "";
    return `
      <header class="topbar">
        <button class="icon-btn" data-a="home" aria-label="Retour">←</button>
        <h2>Jouer en ligne</h2>
      </header>
      <p class="muted">Chaque joueur ouvre l'app sur son propre téléphone. Un joueur crée le salon, les autres le rejoignent avec le code.</p>
      <section class="card">
        <label for="online-name"><b>Ton prénom</b></label>
        <input id="online-name" type="text" name="onlineName" maxlength="20" placeholder="Prénom" value="${esc(settings.onlineName || "")}" autocomplete="off" />
      </section>
      <section class="card">
        <h3>Rejoindre un salon</h3>
        <form class="row" data-form="o-join" autocomplete="off">
          <input type="text" name="code" maxlength="4" placeholder="CODE" value="${esc(code)}" aria-label="Code du salon"
            style="text-transform:uppercase;letter-spacing:.3em;font-weight:800;text-align:center;font-size:1.2rem" autocapitalize="characters" />
          <button class="btn-secondary" type="submit" style="flex:0 0 auto">Rejoindre</button>
        </form>
      </section>
      <section class="card">
        <h3>Créer un salon</h3>
        <p class="muted small">Tu seras l'hôte : tu choisis les thèmes et lances la partie. Garde l'app ouverte pendant la partie.</p>
        <button class="btn-primary btn-block" data-a="o-create">Créer un salon</button>
      </section>
    `;
  };

  screens.online = () => {
    if (!O.room) return screens.onlineLoading();
    const view = { lobby: lobbyView, reveal: revealView, play: playView, eliminated: eliminatedView, whiteGuess: whiteView, end: endView }[O.room.status];
    // Les mises à jour peuvent arriver en plusieurs morceaux : on attend des données cohérentes.
    const g = O.room.game;
    if (!view || (O.room.status !== "lobby" && !g) || (O.room.status === "end" && !g.reveal)) return screens.onlineLoading();
    try { return view(); } catch (e) { console.warn(e); return screens.onlineLoading(); }
  };

  function roomHeader(title) {
    return `
      <header class="topbar">
        <h2 class="grow">${title}</h2>
        <span class="badge" style="font-size:.85rem;letter-spacing:.1em">${esc(O.code)}</span>
        <button class="icon-btn" data-a="o-leave" aria-label="Quitter le salon">✕</button>
      </header>`;
  }

  function playerRow(p, extra = "", cls = "") {
    const host = p.uid === O.room.hostUid;
    return `
      <div class="play-item ${cls}">
        <span class="dot ${p.connected === false ? "off" : ""}" title="${p.connected === false ? "Déconnecté" : "Connecté"}"></span>
        <span>${avatarFor(p.name)}</span>
        <span class="name">${esc(p.name)}${p.uid === me() ? ` <span class="muted small">(toi)</span>` : ""}${host ? " 👑" : ""}</span>
        ${extra}
      </div>`;
  }

  function lobbyView() {
    const host = isHost();
    const players = playersSorted();
    const s = O.room.settings || {};
    const n = players.length;
    const maxImp = Math.max(1, Math.ceil(n / 2) - 1);
    const problems = onlineProblems();
    return `
      ${roomHeader("Salon")}
      <section class="card center">
        <p class="muted small">Code du salon</p>
        <div class="room-code">${esc(O.code)}</div>
        <button class="btn-secondary" data-a="o-share">📤 Inviter des joueurs</button>
      </section>
      <section class="card">
        <h3>Joueurs (${n})</h3>
        <div class="play-list">
          ${players.map((p) => playerRow(p, host && p.uid !== me()
            ? `<button class="icon-btn" style="width:36px;height:36px;background:transparent" data-a="o-kick" data-u="${esc(p.uid)}" aria-label="Retirer ${esc(p.name)}">✕</button>` : "")).join("")}
        </div>
      </section>
      ${host ? `
      <section class="card">
        <h3>Rôles</h3>
        ${["undercovers", "whites"].map((k) => `
        <div class="stepper">
          <div class="label"><b>${k === "undercovers" ? "Undercover" : "Mr. White"}</b></div>
          <div class="ctrl">
            <button class="icon-btn" data-a="o-dec" data-k="${k}" ${settings[k] <= 0 ? "disabled" : ""} aria-label="Moins">−</button>
            <span class="val">${settings[k]}</span>
            <button class="icon-btn" data-a="o-inc" data-k="${k}" ${settings.undercovers + settings.whites >= maxImp ? "disabled" : ""} aria-label="Plus">+</button>
          </div>
        </div>`).join("")}
        <h3>Indices</h3>
        <div class="seg">
          <button data-a="o-clue-mode" data-v="oral" aria-pressed="${settings.clueMode === "oral"}">🗣️ À l'oral</button>
          <button data-a="o-clue-mode" data-v="written" aria-pressed="${settings.clueMode === "written"}">✍️ Écrits dans l'app</button>
        </div>
        <p class="muted small">${settings.clueMode === "oral" ? "Dans la même pièce ou en appel vocal." : "Pour jouer à distance sans vocal : chacun tape son indice à son tour."}</p>
      </section>
      <section class="card">
        <h3>Thèmes</h3>
        ${UC.themePicker()}
        <p class="muted small">Tes thèmes perso sont utilisables ici : c'est ton téléphone qui choisit les mots.</p>
      </section>
      ${UC.sessionCard()}
      <div class="sticky-bottom">
        ${problems.length ? `<p class="muted small center" style="margin-bottom:8px">${esc(problems[0])}</p>` : ""}
        <button class="btn-primary btn-block btn-big" data-a="o-start" ${problems.length ? "disabled" : ""}>Lancer la partie</button>
      </div>` : `
      <section class="card">
        <h3>Réglages de l'hôte</h3>
        <div class="role-summary">
          <span class="pill under">🕵️ ${s.undercovers ?? 1} undercover</span>
          ${s.whites ? `<span class="pill white">👻 ${s.whites} Mr. White</span>` : ""}
          <span class="pill">${s.clueMode === "written" ? "✍️ Indices écrits" : "🗣️ Indices à l'oral"}</span>
        </div>
        <p class="muted small">Thèmes : ${esc((s.themes || []).join(", ") || "—")}</p>
      </section>
      <div class="banner info center">En attente que ${esc(nameOf(O.room.hostUid))} lance la partie…</div>`}
    `;
  }

  function myWordBlock(big) {
    const sec = O.secret;
    if (!sec) return `<div class="my-word"><span class="muted">Chargement de ton mot…</span></div>`;
    const content = sec.white ? `<b>👻 Tu es Mr. White</b>` : `<b>${esc(sec.word)}</b>`;
    if (big) {
      return `
        <section class="card secret" style="min-height:auto">
          <p class="muted">${sec.white ? "Ton rôle :" : "Ton mot secret :"}</p>
          ${O.showWord
            ? (sec.white
              ? `<div class="white-title">👻 Mr. White</div><p class="muted">Tu n'as pas de mot. Écoute les autres et bluffe !</p>`
              : `<div class="word">${esc(sec.word)}</div><p class="muted small">Tu ne sais pas si tu es civil ou undercover…</p>`)
            : `<div class="word" style="filter:blur(10px);user-select:none" aria-hidden="true">••••••••</div>`}
          <button class="btn-ghost" data-a="o-toggle-word">${O.showWord ? "🙈 Cacher" : "👀 Afficher (cache ton écran)"}</button>
        </section>`;
    }
    return `
      <div class="my-word">
        <span class="muted small">${sec.white ? "Ton rôle" : "Ton mot"}</span>
        ${O.showWord ? content : `<span class="muted">••••••</span>`}
        <button class="btn-ghost small" style="padding:6px 10px" data-a="o-toggle-word">${O.showWord ? "Cacher" : "Voir"}</button>
      </div>`;
  }

  function revealView() {
    const players = playersSorted();
    const meP = O.room.players[me()];
    const ready = players.filter((p) => p.ready).length;
    const g = game();
    return `
      ${roomHeader("Ton mot")}
      ${g.rerolls ? `<div class="banner">🔄 Le mot a été changé : regarde ton nouveau mot.</div>` : ""}
      ${g.noMoreWords ? `<div class="banner">Plus d'autre mot disponible dans ces thèmes : on joue avec celui-ci.</div>` : ""}
      ${myWordBlock(true)}
      ${meP.unknown
        ? `<div class="banner info center">Nouveau mot en cours de tirage…</div>`
        : meP.ready
        ? `<div class="banner info center">Prêt ! En attente des autres (${ready}/${players.length})…</div>`
        : `<button class="btn-primary btn-big btn-block" data-a="o-ready">C'est mémorisé, je suis prêt</button>
           ${O.showWord && O.secret && !O.secret.white && !g.noMoreWords ? `<button class="btn-ghost btn-block" data-a="o-unknown">🤔 Je ne connais pas ce mot</button>` : ""}`}
      <div class="play-list">
        ${players.map((p) => playerRow(p, p.ready ? `<span class="role-tag civil">Prêt</span>` : `<span class="muted small">…</span>`)).join("")}
      </div>
      ${isHost() && ready < players.length ? `<button class="btn-ghost btn-block" data-a="o-force-play">Commencer sans attendre</button>` : ""}
    `;
  }

  function clueHistory(uid) {
    const clues = O.room.clues || {};
    return Object.keys(clues).sort((a, b) => a - b).map((k) => clues[k][uid]).filter((c) => c != null);
  }

  function playView() {
    const g = game();
    const alive = aliveUids();
    const iAmAlive = alive.includes(me());
    const written = g.clueMode === "written";
    const speaker = g.step === "clues" ? currentSpeaker() : null;
    const votes = currentVotes();
    const myVote = votes[me()];
    const cands = voteCandidates();
    const voted = alive.filter((u) => votes[u]).length;
    const dead = g.order.filter((u) => !g.alive[u]);

    let banner = "";
    if (!iAmAlive) banner = `<div class="banner">Tu es éliminé·e : tu regardes la fin de la partie.</div>`;
    else if (g.step === "clues") banner = speaker === me()
      ? `<div class="banner">✍️ C'est ton tour ! Donne un indice sur ton mot.</div>`
      : `<div class="banner info">Au tour de ${esc(nameOf(speaker))} de donner un indice…</div>`;
    else if (g.tie) banner = `<div class="banner">⚖️ Égalité ! On revote entre ${g.tie.map((u) => esc(nameOf(u))).join(" et ")}.</div>`;
    else if (!written) banner = `<div class="banner info">🗣️ Décrivez votre mot à l'oral dans l'ordre, puis votez.</div>`;
    else banner = `<div class="banner info">🗳️ Tous les indices sont donnés : votez !</div>`;

    return `
      ${roomHeader(`Tour ${g.round}`)}
      ${myWordBlock(false)}
      ${banner}
      ${speaker === me() ? `
        <form class="row" data-form="o-clue" autocomplete="off">
          <input type="text" name="clue" maxlength="60" placeholder="Ton indice (un mot ou une courte phrase)" aria-label="Ton indice" enterkeyhint="send" />
          <button class="btn-primary" type="submit" style="flex:0 0 auto">Envoyer</button>
        </form>` : ""}
      <div class="play-list">
        ${alive.map((u, k) => {
          const p = { uid: u, ...O.room.players[u] };
          const hist = written ? clueHistory(u) : [];
          const canVote = g.step === "vote" && iAmAlive && u !== me() && cands.includes(u);
          const cls = [u === speaker ? "current" : "", myVote === u ? "voted-by-me" : "", g.tie && !cands.includes(u) ? "dead" : ""].join(" ");
          return `
            <div class="play-item ${cls}">
              <span class="order">${k + 1}</span>
              <span>${avatarFor(p.name)}</span>
              <span class="name-wrap">
                <span class="name" style="display:block">${esc(p.name)}${u === me() ? ` <span class="muted small">(toi)</span>` : ""}${p.connected === false ? ` <span class="muted small">· déco</span>` : ""}</span>
                ${hist.length ? `<span class="sub">« ${hist.map(esc).join(" » → « ")} »</span>` : ""}
              </span>
              ${g.step === "vote" && votes[u] ? `<span class="small" title="A voté">🗳️</span>` : ""}
              ${canVote ? `<button class="${myVote === u ? "btn-primary" : "btn-danger"} btn-vote" data-a="o-vote" data-u="${esc(u)}">${myVote === u ? "Ton vote" : "Voter"}</button>` : ""}
            </div>`;
        }).join("")}
      </div>
      ${g.step === "vote" ? `<p class="muted small center">${voted} / ${alive.length} ont voté${myVote ? " · tu peux changer ton vote tant que tout le monde n'a pas voté" : ""}</p>` : ""}
      ${isHost() ? `
        <section class="card">
          <p class="muted small">Outils de l'hôte (si quelqu'un est déconnecté)</p>
          ${g.step === "clues" && speaker ? `<button class="btn-ghost" data-a="o-skip-clue">Passer le tour de ${esc(nameOf(speaker))}</button>` : ""}
          ${g.step === "vote" && voted > 0 ? `<button class="btn-ghost" data-a="o-close-vote">Clore le vote maintenant</button>` : ""}
        </section>` : ""}
      ${dead.length ? `
        <h3 class="muted">Éliminés</h3>
        <div class="play-list">
          ${dead.map((u) => `<div class="play-item dead"><span>${avatarFor(nameOf(u))}</span><span class="name">${esc(nameOf(u))}</span><span class="role-tag ${g.revealed[u]}">${ROLE_LABEL[g.revealed[u]]}</span></div>`).join("")}
        </div>` : ""}
    `;
  }

  function tallyBlock(g) {
    if (!g.tally) return "";
    const rows = Object.entries(g.tally).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    return `
      <section class="card">
        <h3>Votes</h3>
        <div class="score-list">${rows.map(([u, n]) => `<div class="score-row"><span>${avatarFor(nameOf(u))} ${esc(nameOf(u))}</span><b>${n} vote${n > 1 ? "s" : ""}</b></div>`).join("")}</div>
        ${g.randomPick ? `<p class="muted small">Nouvelle égalité : départagé au hasard.</p>` : ""}
      </section>`;
  }

  function eliminatedView() {
    const g = game();
    const u = g.eliminated;
    const role = g.revealed[u];
    const isCivil = role === "civil";
    return `
      ${roomHeader(`Tour ${g.round}`)}
      <div class="secret card" style="min-height:auto">
        <div class="big-emoji">${isCivil ? "😬" : "🎯"}</div>
        <div class="result-title">${esc(nameOf(u))} est éliminé·e</div>
        <span class="role-tag ${role}" style="font-size:1rem;padding:6px 14px">${ROLE_LABEL[role]}</span>
        <p class="muted">${role === "white"
          ? (g.whiteGuess ? `Mr. White a proposé « ${esc(g.whiteGuess)} »… raté !` : "Mr. White n'a rien proposé.")
          : isCivil ? "Oups, c'était un civil…" : "Bien vu, c'était un imposteur !"}</p>
        ${u === me() ? `<p class="muted small">Tu peux continuer à regarder la partie.</p>` : ""}
      </div>
      ${tallyBlock(g)}
      ${isHost()
        ? `<button class="btn-primary btn-big btn-block" data-a="o-continue">Continuer</button>`
        : `<div class="banner info center">En attente de l'hôte…</div>`}
    `;
  }

  function whiteView() {
    const g = game();
    const u = g.eliminated;
    return `
      ${roomHeader(`Tour ${g.round}`)}
      <div class="secret card" style="min-height:auto">
        <div class="big-emoji">👻</div>
        <div class="result-title">${esc(nameOf(u))} était Mr. White !</div>
        ${u === me() ? `
          <p class="muted">Dernière chance : devine le mot des civils pour gagner seul.</p>
          <form class="row" data-form="o-white" autocomplete="off" style="width:100%">
            <input type="text" name="guess" maxlength="60" placeholder="Le mot des civils…" aria-label="Ta proposition" autocapitalize="off" />
            <button class="btn-primary" type="submit" style="flex:0 0 auto">Valider</button>
          </form>`
        : `<p class="muted">Il tente de deviner le mot des civils…</p><div class="spinner"></div>`}
      </div>
      ${tallyBlock(g)}
      ${isHost() && u !== me() ? `<button class="btn-ghost btn-block" data-a="o-skip-white">Passer (Mr. White ne répond pas)</button>` : ""}
    `;
  }

  function endView() {
    const g = game();
    const rv = g.reveal;
    const titles = { civil: ["🎉", "Les civils gagnent !"], impostors: ["🕵️", "Les imposteurs gagnent !"], white: ["👻", "Mr. White gagne !"] };
    const [emoji, title] = titles[g.winner];
    const scores = O.room.scores || {};
    const myRole = rv.roles[me()];
    const iWon = g.winner === "civil" ? myRole === "civil" : g.winner === "impostors" ? myRole !== "civil" : myRole === "white";
    return `
      ${roomHeader("Fin de partie")}
      <div class="big-emoji">${emoji}</div>
      <div class="result-title">${title}</div>
      <p class="center muted">${iWon ? "Tu as gagné 🏆" : "Tu as perdu, revanche ?"}</p>
      <section class="card">
        <div class="words-reveal">
          <div><span class="muted small">Mot des civils</span><b>${esc(rv.civilWord)}</b></div>
          <div><span class="muted small">Mot undercover</span><b>${esc(rv.underWord)}</b></div>
        </div>
        <p class="muted small center">Thème : ${esc(g.libName)}</p>
      </section>
      <section class="card">
        <h3>Rôles et scores</h3>
        <div class="play-list">
          ${g.order.slice().sort((a, b) => (scores[b] || 0) - (scores[a] || 0)).map((u) => `
            <div class="play-item ${g.alive[u] ? "" : "dead"}">
              <span>${avatarFor(nameOf(u))}</span>
              <span class="name">${esc(nameOf(u))}</span>
              <span class="role-tag ${rv.roles[u]}">${ROLE_LABEL[rv.roles[u]]}</span>
              <b class="small" style="min-width:52px;text-align:right">${scores[u] || 0} pts</b>
            </div>`).join("")}
        </div>
      </section>
      ${isHost()
        ? `<button class="btn-primary btn-big btn-block" data-a="o-new-game">🔁 Nouvelle partie</button>`
        : `<div class="banner info center">L'hôte peut lancer une nouvelle partie.</div>`}
    `;
  }

  // ---------- Actions ----------
  function readName() {
    const input = document.querySelector("input[name=onlineName]");
    const name = (input ? input.value : settings.onlineName || "").trim().replace(/\s+/g, " ").slice(0, 20);
    if (!name) { toast("Entre ton prénom"); input && input.focus(); return null; }
    settings.onlineName = name;
    UC.saveSettings();
    return name;
  }

  Object.assign(actions, {
    "online-home": () => UC.go("onlineHome"),
    "o-create": () => { const name = readName(); if (name) createRoom(name); },
    "o-share": async () => {
      const link = `${location.origin}${location.pathname}#room=${O.code}`;
      if (navigator.share) {
        try { await navigator.share({ title: "Undercover", text: `Rejoins ma partie d'Undercover ! Code : ${O.code}`, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
      }
      try { await navigator.clipboard.writeText(link); toast("Lien d'invitation copié !"); }
      catch { toast(`Code du salon : ${O.code}`); }
    },
    "o-leave": async () => {
      const host = isHost();
      const inGame = O.room && O.room.status !== "lobby";
      const ok = await confirmModal({
        title: "Quitter le salon ?",
        text: host ? "Tu es l'hôte : le salon sera fermé pour tout le monde." : inGame ? "La partie continuera sans toi." : "",
        ok: "Quitter", danger: true,
      });
      if (!ok) return;
      const code = O.code;
      try {
        if (host) await fb.update(r("/"), { [`rooms/${code}`]: null, [`secrets/${code}`]: null, [`hostData/${code}`]: null });
        else if (!inGame) await fb.remove(r(`rooms/${code}/players/${me()}`));
        else await fb.set(r(`rooms/${code}/players/${me()}/connected`), false);
      } catch {}
      leftRoom();
      UC.go("setup");
    },
    "o-kick": async (el) => {
      const u = el.dataset.u;
      if (await confirmModal({ title: `Retirer ${nameOf(u)} du salon ?`, ok: "Retirer", danger: true })) {
        fb.remove(r(P(`players/${u}`))).catch((e) => toast(friendlyError(e)));
      }
    },
    "o-inc": (el) => { settings[el.dataset.k]++; syncSettings(); },
    "o-dec": (el) => { settings[el.dataset.k] = Math.max(0, settings[el.dataset.k] - 1); syncSettings(); },
    "o-clue-mode": (el) => { settings.clueMode = el.dataset.v; syncSettings(); },
    "o-start": () => startOnlineGame(),
    "o-toggle-word": () => { O.showWord = !O.showWord; if (O.showWord) vibrate(); UC.render(); },
    "o-ready": () => { O.showWord = false; fb.set(r(P(`players/${me()}/ready`)), true).catch((e) => toast(friendlyError(e))); },
    "o-unknown": async () => {
      const ok = await confirmModal({
        title: "Changer de mot ?",
        text: "Ce mot sera écarté pour la séance et un nouveau mot sera tiré pour tout le monde (les rôles ne changent pas).",
        ok: "Changer de mot",
      });
      if (ok) fb.set(r(P(`players/${me()}/unknown`)), true).catch((e) => toast(friendlyError(e)));
    },
    "o-force-play": () => hostUpdate({ [P("status")]: "play" }),
    "o-vote": (el) => {
      vibrate();
      fb.set(r(P(`votes/${game().voteKey}/${me()}`)), el.dataset.u).catch((e) => toast(friendlyError(e)));
    },
    "o-close-vote": async () => {
      if (await confirmModal({ title: "Clore le vote ?", text: "Les joueurs qui n'ont pas voté seront ignorés.", ok: "Clore" })) resolveVote();
    },
    "o-skip-clue": () => {
      const s = currentSpeaker();
      if (s) hostUpdate({ [P(`clues/${game().round}/${s}`)]: "(a passé son tour)" });
    },
    "o-continue": () => nextRound(),
    "o-skip-white": () => hostUpdate({ [P("game/whiteResult")]: "skipped", [P("status")]: "eliminated" }),
    "o-new-game": () => backToLobby(),
  });

  Object.assign(forms, {
    "o-join": (form) => {
      const name = readName();
      if (name) joinRoom(form.code.value, name);
    },
    "o-clue": (form) => {
      const clue = form.clue.value.trim().slice(0, 60);
      if (!clue) return;
      form.clue.value = "";
      fb.set(r(P(`clues/${game().round}/${me()}`)), clue).catch((e) => toast(friendlyError(e)));
    },
    "o-white": (form) => {
      const guess = form.guess.value.trim().slice(0, 60);
      if (!guess) return;
      fb.set(r(P("game/whiteGuess")), guess).catch((e) => toast(friendlyError(e)));
    },
  });

  // Lien d'invitation : …#room=ABCD
  function handleRoomHash() {
    const m = location.hash.match(/^#room=([A-Za-z]{4})/);
    if (!m) return false;
    history.replaceState(null, "", location.pathname + location.search);
    const code = m[1].toUpperCase();
    if (O.code === code) return true;
    UC.go("onlineHome", { code });
    if (!settings.onlineName) setTimeout(() => { const i = document.querySelector("input[name=onlineName]"); i && i.focus(); }, 50);
    return true;
  }
  window.addEventListener("hashchange", handleRoomHash);

  if (!handleRoomHash()) resume();
})();
