(() => {
  'use strict';

  const NAMES = { kb: 'Krolebelka', rika: 'Рика', saya: 'Сая', miki: 'Мики' };
  const CHAT_CLASS = { Krolebelka: 'me', 'Рика': 'rika', 'Сая': 'saya' };
  const SAVE_KEY = 'skazki_vetra_save';
  const ENDINGS_KEY = 'skazki_vetra_endings';
  const SOUND_KEY = 'skazki_vetra_sound';
  const TOTAL_ENDINGS = 3;
  const TYPE_MS = 22;

  const $ = (s) => document.querySelector(s);
  const el = {
    stage: $('#stage'), bg: $('#bg'), bgLayers: [...document.querySelectorAll('#bg .layer')],
    sprites: $('#sprites'), cg: $('#cg'), cgImg: $('#cg img'),
    box: $('#box'), name: $('#name'), text: $('#text'), next: $('#next'),
    choices: $('#choices'), chat: $('#chat'), chatBody: $('#chat .chat-body'),
    hud: $('#hud'), title: $('#title'), ending: $('#ending'),
  };

  /* ---------- script parsing ---------- */

  function parse(src) {
    const labels = {};
    const order = [];
    let current = null;
    let inChat = false;
    let lastChoice = null;

    for (const raw of src.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('//')) continue;

      if (line.startsWith('# ')) {
        const name = line.slice(2).trim();
        labels[name] = current = [];
        order.push(name);
        continue;
      }
      if (line === '@chat') { inChat = true; current.push({ type: 'chat' }); continue; }
      if (line === '@endchat') { inChat = false; current.push({ type: 'endchat' }); continue; }
      if (inChat) {
        const m = line.match(/^([^:]+):\s*(.*)$/);
        current.push({ type: 'chatmsg', who: m[1].trim(), text: m[2] });
        continue;
      }
      if (line.startsWith('- ')) {
        const m = line.slice(2).match(/^(.*?)\s*->\s*(\w+)\s*(?:\|\s*(.*))?$/);
        lastChoice.options.push({ text: m[1], target: m[2], effects: m[3] || '' });
        continue;
      }
      if (line.startsWith('@')) {
        const [cmd, ...rest] = line.slice(1).split(/\s+/);
        const args = rest.join(' ');
        const node = { type: cmd, args };
        if (cmd === 'choice') { node.options = []; lastChoice = node; }
        current.push(node);
        continue;
      }
      if (line.startsWith(':')) {
        current.push({ type: 'say', who: null, text: line.slice(1).trim() });
        continue;
      }
      const m = line.match(/^(\w+):\s*(.*?)(?:\s+\^(\w+))?$/);
      if (m) {
        current.push({ type: 'say', who: m[1], text: m[2], voice: m[3] || null });
        continue;
      }
      console.warn('Unparsed line:', line);
    }
    return { labels, order };
  }

  const script = parse(window.STORY);

  /* ---------- state ---------- */

  let state = freshState();
  let typing = null;
  let typingText = '';
  let waiting = false;
  let busy = false;

  function freshState() {
    return { label: 'start', i: 0, vars: {}, bg: null, night: false, sprites: {}, cg: null, music: null, chat: [] };
  }

  /* ---------- audio ---------- */

  let soundOn = localStorage.getItem(SOUND_KEY) !== 'off';
  const music = new Audio();
  music.loop = true;
  music.volume = 0.5;
  let voice = null;

  function playMusic(name) {
    if (state.music === name && !music.paused) return;
    state.music = name;
    if (!name || name === 'none') { fade(music, 0, () => music.pause()); return; }
    fade(music, 0, () => {
      music.src = `assets/music/${name}.m4a`;
      if (soundOn) { music.volume = 0; music.play().then(() => fade(music, 0.5)).catch(() => {}); }
    });
  }

  let fadeId = 0;

  /** Fades the volume to `to`; a newer fade cancels an older one. */
  function fade(audio, to, done) {
    const id = ++fadeId;
    const from = audio.volume;
    if (audio.paused || from === to) { audio.volume = to; done && done(); return; }
    const t0 = performance.now();
    const tick = () => {
      if (id !== fadeId) return;
      const k = Math.min(1, (performance.now() - t0) / 600);
      audio.volume = Math.min(1, Math.max(0, from + (to - from) * k));
      if (k < 1) requestAnimationFrame(tick); else done && done();
    };
    requestAnimationFrame(tick);
  }

  let audioCtx = null;

  /** Sound effects are synthesised: «wind» is a gust of filtered noise. */
  function playSfx(name) {
    if (!soundOn || name !== 'wind') return;
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = audioCtx;
    const seconds = 3.5;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    const t = ctx.currentTime;
    filter.frequency.setValueAtTime(300, t);
    filter.frequency.linearRampToValueAtTime(1400, t + 1.2);
    filter.frequency.linearRampToValueAtTime(500, t + seconds);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.5, t + 0.8);
    gain.gain.linearRampToValueAtTime(0.25, t + 2);
    gain.gain.linearRampToValueAtTime(0, t + seconds);
    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start();
  }

  function playVoice(id) {
    stopVoice();
    if (!soundOn || !id) return;
    voice = new Audio(`assets/voice/${id}.m4a`);
    voice.play().catch(() => {});
  }

  function stopVoice() { if (voice) { voice.pause(); voice = null; } }

  function setSound(on) {
    soundOn = on;
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
    $('#btn-sound').textContent = on ? '🔊' : '🔇';
    if (!on) { music.pause(); stopVoice(); }
    else if (state.music && state.music !== 'none') { music.volume = 0.5; music.play().catch(() => {}); }
  }

  /* ---------- visuals ---------- */

  function setImage(img, src) {
    img.classList.remove('placeholder');
    img.onerror = () => { img.removeAttribute('src'); img.classList.add('placeholder'); };
    img.src = src;
  }

  function showBg(name, night) {
    state.bg = name; state.night = !!night;
    el.bg.classList.toggle('night', !!night);
    const [a, b] = el.bgLayers;
    const front = a.classList.contains('on') ? a : b;
    const back = front === a ? b : a;
    if (name === 'black') { front.classList.remove('on'); back.classList.remove('on'); return; }
    if (front.dataset.name === name && front.classList.contains('on')) return;
    back.dataset.name = name;
    setImage(back, `assets/bg/${name}.webp`);
    back.classList.add('on');
    front.classList.remove('on');
  }

  function showCg(name) {
    state.cg = name;
    if (!name) { el.cg.classList.remove('on'); return; }
    setImage(el.cgImg, `assets/cg/${name}.webp`);
    el.cg.classList.add('on');
  }

  const baseOf = (name) => name.split('_')[0];

  function showSprite(name, emotion) {
    const base = baseOf(name);
    state.sprites[base] = `${name}_${emotion}`;
    renderSprites();
  }

  function hideSprite(name) {
    if (name === 'all') state.sprites = {};
    else delete state.sprites[baseOf(name)];
    renderSprites();
  }

  function renderSprites() {
    const keys = Object.keys(state.sprites);
    const slots = { 1: [50], 2: [30, 70], 3: [20, 50, 80] }[keys.length] || [];
    for (const img of [...el.sprites.children]) {
      if (!(img.dataset.base in state.sprites)) {
        img.classList.remove('on');
        setTimeout(() => img.remove(), 400);
        img.dataset.base = '';
      }
    }
    keys.forEach((base, i) => {
      let img = el.sprites.querySelector(`[data-base="${base}"]`);
      if (!img) {
        img = document.createElement('img');
        img.className = 'sprite';
        img.dataset.base = base;
        img.alt = '';
        img.style.left = `${slots[i]}%`;
        el.sprites.appendChild(img);
        requestAnimationFrame(() => img.classList.add('on'));
      }
      const src = `assets/sprites/${state.sprites[base]}.webp`;
      if (!img.src.endsWith(src)) img.src = src;
      img.style.left = `${slots[i]}%`;
    });
  }

  function dimExcept(who) {
    for (const img of el.sprites.children) {
      img.classList.toggle('dim', !!who && who !== 'kb' && img.dataset.base !== who);
    }
  }

  /* ---------- text ---------- */

  function say(node) {
    el.box.hidden = false;
    const who = node.who;
    el.name.textContent = who ? (NAMES[who] || who) : '';
    el.name.className = who || '';
    el.text.classList.toggle('narration', !who);
    dimExcept(who);
    playVoice(node.voice);
    typeText(node.text);
  }

  function typeText(text) {
    el.next.classList.add('hide');
    el.text.textContent = '';
    let n = 0;
    clearInterval(typing);
    typingText = text;
    typing = setInterval(() => {
      n += 1;
      el.text.textContent = text.slice(0, n);
      if (n >= text.length) finishTyping(text);
    }, TYPE_MS);
  }

  function finishTyping(text) {
    clearInterval(typing);
    el.text.textContent = text ?? typingText;
    typing = null;
    el.next.classList.remove('hide');
    waiting = true;
  }

  /* ---------- chat ---------- */

  function chatOpen(restore) {
    el.chat.hidden = false;
    el.box.hidden = true;
    if (!restore) { state.chat = []; el.chatBody.innerHTML = ''; }
  }

  function chatMessage(who, text, animate = true) {
    const div = document.createElement('div');
    div.className = `msg ${CHAT_CLASS[who] || ''}`;
    if (!animate) div.style.animation = 'none';
    div.innerHTML = `<b></b><span></span>`;
    div.querySelector('b').textContent = who;
    div.querySelector('span').textContent = text;
    el.chatBody.appendChild(div);
    el.chatBody.scrollTop = el.chatBody.scrollHeight;
  }

  /* ---------- logic ---------- */

  function value(token) {
    if (token in state.vars) return state.vars[token];
    if (/^-?\d+$/.test(token)) return Number(token);
    if (['rika', 'saya', 'delay'].includes(token)) return 0;
    return token;
  }

  function test(expr) {
    const m = expr.match(/^(\w+)\s*(>=|<=|==|>|<)\s*(\w+)$/);
    if (!m) return !!state.vars[expr.trim()];
    const a = value(m[1]); const b = value(m[3]);
    switch (m[2]) {
      case '>=': return a >= b;
      case '<=': return a <= b;
      case '==': return a == b; // eslint-disable-line eqeqeq
      case '>': return a > b;
      default: return a < b;
    }
  }

  function applyEffects(effects) {
    for (const part of effects.split(',')) {
      const m = part.trim().match(/^(\w+)([+-])(\d+)$/);
      if (m) state.vars[m[1]] = (state.vars[m[1]] || 0) + (m[2] === '+' ? 1 : -1) * Number(m[3]);
    }
  }

  function jump(label) { state.label = label; state.i = 0; }

  function current() {
    const list = script.labels[state.label];
    if (state.i < list.length) return list[state.i];
    const next = script.order[script.order.indexOf(state.label) + 1];
    if (!next) return null;
    jump(next);
    return current();
  }

  function save() {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  }

  /** Runs commands until one waits for the player. */
  function run() {
    busy = true;
    waiting = false;
    for (;;) {
      const node = current();
      if (!node) { busy = false; return; }
      switch (node.type) {
        case 'bg': {
          const [name, mode] = node.args.split(/\s+/);
          showBg(name, mode === 'night');
          state.i++; break;
        }
        case 'show': {
          const [name, emotion] = node.args.split(/\s+/);
          showSprite(name, emotion);
          state.i++; break;
        }
        case 'hide': hideSprite(node.args); state.i++; break;
        case 'cg': showCg(node.args); state.i++; break;
        case 'hidecg': showCg(null); state.i++; break;
        case 'music': playMusic(node.args); state.i++; break;
        case 'sfx': playSfx(node.args); state.i++; break;
        case 'set': {
          const [k, v] = node.args.split('=');
          state.vars[k.trim()] = v === undefined ? true : v.trim();
          state.i++; break;
        }
        case 'if': {
          const [expr, label] = node.args.split('->').map((s) => s.trim());
          if (test(expr)) jump(label); else state.i++;
          break;
        }
        case 'jump': jump(node.args.trim()); break;
        case 'chat': chatOpen(false); state.i++; break;
        case 'chatmsg':
          save();
          state.chat.push([node.who, node.text]);
          chatMessage(node.who, node.text);
          state.i++;
          waiting = true; busy = false;
          return;
        case 'endchat':
          el.chat.hidden = true; state.chat = []; state.i++;
          break;
        case 'say':
          save();
          say(node);
          state.i++;
          busy = false;
          return;
        case 'choice':
          save();
          showChoices(node);
          busy = false;
          return;
        case 'end':
          showEnding(node.args);
          busy = false;
          return;
        default:
          console.warn('Unknown command', node);
          state.i++;
      }
    }
  }

  function showChoices(node) {
    el.choices.innerHTML = '';
    el.choices.hidden = false;
    for (const opt of node.options) {
      const b = document.createElement('button');
      b.textContent = opt.text;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        el.choices.hidden = true;
        applyEffects(opt.effects);
        jump(opt.target);
        run();
      });
      el.choices.appendChild(b);
    }
  }

  function advance() {
    if (busy || !el.choices.hidden) return;
    if (typing) { finishTyping(); return; }
    if (!waiting) return;
    stopVoice();
    run();
  }

  /* ---------- screens ---------- */

  function endings() {
    try { return JSON.parse(localStorage.getItem(ENDINGS_KEY)) || []; } catch { return []; }
  }

  function showEnding(name) {
    const seen = endings();
    if (!seen.includes(name)) seen.push(name);
    localStorage.setItem(ENDINGS_KEY, JSON.stringify(seen));
    localStorage.removeItem(SAVE_KEY);
    el.box.hidden = true;
    $('#ending-name').textContent = name;
    $('#ending-count').textContent = `Открыто концовок: ${seen.length} из ${TOTAL_ENDINGS}`;
    el.ending.hidden = false;
  }

  function toTitle() {
    el.ending.hidden = true;
    el.box.hidden = true;
    el.chat.hidden = true;
    el.choices.hidden = true;
    el.hud.hidden = true;
    stopVoice();
    clearInterval(typing); typing = null;
    playMusic('title');
    el.title.hidden = false;
    $('#btn-continue').hidden = !localStorage.getItem(SAVE_KEY);
    const seen = endings();
    $('#endings').textContent = seen.length ? `Концовки: ${seen.length} из ${TOTAL_ENDINGS}` : '';
  }

  function begin(restored) {
    el.title.hidden = true;
    el.hud.hidden = false;
    state = restored || freshState();
    el.sprites.innerHTML = '';
    showCg(state.cg);
    if (state.bg) showBg(state.bg, state.night); else showBg('black');
    renderSprites();
    if (state.chat.length) {
      chatOpen(true);
      el.chatBody.innerHTML = '';
      for (const [w, t] of state.chat) chatMessage(w, t, false);
      state.chat.pop(); // the step being resumed adds it again
      el.chatBody.lastChild && el.chatBody.lastChild.remove();
    } else {
      el.chat.hidden = true;
    }
    const m = state.music; state.music = null;
    if (m) playMusic(m);
    run();
  }

  function preload() {
    const urls = new Set();
    for (const list of Object.values(script.labels)) {
      for (const n of list) {
        if (n.type === 'bg' && !n.args.startsWith('black')) urls.add(`assets/bg/${n.args.split(/\s+/)[0]}.webp`);
        if (n.type === 'cg') urls.add(`assets/cg/${n.args}.webp`);
        if (n.type === 'show') urls.add(`assets/sprites/${n.args.replace(/\s+/, '_')}.webp`);
      }
    }
    for (const u of urls) { const i = new Image(); i.src = u; }
  }

  /* ---------- wiring ---------- */

  el.stage.addEventListener('click', (e) => {
    if (e.target.closest('button') || !el.title.hidden || !el.ending.hidden) return;
    advance();
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && el.title.hidden && el.ending.hidden) { e.preventDefault(); advance(); }
  });
  $('#btn-start').addEventListener('click', () => { localStorage.removeItem(SAVE_KEY); begin(null); });
  $('#btn-continue').addEventListener('click', () => {
    try { begin(JSON.parse(localStorage.getItem(SAVE_KEY))); } catch { begin(null); }
  });
  $('#btn-again').addEventListener('click', toTitle);
  $('#btn-menu').addEventListener('click', () => { if (confirm('Выйти в меню? Прогресс сохранён.')) toTitle(); });
  $('#btn-sound').addEventListener('click', () => setSound(!soundOn));
  el.title.addEventListener('click', () => { if (soundOn && music.paused) playMusic('title'); }, { once: true });

  setSound(soundOn);
  preload();
  toTitle();
})();
