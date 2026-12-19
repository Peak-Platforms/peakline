/* Director "Guests" panel: Invite guest / End guest.
   Loaded by director.html with one script line. It uses things director.html already
   has: SCHOOL, the sign-in password saved in sessionStorage as 'dirpw', and toast(). */
(function () {
  if (document.getElementById('dgp')) return;

  // Where this script was loaded from is also where the guest actions live.
  var base = 'https://app.getpeaklink.com';
  try { base = new URL(document.currentScript.src).origin; } catch (e) {}
  var API = base + '/api/director-guest';
  var guests = {}; // room -> { url, at, name, state, live, listen, airMuted, intMuted, timer }
  var MAX_AGE = 6 * 60 * 60 * 1000; // links and calls last 6 hours

  // Remember guests across a page reload, so a refresh never loses a connected guest.
  function storeKey() { return 'dgp-guests-' + school(); }
  function save() {
    try {
      var o = {};
      Object.keys(guests).forEach(function (r) { var g = guests[r]; o[r] = { url: g.url, at: g.at, name: g.name, listen: g.listen, airMuted: g.airMuted, intMuted: g.intMuted, group: g.group, muted: g.muted }; });
      localStorage.setItem(storeKey(), JSON.stringify(o));
    } catch (e) {}
  }
  function restore() {
    try {
      var o = JSON.parse(localStorage.getItem(storeKey()) || '{}');
      var now = Date.now();
      Object.keys(o).forEach(function (r) {
        var x = o[r];
        if (!x || !x.url || !x.at || now - x.at > MAX_AGE) return;
        guests[r] = { url: x.url, at: x.at, name: x.name || '', listen: x.listen, airMuted: !!x.airMuted, intMuted: !!x.intMuted, group: !!x.group, muted: x.muted || {}, people: [], state: 'Restored - reconnecting...', live: false, timer: null };
      });
    } catch (e) {}
    save(); draw();
    Object.keys(guests).forEach(function (r) { watch(r); });
  }

  function school() { try { return SCHOOL; } catch (e) { return ''; } }
  function pw() { try { return sessionStorage.getItem('dirpw') || ''; } catch (e) { return ''; } }
  function say(m) { try { toast(m); } catch (e) { console.log(m); } }

  var css = document.createElement('style');
  css.textContent =
    '#dgp{position:fixed;right:104px;bottom:12px;z-index:9999;width:230px;font:12px/1.35 system-ui,sans-serif;background:#151515;color:#ddd;border:1px solid #333;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.5)}' +
    '#dgp .dgp-h{display:flex;align-items:center;gap:8px;padding:8px 10px;cursor:pointer}' +
    '#dgp .dgp-h b{flex:1;letter-spacing:.08em;font-size:11px;color:#aaa}' +
    '#dgp .dgp-b{padding:8px 10px;display:none;border-top:1px solid #2a2a2a}' +
    '#dgp.open{left:12px;width:auto}' +
    '#dgp.open .dgp-b{display:flex;gap:8px;align-items:flex-start;overflow:auto;max-height:44vh}' +
    '#dgp .dgp-new{flex:none;width:170px}#dgp .dgp-new button{width:100%}' +
    '#dgpList{display:flex;gap:8px;align-items:flex-start}' +
    '#dgpList .dgp-g,#dgpIc{flex:none;width:270px;box-sizing:border-box}' +
    '#dgp button{background:#2a7de1;color:#fff;border:0;border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer}' +
    '#dgp button.dgp-air{background:#b45309}#dgp button.dgp-sec{background:#333}#dgp button.dgp-end{background:#8a2b2b}#dgp button:disabled{opacity:.5;cursor:default}' +
    '.dgp-g{border:1px solid #2d2d2d;border-radius:8px;padding:7px}' +
    '#dgpName{width:100%;box-sizing:border-box;background:#0c0c0c;color:#ddd;border:1px solid #333;border-radius:5px;padding:5px 7px;font-size:12px;margin-bottom:6px}' +
    '.dgp-g b{cursor:pointer}' +
    '.dgp-g input{width:100%;box-sizing:border-box;background:#0c0c0c;color:#ccc;border:1px solid #333;border-radius:5px;padding:4px 6px;font-size:11px}' +
    '.dgp-row{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}' +
    '.dgp-st{margin-top:5px;color:#9ab}.dgp-st.live{color:#f87171;font-weight:600}' +
    '#dgp button.dgp-talk{background:#dc2626;box-shadow:0 0 10px rgba(220,38,38,.6)}' +
    '#dgpIc select{background:#0c0c0c;color:#ddd;border:1px solid #333;border-radius:5px;padding:4px;font-size:12px}';
  css.textContent +=
    '#dgp .dgp-h{padding:3px 10px}#dgp .dgp-b{padding:6px 8px}' +
    '#dgp .dgp-new{width:150px}#dgp .dgp-new input{margin-bottom:4px}' +
    '#dgpList .dgp-g{width:158px;padding:5px}#dgpList .dgp-g.more{width:280px}' +
    '#dgp .dgp-top{display:flex;justify-content:space-between;gap:6px;white-space:nowrap;overflow:hidden}' +
    '#dgp .dgp-top .dgp-st{margin:0}#dgp .dgp-g .dgp-row{margin-top:4px;gap:4px}' +
    '#dgp .dgp-g button{padding:4px 7px}#dgpIcBtn{flex:none}';
  css.textContent +=
    '#dgp .dgp-mode{display:flex;margin-bottom:4px;gap:2px}#dgp .dgp-mode button{flex:1;padding:3px}' +
    '#dgpList .dgp-g.group{width:250px}.dgp-p{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:3px}' +
    '.dgp-p span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.dgp-ps{max-height:130px;overflow:auto}';
  // The group room's one tile gets the room of four. Other tiles are not touched.
  css.textContent +=
    '#feedGrid .cam-card[data-key*="_src_grp"]{grid-column:span 2;grid-row:span 2}' +
    '#feedGrid .cam-card[data-key*="_src_grp"] .cam-video-wrap{aspect-ratio:auto;height:max(230px,calc(100vh - 460px))}' +
    '#feedGrid .cam-card[data-key*="_src_grp"] video{object-fit:contain}';
  // With two group rooms on screen, each stays wide but only one row high.
  var two = '#feedGrid:has(.cam-card[data-key*="_src_grp"] ~ .cam-card[data-key*="_src_grp"]) .cam-card[data-key*="_src_grp"]';
  css.textContent += two + '{grid-row:auto}' + two + ' .cam-video-wrap{height:max(130px,calc((100vh - 500px) / 2))}';
  document.head.appendChild(css);

  var box = document.createElement('div');
  box.id = 'dgp';
  box.innerHTML =
    '<div class="dgp-h"><b>GUESTS</b><span id="dgpCount" style="color:#888">0</span><span id="dgpMin" style="color:#aaa">&#9650; Open</span></div>' +
    '<div class="dgp-b"><div class="dgp-new"><div class="dgp-mode"><button id="dgpSep">Separate</button><button id="dgpGrp">Group</button></div><input id="dgpName" maxlength="40" placeholder="Guest name (shows on their tile)"><button id="dgpInvite">+ Invite guest</button>' +
    '</div><div id="dgpList"></div><button id="dgpIcBtn" class="dgp-sec">Intercom</button><div id="dgpIc" class="dgp-g" style="display:none"></div></div>';
  document.body.appendChild(box);
  var shown = 0;
  function label() { document.getElementById('dgpMin').innerHTML = box.classList.contains('open') ? '&#9660; Minimize' : '&#9650; Open'; }
  box.querySelector('.dgp-h').addEventListener('click', function () {
    box.classList.toggle('open');
    label();
  });
  // Toggle: a separate room for each guest, or one group room for everyone.
  var mode = 'separate';
  try { if (localStorage.getItem('dgp-mode') === 'group') mode = 'group'; } catch (e) {}
  function setMode(m) {
    mode = m;
    try { localStorage.setItem('dgp-mode', m); } catch (e) {}
    document.getElementById('dgpSep').className = m === 'group' ? 'dgp-sec' : '';
    document.getElementById('dgpGrp').className = m === 'group' ? '' : 'dgp-sec';
    document.getElementById('dgpName').style.display = m === 'group' ? 'none' : '';
    document.getElementById('dgpInvite').textContent = m === 'group' ? '+ Open group room' : '+ Invite guest';
  }
  document.getElementById('dgpSep').addEventListener('click', function () { setMode('separate'); });
  document.getElementById('dgpGrp').addEventListener('click', function () { setMode('group'); });
  setMode(mode);
  document.getElementById('dgpInvite').addEventListener('click', invite);
  document.getElementById('dgpIcBtn').addEventListener('click', function () {
    showIc = !showIc; document.getElementById('dgpIc').style.display = showIc ? 'block' : 'none';
  });

  async function call(path, body) {
    var url = path.charAt(0) === '/' ? base + path : API + '/' + path;
    var r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ school: school(), password: pw() }, body))
    });
    var j = {}; try { j = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, j: j };
  }

  var openRoom = null, showIc = false;
  function draw() {
    var rooms = Object.keys(guests);
    document.getElementById('dgpCount').textContent = rooms.length;
    if (rooms.length > shown) box.classList.add('open');
    shown = rooms.length; label();
    var list = document.getElementById('dgpList');
    list.innerHTML = '';
    rooms.forEach(function (room, i) {
      var g = guests[room];
      if (g.group) { list.appendChild(groupCard(room)); return; }
      var card = document.createElement('div'); card.className = 'dgp-g';
      var title = document.createElement('b'); title.textContent = g.name || ('Guest ' + (i + 1));
      title.title = 'Click to change the name';
      title.addEventListener('click', function () { rename(room); });
      var inp = document.createElement('input'); inp.readOnly = true; inp.value = g.url;
      inp.addEventListener('click', function () { inp.select(); });
      var row = document.createElement('div'); row.className = 'dgp-row';
      // Preview: only what you hear in this window.
      var lb = btn(g.listen === false ? 'Listen' : 'Mute preview', 'dgp-sec', function () { g.listen = (g.listen === false); save(); applyListen(); draw(); });
      row.appendChild(lb);
      // On air: switches that person's microphone off for everyone, broadcast included.
      row.appendChild(btn(g.airMuted ? 'Unmute guest on air' : 'Mute guest on air', g.airMuted ? 'dgp-air' : '', function () { setAirMute(room, 'guest', !g.airMuted, this); }));
      row.appendChild(btn(g.intMuted ? 'Unmute interviewer on air' : 'Mute interviewer on air', g.intMuted ? 'dgp-air' : 'dgp-sec', function () { setAirMute(room, 'interviewer', !g.intMuted, this); }));
      row.appendChild(btn('Copy link', '', function () { copy(room); }));
      row.appendChild(btn('Copy interviewer link', 'dgp-sec', function () { copy(room, true); }));
      row.appendChild(btn('Copy rear-camera link', 'dgp-sec', function () { copy(room, 'back'); }));
      row.appendChild(btn('Reconnect', 'dgp-sec', function () { reconnect(room); }));
      row.appendChild(btn('End guest', 'dgp-end', function () { if (confirm('End this guest for good? Their link stops working and they cannot rejoin with it.')) endGuest(room); }));
      var st = document.createElement('div'); st.className = 'dgp-st' + (g.live ? ' live' : ''); st.textContent = g.state + (g.airMuted ? ' · GUEST MUTED ON AIR' : '') + (g.intMuted ? ' · INTERVIEWER MUTED ON AIR' : '');
      // Thin strip: name, short status, Mute on air. Everything else opens on "More".
      var more = openRoom === room;
      var head = document.createElement('div'); head.className = 'dgp-top';
      var tag = document.createElement('span'); tag.className = 'dgp-st' + (g.live ? ' live' : ''); tag.title = st.textContent;
      tag.textContent = g.live ? 'LIVE' : /^Problem|expired|Sign in|Cannot/.test(g.state) ? 'CHECK' : 'Waiting';
      head.appendChild(title); head.appendChild(tag);
      var quick = document.createElement('div'); quick.className = 'dgp-row';
      quick.appendChild(btn(g.airMuted ? 'Unmute on air' : 'Mute on air', g.airMuted ? 'dgp-air' : '', function () { setAirMute(room, 'guest', !g.airMuted, this); }));
      quick.appendChild(btn(more ? 'Less' : 'More', 'dgp-sec', function () { openRoom = more ? null : room; draw(); }));
      card.appendChild(head); card.appendChild(quick);
      if (more) {
        card.className += ' more';
        Array.prototype.slice.call(row.children).forEach(function (b) { if (/guest on air$/.test(b.textContent)) b.remove(); });
        card.appendChild(inp); card.appendChild(row); card.appendChild(st);
      }
      list.appendChild(card);
    });
  }

  // The group room's card: links, then one line for each person with a mute button.
  function groupCard(room) {
    var g = guests[room];
    var card = document.createElement('div'); card.className = 'dgp-g group';
    var head = document.createElement('div'); head.className = 'dgp-top';
    var title = document.createElement('b'); title.textContent = g.name || 'Group room';
    var tag = document.createElement('span'); tag.className = 'dgp-st' + (g.live ? ' live' : ''); tag.title = g.state;
    tag.textContent = g.live ? 'LIVE' : /^Problem|expired|Sign in|Cannot/.test(g.state) ? 'CHECK' : 'Waiting';
    head.appendChild(title); head.appendChild(tag); card.appendChild(head);
    var links = document.createElement('div'); links.className = 'dgp-row';
    links.appendChild(btn('Guest link', '', function () { copy(room); }));
    links.appendChild(btn('Host link', 'dgp-sec', function () { copy(room, 'host'); }));
    links.appendChild(btn('Reconnect', 'dgp-sec', function () { reconnect(room); }));
    links.appendChild(btn('End', 'dgp-end', function () { if (confirm('End ' + (g.name || 'the group room') + ' for everyone in it?')) endGuest(room); }));
    card.appendChild(links);
    var ps = document.createElement('div'); ps.className = 'dgp-ps';
    (g.people || []).forEach(function (p) {
      var line = document.createElement('div'); line.className = 'dgp-p';
      var who = document.createElement('span'); who.textContent = p.name; line.appendChild(who);
      var off = !!g.muted[p.id];
      line.appendChild(btn(off ? 'Unmute' : 'Mute', off ? 'dgp-air' : 'dgp-sec', function () { muteOne(room, p, !off, this); }));
      ps.appendChild(line);
    });
    if (!(g.people || []).length) ps.textContent = 'Nobody has joined yet';
    card.appendChild(ps);
    return card;
  }

  async function muteOne(room, p, muted, button) {
    var g = guests[room]; if (!g) return;
    if (!pw()) { say('Sign in first (password box at top)'); return; }
    button.disabled = true;
    try {
      var r = await call('mute', { room: room, participant: p.id, muted: muted });
      if (!r.ok) say((r.j && (r.j.message || r.j.error)) || 'Could not change the mic');
      else { g.muted[p.id] = muted; save(); say(p.name + (muted ? ' muted on air' : ' unmuted on air')); }
    } catch (e) { say('Could not reach the Peak Link server'); }
    draw();
  }

  // Every few seconds, ask who is in each group room.
  setInterval(function () {
    if (!pw()) return;
    Object.keys(guests).forEach(async function (room) {
      if (!guests[room].group) return;
      try {
        var r = await call('people', { room: room });
        var g = guests[room]; if (!g || !r.ok) return;
        var list = r.j.people || [];
        if (JSON.stringify(list) === JSON.stringify(g.people)) return;
        // Everyone left, so the stream stopped: start watching for them again.
        if (!list.length && g.live) { g.live = false; g.state = 'Waiting for guests to join...'; watch(room); }
        g.people = list; draw();
      } catch (e) {}
    });
  }, 4000);

  // Each second: apply Mute/Listen to the guest's tile and put the guest's name on it.
  // (Mute only affects what you hear in this Director window, not the broadcast.)
  function applyListen() {
    Object.keys(guests).forEach(function (room) {
      var suffix = room.split('-').pop();
      var v = document.querySelector('video[id^="card-vid-"][id$="_src_' + suffix + '"]');
      if (v) v.muted = (guests[room].listen === false);
      var name = guests[room].name;
      if (!name) return;
      var card = document.querySelector('.cam-card[data-key$="_src_' + suffix + '"]');
      var label = card && card.querySelector('.cam-name');
      if (label && label.textContent !== name) { label.title = card.dataset.key; label.textContent = name; }
    });
  }
  setInterval(applyListen, 1000);

  async function setAirMute(room, target, muted, button) {
    var g = guests[room]; if (!g) return;
    if (!pw()) { say('Sign in first (password box at top)'); return; }
    if (button) button.disabled = true;
    try {
      var r = await call('mute', { room: room, target: target, muted: muted });
      if (!r.ok) {
        say(r.j && r.j.error === 'bad_login' ? 'Wrong password - sign in again' : ('Could not ' + (muted ? 'mute' : 'unmute') + ': ' + ((r.j && (r.j.message || r.j.error)) || r.status)));
        draw(); return;
      }
      if (target === 'interviewer') g.intMuted = muted; else g.airMuted = muted;
      save(); draw();
      var who = target === 'interviewer' ? 'Interviewer' : (g.name || 'Guest');
      say(who + (muted ? ' muted on air' : ' unmuted on air'));
    } catch (e) { say('Could not reach the Peak Link server'); draw(); }
  }

  function rename(room) {
    var g = guests[room]; if (!g) return;
    var n = window.prompt('Guest name (shows on their tile):', g.name || '');
    if (n === null) return;
    g.name = n.trim().slice(0, 40);
    if (!g.name) {
      // Name cleared: put the stream key back on the tile.
      var card = document.querySelector('.cam-card[data-key$="_src_' + room.split('-').pop() + '"]');
      var label = card && card.querySelector('.cam-name');
      if (label) label.textContent = card.dataset.key;
    }
    save(); draw(); applyListen();
  }

  function btn(label, cls, fn) {
    var b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls;
    b.addEventListener('click', fn); return b;
  }

  // The interviewer joins the same room with ?role=interviewer, so they can be muted separately.
  function copy(room, interviewer) {
    var g = guests[room]; if (!g) return;
    // interviewer: true = interviewer link, 'back' = guest link that starts on the phone's rear camera.
    var sep = g.url.indexOf('?') < 0 ? '?' : '&';
    var url = interviewer === 'host' ? g.url + sep + 'role=host' : interviewer === 'back' ? g.url + sep + 'cam=back' : interviewer ? g.url + sep + 'role=interviewer' : g.url;
    var what = interviewer === 'host' ? 'Host link copied' : interviewer === 'back' ? 'Rear-camera link copied' : interviewer ? 'Interviewer link copied' : 'Link copied';
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { say(what); }, function () { say('Select the link and copy it'); });
    else say('Select the link and copy it');
  }

  // Keep trying until the guest has joined, then send their picture to the station.
  function watch(room) {
    var g = guests[room]; if (!g) return;
    clearTimeout(g.timer);
    g.timer = setTimeout(async function () {
      if (!guests[room]) return;
      var r;
      try { r = await call('start', { room: room }); } catch (e) { g.state = 'Cannot reach the Peak Link server'; draw(); return; }
      if (!guests[room]) return;
      if (r.ok) { g.state = 'LIVE - cut to this tile'; g.live = true; draw(); return; }
      if (r.j && r.j.error === 'guest_not_here') { g.state = 'Waiting for guest to join...'; draw(); watch(room); return; }
      if (r.j && r.j.error === 'room_gone') { g.state = 'Link expired'; draw(); return; }
      if (r.j && r.j.error === 'bad_login') { g.state = 'Sign in again, then press Reconnect'; draw(); return; }
      g.state = 'Problem: ' + ((r.j && (r.j.message || r.j.error)) || r.status); draw();
    }, 3500);
  }

  function reconnect(room) {
    var g = guests[room]; if (!g) return;
    g.live = false; g.state = 'Reconnecting - waiting for guest...'; draw(); watch(room);
  }

  async function invite() {
    if (!pw()) { say('Sign in first (password box at top)'); return; }
    var group = mode === 'group';
    var open = Object.keys(guests).filter(function (r) { return guests[r].group; }).map(function (r) { return guests[r].name; });
    if (group && open.length >= 2) { say('Both group rooms are already open'); return; }
    var b = document.getElementById('dgpInvite'); b.disabled = true;
    try {
      var r = await call('create', { group: group });
      if (!r.ok) {
        say(r.j.error === 'bad_login' ? 'Wrong password - sign in again' : (r.j.message || 'Could not make a guest link'));
        return;
      }
      var nameBox = document.getElementById('dgpName');
      var name = (nameBox.value || '').trim().slice(0, 40);
      if (group) name = open.indexOf('Group 1') < 0 ? 'Group 1' : 'Group 2';
      else nameBox.value = '';
      guests[r.j.room] = { url: r.j.guestUrl, at: Date.now(), group: group, muted: {}, people: [], name: name, state: 'Waiting for guest to join...', live: false, timer: null };
      save(); draw(); watch(r.j.room); copy(r.j.room);
    } catch (e) { say('Could not reach the Peak Link server'); }
    finally { b.disabled = false; }
  }

  async function endGuest(room) {
    var g = guests[room]; if (!g) return;
    clearTimeout(g.timer);
    g.state = 'Ending...'; draw();
    try { await call('end', { room: room }); } catch (e) {}
    delete guests[room]; save(); draw(); say('Guest ended');
  }

  // ===================== INTERCOM (talkback to camera operators) =====================
  // A private audio room: the Director and the operators. It is never live-streamed,
  // so nothing said here goes on air. Operators join from the operator link on a phone.
  var ic = null;          // { room, dailyUrl, operatorUrl, at }
  var icCall = null;      // Daily call object while joined
  var icTarget = 'all';   // 'all' or an operator's session id
  var icTalk = false;
  var IC_MAX_AGE = 12 * 60 * 60 * 1000;
  function icKey() { return 'dgp-ic-' + school(); }
  function icSave() { try { if (ic) localStorage.setItem(icKey(), JSON.stringify(ic)); else localStorage.removeItem(icKey()); } catch (e) {} }
  function icRestore() {
    try {
      var x = JSON.parse(localStorage.getItem(icKey()) || 'null');
      if (x && x.room && x.dailyUrl && Date.now() - x.at < IC_MAX_AGE) ic = x;
    } catch (e) {}
    drawIc();
  }

  function loadDaily() {
    return new Promise(function (resolve, reject) {
      if (window.Daily) return resolve(window.Daily);
      var sc = document.createElement('script');
      sc.src = 'https://unpkg.com/@daily-co/daily-js';
      sc.onload = function () { window.Daily ? resolve(window.Daily) : reject(new Error('no Daily')); };
      sc.onerror = function () { reject(new Error('Could not load the call library')); };
      document.head.appendChild(sc);
    });
  }

  function operators() {
    if (!icCall) return [];
    var ps = icCall.participants(), out = [];
    Object.keys(ps).forEach(function (k) {
      var p = ps[k]; if (p.local) return;
      var raw = p.user_name || 'Operator';
      out.push({ id: p.session_id, raw: raw, name: icDisplayName(raw) });
    });
    return out;
  }

  // On-air guests join the intercom as "guest:<room>" or "interviewer:<room>"; show their names instead.
  function icDisplayName(raw) {
    var m = /^(guest|interviewer):(.+)$/.exec(raw);
    if (!m) return raw;
    var g = guests[m[2]];
    var base = (g && g.name) || 'Guest';
    return m[1] === 'interviewer' ? base + ' (interviewer)' : base;
  }

  function icSend(data, to) { try { if (icCall) icCall.sendAppMessage(data, to || '*'); } catch (e) {} }

  // Play every operator's talkback in this window.
  var icAudio = document.createElement('div'); icAudio.style.display = 'none'; document.body.appendChild(icAudio);
  function icSyncAudio() {
    var keep = {};
    if (icCall) {
      var ps = icCall.participants();
      Object.keys(ps).forEach(function (k) {
        var p = ps[k]; if (p.local) return;
        var t = p.tracks && p.tracks.audio && p.tracks.audio.persistentTrack; if (!t) return;
        keep[p.session_id] = 1;
        var el = document.getElementById('ica-' + p.session_id);
        if (!el) { el = document.createElement('audio'); el.id = 'ica-' + p.session_id; el.autoplay = true; icAudio.appendChild(el); }
        var cur = el.srcObject && el.srcObject.getAudioTracks()[0];
        if (!cur || cur.id !== t.id) { el.srcObject = new MediaStream([t]); el.play().catch(function () {}); }
      });
    }
    Array.prototype.slice.call(icAudio.children).forEach(function (el) { if (!keep[el.id.slice(4)]) el.remove(); });
  }

  // Keep the MSG bar's target list in step with who is on the intercom.
  function icSyncMsgTargets() {
    var sel = document.getElementById('commsTarget'); if (!sel || !icCall) return;
    var want = [['all', 'All Operators']].concat(operators().map(function (o) { return [o.raw.toLowerCase().replace(/[^a-z0-9]/g, ''), o.name]; }));
    var have = Array.prototype.map.call(sel.options, function (o) { return o.value + '|' + o.text; }).join(',');
    if (have === want.map(function (w) { return w[0] + '|' + w[1]; }).join(',')) return;
    var prev = sel.value;
    sel.innerHTML = '';
    want.forEach(function (w) { var o = document.createElement('option'); o.value = w[0]; o.textContent = w[1]; sel.appendChild(o); });
    sel.value = want.some(function (w) { return w[0] === prev; }) ? prev : 'all';
  }

  function drawIc() {
    var el = document.getElementById('dgpIc'); if (!el) return;
    el.innerHTML = '';
    var h = document.createElement('b'); h.textContent = 'INTERCOM / IFB (crew + guests, never on air)'; el.appendChild(h);
    var row = document.createElement('div'); row.className = 'dgp-row'; el.appendChild(row);
    if (!ic) {
      row.appendChild(btn('Start intercom', '', icStart));
      return;
    }
    if (!icCall) {
      row.appendChild(btn('Join intercom', '', icJoin));
      row.appendChild(btn('Copy operator link', 'dgp-sec', icCopy));
      row.appendChild(btn('End intercom', 'dgp-end', icEnd));
      return;
    }
    var ops = operators();
    var who = document.createElement('div'); who.className = 'dgp-st';
    who.textContent = ops.length ? 'On intercom: ' + ops.map(function (o) { return o.name; }).join(', ') : 'No operators yet - send them the operator link';
    el.insertBefore(who, row);
    var sel = document.createElement('select');
    var all = document.createElement('option'); all.value = 'all'; all.textContent = 'Talk to: everyone'; sel.appendChild(all);
    ops.forEach(function (o) { var op = document.createElement('option'); op.value = o.id; op.textContent = 'Talk to: ' + o.name; sel.appendChild(op); });
    if (icTarget !== 'all' && !ops.some(function (o) { return o.id === icTarget; })) icTarget = 'all';
    sel.value = icTarget;
    sel.addEventListener('change', function () { icTarget = sel.value; icSend({ type: 'ic-target', target: icTarget }); });
    row.appendChild(sel);
    row.appendChild(btn(icTalk ? 'TALKING - click to stop' : 'TALK', icTalk ? 'dgp-talk' : '', function () { icSetTalk(!icTalk); }));
    var row2 = document.createElement('div'); row2.className = 'dgp-row'; el.appendChild(row2);
    row2.appendChild(btn('Copy operator link', 'dgp-sec', icCopy));
    row2.appendChild(btn('Leave', 'dgp-sec', icLeave));
    row2.appendChild(btn('End intercom', 'dgp-end', icEnd));
  }

  function icSetTalk(on) {
    icTalk = on;
    if (icCall) icCall.setLocalAudio(on);
    icSend({ type: 'ic-talk', on: on });
    drawIc();
  }

  function icCopy() {
    if (!ic) return;
    if (navigator.clipboard) navigator.clipboard.writeText(ic.operatorUrl).then(function () { say('Operator link copied'); }, function () { say(ic.operatorUrl); });
    else say(ic.operatorUrl);
  }

  async function icStart() {
    if (!pw()) { say('Sign in first (password box at top)'); return; }
    try {
      var r = await call('/api/director-intercom/create', {});
      if (!r.ok) { say(r.j.error === 'bad_login' ? 'Wrong password - sign in again' : (r.j.message || 'Could not start the intercom')); return; }
      ic = { room: r.j.room, dailyUrl: r.j.dailyUrl, operatorUrl: r.j.operatorUrl, at: Date.now() };
      icSave(); drawIc(); icCopy(); icJoin();
    } catch (e) { say('Could not reach the Peak Link server'); }
  }

  async function icJoin() {
    if (!ic || icCall) return;
    try {
      var D = await loadDaily();
      icCall = D.createCallObject({ audioSource: true, videoSource: false });
      var upd = function () { icSyncAudio(); icSyncMsgTargets(); drawIc(); };
      ['participant-joined', 'participant-updated', 'participant-left', 'track-started', 'track-stopped'].forEach(function (ev) { icCall.on(ev, upd); });
      // Tell a newly arrived operator who the Director is talking to.
      icCall.on('participant-joined', function (e) {
        var id = e && e.participant && e.participant.session_id; if (!id) return;
        icSend({ type: 'ic-target', target: icTarget }, id);
        icSend({ type: 'ic-talk', on: icTalk }, id);
      });
      icCall.on('left-meeting', function () { icCall = null; icTalk = false; icSyncAudio(); drawIc(); });
      icCall.on('error', function (e) { say('Intercom: ' + ((e && e.errorMsg) || 'disconnected')); });
      await icCall.join({ url: ic.dailyUrl, userName: 'DIRECTOR', startVideoOff: true, startAudioOff: true });
      icTalk = false; upd();
      say('Intercom on');
    } catch (e) {
      say('Could not join the intercom: ' + (e.message || e));
      if (icCall) { try { icCall.destroy(); } catch (x) {} }
      icCall = null; drawIc();
    }
  }

  async function icLeave() {
    if (!icCall) return;
    var c = icCall; icCall = null; icTalk = false;
    try { await c.leave(); await c.destroy(); } catch (e) {}
    icSyncAudio(); drawIc();
  }

  async function icEnd() {
    if (!ic) return;
    if (!confirm('End the intercom for all operators?')) return;
    var room = ic.room;
    await icLeave();
    try { await call('/api/director-intercom/end', { room: room }); } catch (e) {}
    ic = null; icSave(); drawIc(); say('Intercom ended');
  }

  // The MSG bar ("Message to operators") now really reaches the operators' phones.
  (function hookMsgBar() {
    var orig = window.sendComms;
    if (typeof orig !== 'function') return;
    window.sendComms = function () {
      try {
        var input = document.getElementById('commsInput');
        var sel = document.getElementById('commsTarget');
        var text = ((input && input.value) || '').trim();
        if (text) {
          if (icCall) icSend({ type: 'ic-msg', to: sel ? sel.value : 'all', text: text.slice(0, 200) });
          else setTimeout(function () { say('Intercom is off - message shown here only'); }, 50);
        }
      } catch (e) {}
      return orig.apply(this, arguments);
    };
  })();

  restore();
  icRestore();
})();
