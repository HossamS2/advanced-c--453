/* ===== Advanced C · revision challenge (vanilla JS, no dependencies) ===== */
(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };

  /* ---------------- state ---------------- */
  var S = {
    mode: "full",
    order: [],
    idx: 0,
    answers: [],       // {q, pick, ok}
    score: 0,
    streak: 0,
    bestStreak: 0,
    startedAt: 0,
    tick: null,
    locked: false,
    sound: LS.get("advc.sound", true)
  };

  var el = {};
  ["screen-intro", "screen-quiz", "screen-report"].forEach(function (id) { el[id] = document.getElementById(id); });

  /* ---------------- helpers ---------------- */
  function show(screenId) {
    ["screen-intro", "screen-quiz", "screen-report"].forEach(function (id) {
      el[id].classList.toggle("is-active", id === screenId);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function shuffle(a) {
    var r = a.slice();
    for (var i = r.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = r[i]; r[i] = r[j]; r[j] = t; }
    return r;
  }

  function fmtTime(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var m = Math.floor(s / 60);
    s = s % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  /* ---------------- code highlighting ---------------- */
  var KEYWORDS = {
    "int": 1, "char": 1, "void": 1, "double": 1, "float": 1, "long": 1, "short": 1, "unsigned": 1,
    "signed": 1, "const": 1, "static": 1, "return": 1, "if": 1, "else": 1, "for": 1, "while": 1,
    "do": 1, "struct": 1, "typedef": 1, "sizeof": 1, "break": 1, "continue": 1, "switch": 1,
    "case": 1, "default": 1, "goto": 1, "extern": 1, "register": 1, "volatile": 1, "enum": 1, "union": 1
  };
  var FUNCS = { "printf": 1, "scanf": 1, "malloc": 1, "calloc": 1, "realloc": 1, "free": 1, "putchar": 1, "strlen": 1, "strcpy": 1 };

  function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function wrapOther(seg) {
    if (!/[A-Za-z0-9]/.test(seg)) return esc(seg);
    return '<bdi dir="ltr">' + esc(seg) + "</bdi>";
  }
  /* isolates Latin/code runs inside Arabic text so numbers and symbols keep their order */
  function rich(s) {
    var out = "", last = 0, m;
    var re = /([\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)*)/g;
    while ((m = re.exec(s)) !== null) {
      out += wrapOther(s.slice(last, m.index)) + esc(m[0]);
      last = re.lastIndex;
    }
    return out + wrapOther(s.slice(last));
  }
  function bidi(s) { return rich(s); }
  /* printed program output like "1 2" is literal: show it as a code chip so its spacing reads as intended */
  function ansVal(s) {
    var str = String(s);
    if (/[\s]/.test(str) && /^[\d\s.+\-]+$/.test(str)) return '<code class="ans-out" dir="ltr">' + esc(str) + "</code>";
    return bidi(s);
  }

  function highlight(code) {
    var re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[ \t]*[A-Za-z_]+)|([A-Za-z_]\w*)|(\d+)|([^\sA-Za-z0-9_]+)/g;
    var out = "", last = 0, m;
    while ((m = re.exec(code)) !== null) {
      out += esc(code.slice(last, m.index));
      last = re.lastIndex;
      var tok = m[0];
      if (m[1]) out += '<span class="tok-com">' + esc(tok) + "</span>";
      else if (m[2]) out += '<span class="tok-str">' + esc(tok) + "</span>";
      else if (m[3]) out += '<span class="tok-pp">' + esc(tok) + "</span>";
      else if (m[4]) {
        if (KEYWORDS[tok]) out += '<span class="tok-kw">' + esc(tok) + "</span>";
        else if (FUNCS[tok]) out += '<span class="tok-fn">' + esc(tok) + "</span>";
        else out += esc(tok);
      } else if (m[5]) out += '<span class="tok-num">' + esc(tok) + "</span>";
      else out += esc(tok);
    }
    out += esc(code.slice(last));
    return out;
  }

  /* ---------------- sound ---------------- */
  var actx = null;
  function tone(freq, dur, type, gain, delay) {
    if (!S.sound) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain || 0.08, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(actx.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) {}
  }
  function sndGood() { tone(660, 0.16, "sine", 0.07, 0); tone(990, 0.22, "sine", 0.06, 0.1); }
  function sndBad() { tone(220, 0.22, "triangle", 0.07, 0); tone(160, 0.28, "triangle", 0.06, 0.1); }
  function sndTick() { tone(520, 0.07, "sine", 0.035, 0); }

  /* ---------------- confetti ---------------- */
  var cvs = document.getElementById("confetti");
  var ctx = cvs.getContext("2d");
  var parts = [], raf = null, dpr = Math.min(window.devicePixelRatio || 1, 2);
  function sizeCanvas() {
    cvs.width = window.innerWidth * dpr;
    cvs.height = window.innerHeight * dpr;
  }
  sizeCanvas();
  window.addEventListener("resize", sizeCanvas);
  var COLORS = ["#e0f2fe", "#bae6fd", "#93c5fd", "#c4b5fd", "#fbbf24", "#f9a8d4"];

  function burst(x, y, n) {
    n = n || 26;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 2.2 + Math.random() * 6.2;
      parts.push({
        x: x * dpr, y: y * dpr,
        vx: Math.cos(a) * sp * dpr, vy: Math.sin(a) * sp * dpr - 2 * dpr,
        life: 1, size: (3 + Math.random() * 5) * dpr,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3
      });
    }
    if (!raf) raf = requestAnimationFrame(loop);
  }
  function rain(n) {
    var total = n || 90;
    var snowShare = 0.35 + Math.random() * 0.3;
    for (var i = 0; i < total; i++) {
      var isSnow = Math.random() < snowShare;
      parts.push({
        x: Math.random() * cvs.width, y: -20 * dpr - Math.random() * 200,
        vx: (Math.random() - 0.5) * (isSnow ? 1.1 : 2) * dpr,
        vy: (isSnow ? 0.8 + Math.random() * 1.2 : 1.6 + Math.random() * 3) * dpr,
        life: isSnow ? 1.25 : 1,
        size: (isSnow ? 6 + Math.random() * 7 : 3 + Math.random() * 5) * dpr,
        color: isSnow ? "#eaf6ff" : COLORS[(Math.random() * COLORS.length) | 0],
        snow: isSnow,
        rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * (isSnow ? 0.09 : 0.25)
      });
    }
    if (!raf) raf = requestAnimationFrame(loop);
  }
  function loop() {
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.vy += (p.snow ? 0.02 : 0.14) * dpr;
      p.vx *= 0.995;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      p.life -= 0.013;
      if (p.life <= 0 || p.y > cvs.height + 40) { parts.splice(i, 1); continue; }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.snow) {
        ctx.fillStyle = p.color;
        ctx.shadowColor = "rgba(200,235,255,.9)";
        ctx.shadowBlur = 8 * dpr;
        ctx.font = (p.size | 0) + "px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("\u2744", 0, 0);
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.62);
      }
      ctx.restore();
    }
    if (parts.length) raf = requestAnimationFrame(loop);
    else { raf = null; ctx.clearRect(0, 0, cvs.width, cvs.height); }
  }


  /* ---------------- mascot ---------------- */
  function mascotSVG(id) {
    return '<svg viewBox="0 0 140 140" width="112" height="112">' +
      '<defs>' +
      '<linearGradient id="mg-' + id + '" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#67e8f9"/><stop offset="100%" stop-color="#93c5fd"/></linearGradient>' +
      '<radialGradient id="mglow-' + id + '" cx="50%" cy="40%" r="60%">' +
      '<stop offset="0%" stop-color="#67e8f9" stop-opacity=".5"/><stop offset="100%" stop-color="#67e8f9" stop-opacity="0"/></radialGradient>' +
      '</defs>' +
      '<circle cx="70" cy="70" r="62" fill="url(#mglow-' + id + ')"/>' +
      '<g class="m-body">' +
      '<rect x="26" y="34" width="88" height="76" rx="26" fill="url(#mg-' + id + ')"/>' +
      '<rect x="26" y="34" width="88" height="76" rx="26" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>' +
      '<path d="M62 110 L70 124 L78 110 Z" fill="#93c5fd"/>' +
      '<line x1="70" y1="34" x2="70" y2="20" stroke="#bfdbfe" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="70" cy="16" r="5" fill="#fbbf24"/>' +
      '<g class="eyes"><circle cx="53" cy="66" r="8.5" fill="#0b1024"/><circle cx="87" cy="66" r="8.5" fill="#0b1024"/>' +
      '<circle cx="56" cy="63" r="2.6" fill="#fff"/><circle cx="90" cy="63" r="2.6" fill="#fff"/></g>' +
      '<g class="eyes-happy"><path d="M45 68 q8 -10 16 0" stroke="#0b1024" stroke-width="4" fill="none" stroke-linecap="round"/>' +
      '<path d="M79 68 q8 -10 16 0" stroke="#0b1024" stroke-width="4" fill="none" stroke-linecap="round"/></g>' +
      '<path class="mouth-smile" d="M55 86 q15 12 30 0" stroke="#0b1024" stroke-width="4" fill="none" stroke-linecap="round"/>' +
      '<path class="mouth-frown" d="M55 92 q15 -12 30 0" stroke="#0b1024" stroke-width="4" fill="none" stroke-linecap="round"/>' +
      '<ellipse class="sweat" cx="112" cy="52" rx="5" ry="7" fill="#93c5fd"/>' +
      '</g>' +
      '<g class="sparkles"><path d="M118 26 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" fill="#fbbf24"/>' +
      '<path d="M22 44 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5 z" fill="#a7f3d0"/></g>' +
      '</svg>';
  }
  function seedMascots() {
    [["heroMascot", "hero"], ["fbMascot", "fb"]].forEach(function (pair) {
      var host = document.getElementById(pair[0]);
      if (host) host.innerHTML = mascotSVG(pair[1]);
    });
  }

  /* ---------------- snow ---------------- */
  var snowCvs = document.getElementById("snow");
  var sctx = snowCvs.getContext("2d");
  var flakes = [], snowRaf = null, reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function sizeSnow() {
    snowCvs.width = window.innerWidth * dpr;
    snowCvs.height = window.innerHeight * dpr;
  }
  function seedSnow() {
    var n = window.innerWidth < 620 ? 42 : (window.innerWidth < 1100 ? 64 : 88);
    flakes = [];
    for (var i = 0; i < n; i++) {
      flakes.push({
        x: Math.random() * snowCvs.width,
        y: Math.random() * snowCvs.height,
        r: (0.9 + Math.random() * 2.3) * dpr,
        sp: (0.22 + Math.random() * 0.85) * dpr,
        drift: (Math.random() - 0.5) * 0.45 * dpr,
        a: 0.18 + Math.random() * 0.45,
        ph: Math.random() * 6.28
      });
    }
  }
  function drawSnow(t) {
    sctx.clearRect(0, 0, snowCvs.width, snowCvs.height);
    sctx.fillStyle = "#e8f6ff";
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      if (!reduceMotion) {
        f.y += f.sp;
        f.x += f.drift + Math.sin(t / 2600 + f.ph) * 0.35 * dpr;
        if (f.y - f.r > snowCvs.height) { f.y = -f.r * 2; f.x = Math.random() * snowCvs.width; }
        if (f.x < -10) f.x = snowCvs.width + 10;
        if (f.x > snowCvs.width + 10) f.x = -10;
      }
      sctx.globalAlpha = f.a;
      sctx.beginPath();
      sctx.arc(f.x, f.y, f.r, 0, 6.2832);
      sctx.fill();
    }
    sctx.globalAlpha = 1;
    if (!reduceMotion) snowRaf = requestAnimationFrame(drawSnow);
  }
  function startSnow() {
    sizeSnow(); seedSnow();
    if (snowRaf) cancelAnimationFrame(snowRaf);
    snowRaf = null;
    drawSnow(0);
  }

  /* ---------------- background tokens ---------------- */
  var TOKENS = ["int *p", "&x", "*(a+i)", "malloc", "free", "f(n-1)", "sizeof", "char s[]",
    "static int", "**q", "realloc", "return 1", "a[i]", "NULL", "calloc", "#define", "const int *", "putchar"];
  function seedTokens() {
    var box = document.getElementById("tokens");
    var frag = document.createDocumentFragment();
    for (var i = 0; i < 14; i++) {
      var s = document.createElement("span");
      s.textContent = TOKENS[i % TOKENS.length];
      s.dir = "ltr";
      s.style.left = (Math.random() * 92) + "%";
      s.style.top = (12 + Math.random() * 78) + "%";
      s.style.animationDuration = (11 + Math.random() * 12) + "s";
      s.style.animationDelay = (-Math.random() * 14) + "s";
      s.style.fontSize = (11 + Math.random() * 3).toFixed(1) + "px";
      frag.appendChild(s);
    }
    box.appendChild(frag);
  }

  /* ---------------- intro ---------------- */
  function renderTracks() {
    var grid = document.getElementById("trackGrid");
    var counts = {};
    QUESTIONS.forEach(function (q) { counts[q.topic] = (counts[q.topic] || 0) + 1; });
    grid.innerHTML = Object.keys(TOPICS).map(function (k) {
      var t = TOPICS[k];
      if (!counts[k]) return "";
      return '<li><span class="track-dot" style="color:' + t.color + ';background:' + t.color + '"></span>' +
        '<span class="track-txt"><b class="track-name">' + t.name + '</b>' +
        '<span class="track-en">' + t.short + " · " + counts[k] + "</span></span></li>";
    }).join("");
  }

  function paintBest() {
    var best = LS.get("advc.best", 0);
    if (best > 0) {
      document.getElementById("bestPill").hidden = false;
      document.getElementById("bestVal").textContent = best + "%";
      var bl = document.getElementById("bestLine");
      bl.hidden = false;
      bl.innerHTML = "أفضل نتيجة ليك لحد دلوقتي: <bdi dir=\"ltr\">" + best + "%</bdi>";
    }
  }

  /* ---------------- quiz flow ---------------- */
  function buildOrder(mode) {
    if (mode === "quick") {
      var picked = [];
      var byLevel = { 1: [], 2: [], 3: [] };
      QUESTIONS.forEach(function (q) { byLevel[q.level].push(q); });
      picked = shuffle(byLevel[1]).slice(0, 3).concat(shuffle(byLevel[2]).slice(0, 4), shuffle(byLevel[3]).slice(0, 3));
      var ids = {};
      picked.forEach(function (q) { ids[q.id] = 1; });
      return QUESTIONS.filter(function (q) { return ids[q.id]; });
    }
    if (mode === "wrong") {
      var wrong = LS.get("advc.wrong", []);
      var list = QUESTIONS.filter(function (q) { return wrong.indexOf(q.id) !== -1; });
      return list.length ? list : QUESTIONS.slice();
    }
    return QUESTIONS.slice();
  }

  function start(mode) {
    S.mode = mode || "full";
    S.order = buildOrder(S.mode);
    S.idx = 0; S.answers = []; S.score = 0; S.streak = 0; S.bestStreak = 0;
    S.startedAt = Date.now();
    document.getElementById("qTotal").textContent = S.order.length;
    buildSegs();
    setMood("idle");
    show("screen-quiz");
    renderQuestion();
    if (S.tick) clearInterval(S.tick);
    S.tick = setInterval(function () {
      document.getElementById("timerVal").textContent = fmtTime(Date.now() - S.startedAt);
    }, 500);
    document.getElementById("timerVal").textContent = "00:00";
    var lStart = pline("start");
    if (lStart) setTimeout(function () { toast(lStart, 3400); }, 780);
  }


  /* ---------------- segmented progress ---------------- */
  function buildSegs() {
    var segs = document.getElementById("segs");
    if (!segs) return;
    segs.innerHTML = "";
    for (var i = 0; i < S.order.length; i++) {
      var sp = document.createElement("span");
      sp.className = "seg";
      segs.appendChild(sp);
    }
    paintSegs();
  }
  function paintSegs() {
    var segs = document.getElementById("segs");
    if (!segs) return;
    var kids = segs.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      k.className = "seg";
      var ans = S.answers[i];
      if (ans) k.classList.add(ans.ok ? "done" : "bad");
      else if (i === S.idx) k.classList.add("now");
    }
  }

  function setMood(m) {
    ["heroMascot", "fbMascot"].forEach(function (id) {
      var mas = document.getElementById(id);
      if (!mas) return;
      mas.classList.remove("mood-idle", "mood-happy", "mood-sad");
      mas.classList.add("mood-" + m);
    });
  }

  function renderQuestion() {
    var q = S.order[S.idx];
    if (!q) return finish();
    S.locked = false;

    document.getElementById("qIndex").textContent = S.idx + 1;
    document.getElementById("scoreVal").textContent = S.score;
    var streakChip = document.getElementById("streakChip");
    if (S.streak >= 2) { streakChip.hidden = false; document.getElementById("streakVal").textContent = S.streak; }
    else streakChip.hidden = true;

    var pct = Math.round((S.idx / S.order.length) * 100);
    document.getElementById("progressFill").style.width = pct + "%";
    document.getElementById("progressBar").setAttribute("aria-valuenow", String(pct));

    var t = TOPICS[q.topic];
    var chip = document.getElementById("qTopic");
    chip.textContent = t.name;
    chip.style.color = t.color;
    chip.style.background = hexA(t.color, 0.12);

    var lv = document.getElementById("qLevel");
    lv.innerHTML = [1, 2, 3].map(function (n) { return '<i class="' + (n <= q.level ? "on" : "") + '"></i>'; }).join("");

    var src = document.getElementById("qSrc");
    src.className = "tag " + (q.src === "file" ? "tag-file" : "tag-new");
    src.textContent = q.src === "file" ? "من ملفاتك" : "سؤال جديد";

    document.getElementById("qTitle").innerHTML = rich(q.title);
    document.getElementById("qPrompt").innerHTML = rich(q.prompt);

    var wrap = document.getElementById("qCodeWrap");
    if (q.code) { wrap.hidden = false; document.getElementById("qCode").innerHTML = highlight(q.code); }
    else wrap.hidden = true;

    var box = document.getElementById("qOptions");
    box.innerHTML = q.opts.map(function (text, i) {
      return '<button class="opt" type="button" data-i="' + i + '">' +
        '<span class="opt-key">' + "ABCD"[i] + "</span>" +
        '<span class="opt-text">' + bidi(text) + "</span>" +
        '<span class="opt-mark" aria-hidden="true"></span></button>';
    }).join("");
    Array.prototype.forEach.call(box.children, function (b) {
      b.addEventListener("click", function () { pick(parseInt(b.dataset.i, 10), b); });
    });

    var fb = document.getElementById("feedback");
    fb.hidden = true;
    fb.className = "feedback";
    document.getElementById("nextBtn").disabled = true;
    document.getElementById("nextLabel").textContent = (S.idx === S.order.length - 1) ? "شوف التقرير" : "السؤال اللي بعده";
    paintSegs();
    document.getElementById("qCard").classList.remove("shake");
    document.getElementById("qCard").style.animation = "none";
    void document.getElementById("qCard").offsetWidth;
    document.getElementById("qCard").style.animation = "";
  }

  function hexA(hex, a) {
    var h = hex.replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return "rgba(" + r + "," + g + "," + b + "," + a + ")";
  }

  function pick(i, btn) {
    if (S.locked) return;
    S.locked = true;
    var q = S.order[S.idx];
    var ok = i === q.ans;

    Array.prototype.forEach.call(document.getElementById("qOptions").children, function (b) {
      var bi = parseInt(b.dataset.i, 10);
      b.disabled = true;
      if (bi === q.ans) { b.classList.add("is-correct"); b.querySelector(".opt-mark").textContent = "✓"; }
      if (bi === i && !ok) { b.classList.add("is-wrong"); b.querySelector(".opt-mark").textContent = "✕"; }
      if (bi !== q.ans && bi !== i) b.classList.add("is-dim");
    });
    btn.classList.add("pop");

    if (ok) {
      S.streak += 1;
      S.bestStreak = Math.max(S.bestStreak, S.streak);
      S.score += 10 + Math.min(S.streak, 5) * 2;
      setMood("happy");
      sndGood();
      rain(16);
      if (S.streak === 3 || S.streak === 5 || S.streak === 8) rain(46);
    } else {
      S.streak = 0;
      setMood("sad");
      sndBad();
      var card = document.getElementById("qCard");
      card.classList.add("shake");
      setTimeout(function () { card.classList.remove("shake"); }, 460);
    }

    S.answers.push({ q: q, pick: i, ok: ok });
    paintSegs();
    document.getElementById("scoreVal").textContent = S.score;
    var sc = document.getElementById("streakChip");
    if (S.streak >= 2) {
      sc.hidden = false;
      document.getElementById("streakVal").textContent = S.streak;
      sc.classList.remove("bump"); void sc.offsetWidth; sc.classList.add("bump");
    }

    var pctDone = Math.round(((S.idx + 1) / S.order.length) * 100);
    document.getElementById("progressFill").style.width = pctDone + "%";
    document.getElementById("progressBar").setAttribute("aria-valuenow", String(pctDone));

    var fb = document.getElementById("feedback");
    fb.hidden = false;
    fb.className = "feedback " + (ok ? "good" : "bad");
    document.getElementById("fbBadge").textContent = ok ? "صح ✓" : "غلط ✕";
    document.getElementById("fbAnswer").innerHTML = "الإجابة الصح: " + "ABCD"[q.ans] + " · " + ansVal(q.opts[q.ans]);
    document.getElementById("fbWhy").innerHTML = rich(q.why);
    document.getElementById("fbTrap").innerHTML = q.trap ? rich("خد بالك: " + q.trap) : "";

    var noteEl = document.getElementById("fbPerson");
    var note = null;
    if (ok) {
      var key = S.streak === 3 ? "s3" : (S.streak === 5 ? "s5" : (S.streak === 8 ? "s8" : null));
      if (key) note = pline(key);
    }
    if (!note && S.order.length > 4 && (S.idx + 1) === Math.ceil(S.order.length / 2)) note = pline("half");
    if (noteEl) {
      if (note) { noteEl.innerHTML = note; noteEl.hidden = false; }
      else { noteEl.innerHTML = ""; noteEl.hidden = true; }
    }
    document.getElementById("nextBtn").disabled = false;
    document.getElementById("nextBtn").focus({ preventScroll: true });
  }

  function next() {
    if (!S.locked) return;
    sndTick();
    S.idx += 1;
    if (S.idx >= S.order.length) { finish(); return; }
    renderQuestion();
  }

  /* ---------------- report ---------------- */
  var FOCUS_TEXT = {
    pointers: "المؤشرات: ارسم الذاكرة على ورقة (اسم، عنوان، قيمة) وامشي كل سطر بالترتيب. ركّز على *p++ ضد (*p)++، والمؤشر لمؤشر، و sizeof جوه الدالة.",
    recursion: "الريكيرجن: اكتب الحالة الأساسية الأول، وبعدين شوف الستاك بترتيب النزول والرجوع. أي كود بعد النداء المتكرر بيتنفّذ بالعكس.",
    arrays: "المصفوفات: a[i] هي *(a + i)، والمصفوفة بتتحول لمؤشر لما تدخل في تعبير أو تتبعت لدالة. ده أصل معظم الأسئلة.",
    strings: "النصوص: افتكر الـ '\\0' في الآخر دايمًا. مصفوفة حروف تتعدل، ومؤشر على نص ثابت ميتعدلش.",
    functions: "الدوال والنطاق: القيمة بتتبعت نسخة، والعنوان هو اللي بيسمح بالتعديل. و static بتتعمل مرة واحدة وعايشة طول البرنامج.",
    memory: "الذاكرة الديناميكية: كل malloc معاها free، و realloc في مؤشر مؤقت، وبعد free خلي المؤشر NULL.",
    macros: "الماكروز: أقواس حول كل معامل وحول الجسم كله، وخد بالك من i++ جوّه الماكرو.",
    basics: "الأساسيات: القسمة الصحيحة، signed ضد unsigned، و scanf محتاج عناوين. دي أسئلة بتتكرر كتير."
  };

  function finish() {
    if (S.tick) { clearInterval(S.tick); S.tick = null; }
    var total = S.answers.length;
    var correct = S.answers.filter(function (a) { return a.ok; }).length;
    var pct = total ? Math.round((correct / total) * 100) : 0;
    var ms = Date.now() - S.startedAt;

    var best = LS.get("advc.best", 0);
    if (pct > best) { LS.set("advc.best", pct); best = pct; }
    LS.set("advc.wrong", S.answers.filter(function (a) { return !a.ok; }).map(function (a) { return a.q.id; }));

    renderReport({ total: total, correct: correct, pct: pct, ms: ms, best: best });
    show("screen-report");
    if (pct >= 70) setTimeout(function () { rain(120); }, 260);

    paintBest();
  }

  function gradeOf(pct) {
    if (pct >= 90) return { t: "وحش Advanced C", v: "إجاباتك شبه مضمونة في الامتحان. راجع الغلط البسيط بس واقفل الموضوع." };
    if (pct >= 75) return { t: "قوي جدًا", v: "أساسك ثابت. الباقي تفاصيل صغيرة في المؤشرات والستاك، وسهلة تتظبط." };
    if (pct >= 60) return { t: "على الطريق", v: "فاهم الفكرة العامة، ومحتاج تثبيت الحالات اللي فيها لعب. خد المحورين الضعاف دول بالترتيب." };
    if (pct >= 40) return { t: "محتاج مراجعة", v: "الأساس موجود، بس التفاصيل لسه بتتوه. راجع من تحت: المؤشرات من الصفر، وبعدها الريكيرجن." };
    return { t: "لسه في الأول", v: "متقلقش، ده بداية كويسة. ابدأ بالمؤشرات والريكيرجن من الأول، وبعدها ارجع للتحدي تاني." };
  }

  function renderReport(r) {
    var g = gradeOf(r.pct);
    document.getElementById("repPercent").innerHTML = '<bdi dir="ltr">' + r.pct + "%</bdi>";
    document.getElementById("repScore").textContent = r.correct + " / " + r.total;
    document.getElementById("repTitle").textContent = g.t;
    document.getElementById("repVerdict").textContent = g.v;

    document.getElementById("repStats").innerHTML =
      '<div class="stat good"><b>' + r.correct + '</b><span>صح</span></div>' +
      '<div class="stat bad"><b>' + (r.total - r.correct) + '</b><span>غلط</span></div>' +
      '<div class="stat"><b>' + S.score + '</b><span>نقطة</span></div>' +
      '<div class="stat gold"><b>' + S.bestStreak + '</b><span>أطول ستريك</span></div>' +
      '<div class="stat"><b>' + fmtTime(r.ms) + '</b><span>الوقت</span></div>';

    var ring = document.getElementById("ringFg");
    var C = 2 * Math.PI * 84;
    ring.style.strokeDasharray = C;
    ring.style.strokeDashoffset = C;
    requestAnimationFrame(function () {
      setTimeout(function () { ring.style.strokeDashoffset = C * (1 - r.pct / 100); }, 80);
    });

    // topic breakdown
    var agg = {};
    S.answers.forEach(function (a) {
      var k = a.q.topic;
      if (!agg[k]) agg[k] = { c: 0, t: 0 };
      agg[k].t += 1;
      if (a.ok) agg[k].c += 1;
    });
    var rows = Object.keys(agg).map(function (k) {
      return { k: k, pct: Math.round((agg[k].c / agg[k].t) * 100), c: agg[k].c, t: agg[k].t };
    }).sort(function (a, b) { return a.pct - b.pct; });

    document.getElementById("topicBars").innerHTML = rows.map(function (row) {
      var t = TOPICS[row.k];
      return '<li class="tb-row">' +
        '<span class="tb-name"><span class="track-dot" style="color:' + t.color + ';background:' + t.color + '"></span>' + t.name + '</span>' +
        '<span class="tb-val">' + row.c + "/" + row.t + " · " + row.pct + "%</span>" +
        '<span class="tb-track"><span class="tb-fill" data-w="' + row.pct + '" style="background:linear-gradient(90deg,' + t.color + ',' + hexA(t.color, .55) + ')"></span></span>' +
        '</li>';
    }).join("");
    setTimeout(function () {
      Array.prototype.forEach.call(document.querySelectorAll(".tb-fill"), function (f) {
        f.style.width = f.dataset.w + "%";
      });
    }, 120);

    // focus list
    var weak = rows.filter(function (x) { return x.pct < 70; });
    var focus = (weak.length ? weak : rows).slice(0, 3);
    document.getElementById("focusList").innerHTML = focus.map(function (x) {
      return "<li><span>" + rich(FOCUS_TEXT[x.k]) + "</span></li>";
    }).join("");

    // wrong answers review
    var wrong = S.answers.filter(function (a) { return !a.ok; });
    var rl = document.getElementById("reviewList");
    if (!wrong.length) {
      rl.innerHTML = '<p class="rev-line" style="color:var(--green)">مفيش غلط — كل الإجابات صح. جرّب التحدي الكامل أو السريع تاني بسرعة مختلفة.</p>';
      document.getElementById("wrongOnlyBtn").hidden = true;
    } else {
      document.getElementById("wrongOnlyBtn").hidden = false;
      rl.innerHTML = wrong.map(function (a, i) {
        var q = a.q;
        return '<details class="rev">' +
          '<summary><span class="rev-no">' + (i + 1) + '</span>' +
          '<span class="rev-q">' + rich(q.title + " · " + q.prompt) + '</span>' +
          '<span class="rev-x">✕</span></summary>' +
          '<div class="rev-body">' +
          '<div class="rev-line yours">إجابتك: ' + "ABCD"[a.pick] + " · " + bidi(q.opts[a.pick]) + '</div>' +
          '<div class="rev-line right">الصح: ' + "ABCD"[q.ans] + " · " + bidi(q.opts[q.ans]) + '</div>' +
          '<div class="rev-why">' + rich(q.why) + '</div>' +
          (q.trap ? '<div class="rev-trap">' + rich("خد بالك: " + q.trap) + '</div>' : "") +
          "</div></details>";
      }).join("");
    }

    var note = S.answers.length < S.order.length
      ? " · أكملت " + S.answers.length + " من " + S.order.length + " سؤال"
      : "";
    document.getElementById("repFoot").innerHTML =
      rich("أفضل نتيجة ليك: " + r.best + "% · " + r.total + " سؤال في " + fmtTime(r.ms) + note);
  }

  function shareResult() {
    var total = S.answers.length;
    var correct = S.answers.filter(function (a) { return a.ok; }).length;
    var pct = total ? Math.round((correct / total) * 100) : 0;
    var g = gradeOf(pct);
    var text = "جبت " + correct + "/" + total + " (" + pct + "%) في تحدي Advanced C · " + g.t + " · " + S.score + " نقطة" + (P ? " · " + P.name : "");
    var btn = document.getElementById("shareBtn");
    if (navigator.share) {
      navigator.share({ title: "تحدي Advanced C", text: text, url: location.href }).catch(function () {});
      return;
    }
    var done = function () {
      var old = btn.textContent;
      btn.textContent = "اتنسخت ✓";
      setTimeout(function () { btn.textContent = old; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + " " + location.href).then(done, done);
    } else { done(); }
  }

  /* ---------------- personalization (assets/person.js, optional) ---------------- */
  var P = window.PERSON || null;

  function buildLetters(node, name) {
    if (!node) return;
    node.innerHTML = "";
    for (var i = 0; i < name.length; i++) {
      var sp = document.createElement("span");
      var ch = name.charAt(i);
      if (ch === " ") { sp.className = "sp"; sp.textContent = "\u00a0"; }
      else { sp.textContent = ch; }
      sp.style.setProperty("--i", String(i));
      node.appendChild(sp);
    }
  }

  function fitSplashName() {
    var el = document.querySelector(".splash-name");
    if (!el) return;
    var host = el.parentNode;
    el.style.fontSize = "";
    var avail = Math.min((host.clientWidth || window.innerWidth) - 8, window.innerWidth - 64);
    var fs = parseFloat(getComputedStyle(el).fontSize) || 40;
    var w = el.scrollWidth;
    if (avail > 0 && w > avail) {
      el.style.fontSize = Math.max(17, Math.floor(fs * avail * 0.97 / w)) + "px";
    }
  }

  function applyPerson() {
    if (!P) return;
    document.title = "Advanced C · " + P.name;
    var r = document.documentElement.style;
    if (P.a1) {
      r.setProperty("--cyan", P.a1);
      r.setProperty("--violet", P.a2 || P.a1);
      r.setProperty("--purple", P.a3 || P.a2 || P.a1);
      r.setProperty("--grad", "linear-gradient(120deg," + P.a1 + "," + (P.a2 || P.a1) + " 55%," + (P.a3 || P.a2 || P.a1) + ")");
    }
    if (P.hue) r.setProperty("--bg-hue", P.hue + "deg");
    var stops = document.querySelectorAll("#ringGrad stop");
    if (stops.length === 3) {
      stops[0].setAttribute("stop-color", P.a1 || "#67e8f9");
      stops[1].setAttribute("stop-color", P.a2 || "#93c5fd");
      stops[2].setAttribute("stop-color", P.a3 || "#c4b5fd");
    }
    var kick = document.getElementById("splashKicker");
    if (kick) { kick.hidden = true; kick.textContent = ""; }
    buildLetters(document.getElementById("splashName"), P.name);
    var cred = document.getElementById("splashCredit");
    if (cred) { cred.innerHTML = 'Created By <b>Hossam Mahmoud</b>'; cred.hidden = false; }
    var pill = document.getElementById("personPill");
    if (pill) { pill.textContent = P.badge || P.name; pill.hidden = false; }
    fitSplashName();
    window.addEventListener("resize", fitSplashName);
    var hh = document.getElementById("heroHello");
    if (hh && P.hello) { hh.innerHTML = P.hello; hh.hidden = false; }
    var rh = document.getElementById("repHello");
    if (rh && P.reportHello) { rh.innerHTML = P.reportHello; rh.hidden = false; }
    var rn = document.getElementById("repNote");
    if (rn && pline("done")) { rn.innerHTML = pline("done"); rn.hidden = false; }
  }

  function placeToast() {
    var bar = document.querySelector(".topbar");
    if (!bar) return;
    var h = Math.round(bar.getBoundingClientRect().height) + 12;
    document.documentElement.style.setProperty("--toast-top", h + "px");
  }

  function toast(html, ms) {
    placeToast();
    var wrap = document.getElementById("toastWrap");
    if (!wrap) return;
    document.documentElement.classList.add("toast-on");
    var t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = html;
    wrap.appendChild(t);
    while (wrap.children.length > 2) wrap.removeChild(wrap.firstChild);
    setTimeout(function () {
      t.classList.add("is-out");
      setTimeout(function () {
        if (t.parentNode) t.parentNode.removeChild(t);
        if (!wrap.children.length) document.documentElement.classList.remove("toast-on");
      }, 480);
    }, ms || 2900);
  }

  var taps = 0, tapTimer = null;
  function bindSurprise() {
    var m = document.getElementById("heroMascot");
    if (!m || !P || !P.surprise) return;
    m.style.cursor = "pointer";
    m.addEventListener("click", function () {
      taps += 1;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(function () { taps = 0; }, 1400);
      if (taps >= 3) {
        taps = 0;
        toast(P.surprise, 5200);
        rain(70);
      }
    });
  }

  function pline(key) {
    return (P && P.lines && P.lines[key]) ? P.lines[key] : null;
  }


  /* ---------------- splash ---------------- */
  function runSplash() {
    var sp = document.getElementById("splash");
    if (!sp) return;
    var seen = false;
    try { seen = sessionStorage.getItem("advc.splash") === "1"; } catch (e) {}
    if (seen) { sp.remove(); return; }
    var reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    document.documentElement.classList.add("splash-lock");
    var closing = false;
    function close() {
      if (closing) return;
      closing = true;
      sp.classList.add("is-out");
      document.documentElement.classList.remove("splash-lock");
      try { sessionStorage.setItem("advc.splash", "1"); } catch (e) {}
      setTimeout(function () { sp.remove(); }, reduce ? 240 : 700);
    }
    setTimeout(close, reduce ? 1500 : 3300);
    sp.addEventListener("click", close);
    sp.addEventListener("keydown", function (e) { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") close(); });
  }

  /* ---------------- wiring ---------------- */
  function init() {
    applyPerson();
    bindSurprise();
    placeToast();
    window.addEventListener("resize", placeToast);
    runSplash();
    seedMascots();
    startSnow();
    window.addEventListener("resize", function () { startSnow(); });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        if (snowRaf) { cancelAnimationFrame(snowRaf); snowRaf = null; }
      } else if (!snowRaf) {
        drawSnow(0);
      }
    });
    renderTracks();
    paintBest();
    seedTokens();

    document.getElementById("startFull").addEventListener("click", function () { start("full"); });
    document.getElementById("startQuick").addEventListener("click", function () { start("quick"); });
    document.getElementById("nextBtn").addEventListener("click", next);
    document.getElementById("quitBtn").addEventListener("click", function () {
      if (S.answers.length === 0) { show("screen-intro"); return; }
      finish();
    });
    document.getElementById("retryBtn").addEventListener("click", function () { start("full"); });
    document.getElementById("wrongOnlyBtn").addEventListener("click", function () {
      var wrong = LS.get("advc.wrong", []);
      if (!wrong.length) return;
      start("wrong");
    });
    document.getElementById("shareBtn").addEventListener("click", shareResult);

    var sBtn = document.getElementById("soundBtn");
    sBtn.setAttribute("aria-pressed", S.sound ? "true" : "false");
    sBtn.addEventListener("click", function () {
      S.sound = !S.sound;
      LS.set("advc.sound", S.sound);
      sBtn.setAttribute("aria-pressed", S.sound ? "true" : "false");
      if (S.sound) sndTick();
    });

    document.addEventListener("keydown", function (e) {
      if (!el["screen-quiz"].classList.contains("is-active")) return;
      var k = e.key;
      if (k >= "1" && k <= "4") {
        var i = parseInt(k, 10) - 1;
        var btn = document.querySelector('.opt[data-i="' + i + '"]');
        if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
      } else if (k === "Enter" || k === "ArrowLeft" || k === " ") {
        var nb = document.getElementById("nextBtn");
        if (!nb.disabled) { e.preventDefault(); next(); }
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
