// Mixes engines, tyres, impacts, weather and nature.
import { clamp, createRandom, lerp, smoothstep } from '../core/math.js';
import { SOUND_CLIPS } from './sound-clips.js';

const RPM_STEPS = [900, 1400, 2000, 2800, 3700, 4700, 5800, 7000];

// Character of every car: engine loudness, backfires, turbo, gear whine and pitch; blowoff = sound of the
// turbo dump valve.
const ENGINE_SOUNDS = {
  rimba: { volume: 1, backfire: 1, turbo: 1, whine: 1, wheel: 1 },
  elang: { volume: 1, backfire: 0.8, turbo: 1.1, whine: 0.8, wheel: 1 },
  badak: { volume: 1.05, backfire: 0.3, turbo: 0, whine: 0.45, wheel: 1.2 },
  kancil: { volume: 1, backfire: 0.22, turbo: 0, whine: 0.3, wheel: 0.85 },
  ajag: { volume: 1.04, backfire: 0.55, turbo: 1.45, whine: 0.85, wheel: 1, blowoff: 'hiss' },
};

function hasEngineSound(id) {
  return SOUND_CLIPS['engine-' + id] ? 'engine-' + id : 'engine-elang';
}

// Teeth of the drive gear per ratio, which sets the pitch of the whine.
const GEAR_TEETH = [0, 13, 16, 18, 20, 22, 24];
const BASE_FILES = ['tyres', 'whine', 'effects', 'wildlife', 'extra'];

function variantPicker(v) {
  let n = 0;
  return () => {
    let k = (Math.random() * v) | 0;
    if (k === n) {
      k = (k + 1) % v;
    }

    n = k;
    return k + 1;
  };
}

const pickers = {
  impact: variantPicker(3),
  wood: variantPicker(2),
  planks: variantPicker(2),
  rock: variantPicker(5),
  splash: variantPicker(3),
  gearshift: variantPicker(2),
  blowoff: variantPicker(2),
  bird: variantPicker(4),
  frog: variantPicker(4),
  wiper: variantPicker(2),
  hiss: variantPicker(2),
};

function fileOf(k) {
  return /^thunder/.test(k)
    ? 'thunder'
    : /^(bird|frog|cheering)/.test(k)
      ? 'wildlife'
      : /^(wiper|click|hiss|panel|service|shutter)/.test(k)
        ? 'extra'
        : 'effects';
}

export class AudioEngine {
  constructor(context, vol) {
    this.context = context;
    const x = context;

    const G = (v, to) => {
      const g = x.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };

    this.createGain = G;
    this.volume = { engine: 0.8, tyres: 0.8, nature: 0.8, nav: 0.9, ...vol };

    // Master chain: gentle glue compression, then a peak limiter.
    const lim = x.createDynamicsCompressor();
    lim.threshold.value = -4;
    lim.knee.value = 3;
    lim.ratio.value = 16;
    lim.attack.value = 0.002;
    lim.release.value = 0.09;

    // Peaks that pass the limiter are rounded off and never exceed 0 dBFS.
    const pp = x.createWaveShaper();
    const kv = new Float32Array(1025);
    const pg = G(0.5, pp);

    for (let i = 0; i < 1025; i++) {
      const v = (i / 512 - 1) * 2;
      const a = Math.abs(v);
      kv[i] = Math.sign(v) * (a < 0.8 ? a : 0.8 + 0.185 * Math.tanh((a - 0.8) / 0.185));
    }

    pp.curve = kv;
    pp.connect(x.destination);
    this.end = pp;
    lim.connect(pg);
    const cp = x.createDynamicsCompressor();
    cp.threshold.value = -17;
    cp.knee.value = 12;
    cp.ratio.value = 2;
    cp.attack.value = 0.012;
    cp.release.value = 0.22;
    cp.connect(lim);
    this.master = G(0, cp);
    this.out = lim;

    // Inside the cabin the whole world is muffled: the low end thickens and the highs disappear.
    const E = (type, f, q, to) => {
      const b = x.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;

      if (q) {
        b.Q.value = q;
      }

      b.connect(to);
      return b;
    };
    const k3 = E('highshelf', 2300, 0, this.master);
    const k2 = E('peaking', 320, 0.9, k3);
    const k1 = E('lowshelf', 150, 0, k2);
    this.cabinGains = [k1.gain, k2.gain, k3.gain];
    this.interior = 0;

    // All world sounds pass through here so they can duck while the co-driver speaks.
    this.world = G(1, k1);
    this.bus = {
      engine: G(this.volume.engine, this.world),
      tyres: G(this.volume.tyres, this.world),
      nature: G(this.volume.nature, this.world),
      ui: G(0.6, this.master),
      nav: G(this.volume.nav, this.master),
    };
    this.direct = G(0.4, lim);

    // Own car relative to the camera: moving away = quieter and duller, passing by = pans across.
    const J = to => {
      let o = to;
      let p = null;

      if (x.createStereoPanner) {
        p = x.createStereoPanner();
        p.connect(to);
        o = p;
      }

      const g = G(1, o);
      const f = E('lowpass', 20000, 0.3, g);

      return { in: f, f: f.frequency, g: g.gain, p: p && p.pan, o: g };
    };
    this.jm = J(this.bus.engine);
    this.jb = J(this.bus.tyres);
    this.ke = { ...this.bus, engine: this.jm.in, tyres: this.jb.in };

    // Forest echo: sparse early reflections from the trees, then a short dark tail.
    const sampleRate = x.sampleRate;
    const ir = x.createBuffer(2, sampleRate * 1.5, sampleRate);
    const random = createRandom(2);

    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let l = 0;

      for (let i = 0; i < d.length; i++) {
        const t = i / sampleRate;
        l += (random() * 2 - 1 - l) * (0.42 * Math.exp(-t * 3) + 0.05);
        d[i] = l * Math.exp(-t * 4.6) * smoothstep(0.01, 0.07, t) * 0.8;
      }

      for (let k = 0; k < 46; k++) {
        const t = 0.018 + random() * random() * 0.42;
        const i = (t * sampleRate) | 0;
        const g = (random() - 0.5) * 1.5 * Math.exp(-t * 6);

        for (let j = 0; j < 9; j++) {
          d[i + j] += g * (1 - j / 9);
        }
      }
    }

    const cv = x.createConvolver();
    cv.buffer = ir;
    cv.connect(this.world);
    this.reverb = G(0.5, cv);
    this.echo = G(0, this.reverb);
    this.jm.o.connect(this.echo);
    this.jb.o.connect(this.echo);
    this.file = {};
    this.loops = {};
    this.engines = {};
    this.next = { bird: 4, frog: 3, rock: 0, planks: 0, backfire: 0 };
    this.lt = 0;
    this.roughness = 0;
    this.lj = 1;
    this.jd = 0;
    this.jv = 1;
    this.failed = {};
  }

  /** Fetches and decodes one file; a marker at the start reveals the offset added by MP3 encoding. */
  load(name) {
    if (this.file[name]) {
      return this.file[name].p;
    }
    if (this.failed[name] > 2 || !SOUND_CLIPS[name]) {
      return Promise.resolve();
    }

    const f = (this.file[name] = { b: null, o: 0 });
    f.p = fetch(`assets/sounds/${name}.mp3`)
      .then(r => {
        if (!r.ok) {
          throw r.status;
        }

        return r.arrayBuffer();
      })
      .then(
        a =>
          new Promise((ok, no) => {
            const p = this.context.decodeAudioData(a, ok, no);
            if (p && p.then) {
              p.then(ok, no);
            }
          })
      )
      .then(b => {
        const d = b.getChannelData(0);
        const n = (b.sampleRate * 0.16) | 0;
        let m = 0;
        let k = 0;

        for (let i = 0; i < n; i++) {
          if (Math.abs(d[i]) > m) {
            m = Math.abs(d[i]);
            k = i;
          }
        }

        f.o = k / b.sampleRate;
        f.b = b;
      })
      .catch(() => {
        delete this.file[name];
        this.failed[name] = (this.failed[name] || 0) + 1;
      });

    return f.p;
  }

  has(...n) {
    return n.every(k => this.file[k] && this.file[k].b);
  }

  prepare(ids) {
    return Promise.all([...BASE_FILES, ...ids.map(hasEngineSound)].map(n => this.load(n)));
  }

  ready(id, rivalId) {
    return this.has('tyres', hasEngineSound(id)) && (!rivalId || this.has(hasEngineSound(rivalId)));
  }

  /** Looping source from one clip of a file. */
  src(file, key, when) {
    const context = this.context;
    const f = this.file[file];
    const [a, n] = SOUND_CLIPS[file][key];
    const s = context.createBufferSource();
    s.buffer = f.b;
    s.loop = true;
    s.loopStart = f.o + a;
    s.loopEnd = f.o + a + n;
    s.start(when, f.o + a + (when ? 0 : Math.random() * n));

    return s;
  }

  loop(file, key, bus, filt) {
    const context = this.context;
    const s = this.src(file, key, 0);
    const k = SOUND_CLIPS[file][key][2];
    const g = context.createGain();
    g.gain.value = 0;
    let n = s;
    let F = null;

    if (filt) {
      F = context.createBiquadFilter();
      F.type = filt[0];
      F.frequency.value = filt[1];
      F.Q.value = filt[2] || 0.5;
      s.connect(F);
      n = F;
    }

    n.connect(g);
    g.connect(this.ke[bus] || bus);

    return { s, k, g: g.gain, f: F && F.frequency, r: s.playbackRate, n: g };
  }

  /** Loops that only exist while needed: loaded when first heard, released after a few silent seconds. */
  lease(file, key, bus, v, tau = 0.1, filt) {
    const loops = this.loops;
    const currentTime = this.context.currentTime;
    let l = loops[key];

    if (!l) {
      if (v < 0.004) {
        return null;
      }

      if (!this.has(file)) {
        this.load(file);
        return null;
      }

      l = loops[key] = this.loop(file, key, bus, filt);
    }

    if (v >= 0.004) {
      l.t = currentTime;
    } else if (currentTime - (l.t || 0) > 4 + tau * 6) {
      try {
        l.s.stop();
      } catch (_) {}

      l.n.disconnect();
      delete loops[key];
      return null;
    }

    l.g.setTargetAtTime(v * l.k, currentTime, tau);
    return l;
  }

  ambient(key, v, tau = 0.5, filt) {
    const l = this.lease(key, key, 'nature', v * 0.72, tau, filt);
    if (l) {
      l.r.setTargetAtTime(Math.pow(this.lj, 0.5), this.context.currentTime, 0.2);
    }

    return l;
  }

  /** Engine */
  start(id, rivalId) {
    const loops = this.loops;
    if (!loops.crunch && this.has('tyres')) {
      const N = (k, f) => (loops[k] = this.loop('tyres', k, 'tyres', f));
      N('crunch', ['lowpass', 4000]);
      N('sweep', ['lowpass', 7000]);
      N('mudRoll', ['lowpass', 5000]);
      N('grass', ['lowpass', 8000]);
      N('water', ['lowpass', 8000]);
      N('windBody', ['lowpass', 2200]);
    }

    this.engine('me', id);
    if (rivalId) {
      this.engine('ri', rivalId);
    } else {
      this.stopEngine('ri');
    }
  }

  stopEngine(k) {
    const e = this.engines[k];
    if (!e) {
      return;
    }

    for (const v of e.all) {
      try {
        v.stop();
      } catch (_) {}
    }

    e.out.disconnect();
    delete this.engines[k];
  }

  engine(k, id) {
    if (this.engines[k] && this.engines[k].id === id) {
      return;
    }

    this.stopEngine(k);
    const context = this.context;
    const file = hasEngineSound(id);

    if (!this.has(file)) {
      return;
    }

    const mine = k === 'me';
    const out = context.createGain();
    const lp = context.createBiquadFilter();
    const pan = !mine && context.createStereoPanner ? context.createStereoPanner() : null;
    out.gain.value = 0;
    lp.type = 'lowpass';
    lp.Q.value = 0.3;
    lp.frequency.value = 9000;
    lp.connect(out);
    let o = out;

    if (pan) {
      out.connect(pan);
      o = pan;
    }

    o.connect(mine ? this.jm.in : this.bus.engine);
    const sd = this.createGain(mine ? 0.1 : 0.3, this.reverb);
    o.connect(sd);
    const t0 = context.currentTime + 0.06;
    const all = [];
    const v = [];

    for (const [m, key] of [
      [1, 'g'],
      [0, 'l'],
    ]) {
      RPM_STEPS.forEach((r, i) => {
        if (!mine && !m) {
          return;
        }

        const s = this.src(file, key + r, t0);
        const g = context.createGain();
        g.gain.value = 0;
        s.connect(g);
        g.connect(lp);
        all.push(s);
        v.push({ on: m, i, r: s.playbackRate, g: g.gain, k: SOUND_CLIPS[file][key + r][2] });
      });
    }

    const e = (this.engines[k] = {
      id,
      v,
      all,
      lp: lp.frequency,
      out,
      g: out.gain,
      pan,
      ld: 0,
      S: ENGINE_SOUNDS[id] || ENGINE_SOUNDS.rimba,
      d: 0,
      doppler: 1,
    });
    if (mine && this.has('whine')) {
      e.whine = this.loop('whine', 'whine', lp);
      e.turbo = this.loop('whine', 'turbo', out);
      all.push(e.whine.s, e.turbo.s);
    }
  }

  /** One-shots */
  shot(k, bus, g, rate = 1, pan = 0, rev = 0, when = 0, lpf = 0) {
    const key = pickers[k] ? k + pickers[k]() : k;
    const file = fileOf(key);

    if (!this.has(file)) {
      this.load(file);
      return;
    }

    const context = this.context;
    const f = this.file[file];
    const c = SOUND_CLIPS[file][key];

    if (!c) {
      return;
    }

    const s = context.createBufferSource();
    s.buffer = f.b;
    s.playbackRate.value = rate * (bus === 'ui' ? 1 : Math.pow(this.lj, 0.55));
    const a = context.createGain();
    a.gain.value = g * Math.min(c[2], 1.1) * 2.1;
    let n = s;

    if (lpf) {
      const q = context.createBiquadFilter();
      q.type = 'lowpass';
      q.frequency.value = lpf;
      q.Q.value = 0.3;
      s.connect(q);
      n = q;
    }

    n.connect(a);
    let o = a;

    if (context.createStereoPanner && pan) {
      o = context.createStereoPanner();
      o.pan.value = clamp(pan, -1, 1);
      a.connect(o);
    }

    o.connect(this.ke[bus] || bus);
    if (rev) {
      const q = context.createGain();
      q.gain.value = rev;
      o.connect(q);
      q.connect(this.reverb);
    }

    s.start(context.currentTime + when, f.o + c[0], c[1]);
  }

  /** Signal tone: soft with a few harmonics, like an electronic start light. */
  tone(f, d, g = 0.2) {
    const context = this.context;
    const currentTime = context.currentTime;
    const a = context.createGain();
    const q = context.createBiquadFilter();
    q.type = 'lowpass';
    q.frequency.value = f * 3;
    q.connect(a);
    a.connect(this.bus.ui);
    a.gain.setValueAtTime(0, currentTime);
    a.gain.linearRampToValueAtTime(g, currentTime + 0.006);
    a.gain.setValueAtTime(g, currentTime + d * 0.7);
    a.gain.setTargetAtTime(0, currentTime + d * 0.7, d * 0.12);

    for (const [m, w] of [
      [1, 1],
      [2, 0.22],
      [3, 0.1],
    ]) {
      const o = context.createOscillator();
      const e = context.createGain();
      o.frequency.value = f * m;
      e.gain.value = w;
      o.connect(e);
      e.connect(q);
      o.start(currentTime);
      o.stop(currentTime + d * 1.6 + 0.05);
    }
  }

  setVolume(k, v) {
    this.volume[k] = v;
    this.bus[k].gain.setTargetAtTime(v, this.context.currentTime, 0.05);
  }

  /** The world gets quieter from time a to b (WebAudio clock), then recovers slowly. */
  duck(a, b, v = 0.6) {
    const gain = this.world.gain;
    const currentTime = this.context.currentTime;
    gain.cancelScheduledValues(currentTime);

    if (b > currentTime + 0.02) {
      gain.setTargetAtTime(v, Math.max(a, currentTime), 0.045);
    }

    gain.setTargetAtTime(1, Math.max(b, currentTime), 0.17);
  }

  mute(m) {
    if (m && this.coDriver) {
      this.coDriver.silence();
    }

    this.master.gain.setTargetAtTime(m ? 0 : 0.62, this.context.currentTime, 0.08);
  }

  thunder(d) {
    const k = d < 0.34 ? 1 : d < 0.7 ? 2 : 3;
    this.shot(
      'thunder' + k,
      'nature',
      lerp(1.5, 0.75, d),
      0.92 + Math.random() * 0.16,
      Math.random() * 0.8 - 0.4,
      0.2,
      d * 2.6 + 0.05,
      lerp(9000, 1400, d)
    );
  }

  splash(p) {
    const currentTime = this.context.currentTime;
    if (currentTime - (this.ls || 0) < 0.22) {
      return;
    }

    this.ls = currentTime;
    p = clamp(p, 0.15, 1.1);
    this.shot(
      'splash',
      'tyres',
      0.35 + p * 0.85,
      1.12 - p * 0.28 + Math.random() * 0.14,
      Math.random() * 0.5 - 0.25,
      0.08,
      0,
      3000 + p * 8000
    );
  }

  hit(h, kind) {
    const p = clamp(h / 11, 0.12, 1);
    if (kind === 'wood') {
      this.shot('wood', 'tyres', 0.5 + p * 0.8, 0.9 + Math.random() * 0.2, 0, 0.2);
    } else {
      this.shot(
        'impact',
        'tyres',
        0.35 + p * 1.1,
        1.18 - p * 0.3 + Math.random() * 0.1,
        0,
        0.2,
        0,
        1800 + p * 9000
      );
      if (h > 6) {
        this.shot('glass', 'tyres', 0.35 * p, 0.9 + Math.random() * 0.3, 0, 0.1, 0.05);
      }
    }
  }

  /** One wiper stroke; k = loudness 0..1. Barely audible from outside the car. */
  wiper(k = 1) {
    this.shot('wiper', 'tyres', (this.interior ? 0.26 : 0.035) * k, 0.96 + Math.random() * 0.08, 0.1);
  }

  /** A panel comes loose and clatters to the ground; k = panel name or size 0..1. */
  panel(k = 'frontBumper') {
    const n =
      typeof k === 'number'
        ? k > 0.66
          ? 1
          : k > 0.33
            ? 2
            : 3
        : { bonnet: 1, frontBumper: 2, rearBumper: 2 }[k] || 3;
    const g = typeof k === 'number' ? 0.5 + 0.5 * k : [0, 1, 0.85, 0.6][n];
    this.shot(
      'panel' + n,
      'tyres',
      g * 0.8,
      0.92 + Math.random() * 0.16,
      Math.random() * 0.8 - 0.4,
      0.22,
      0,
      this.interior ? 2600 : 0
    );
  }

  /** Service screen: 0/1 = switch off/on, 2 = impact wrench, then the jack comes down. */
  service(k) {
    if (k > 1) {
      this.shot('service', 'ui', 0.75);
    } else {
      this.shot('click' + (k ? 1 : 0), 'ui', 0.55);
    }
  }

  /** Camera shutter: still heard while photo mode mutes the game. */
  shutter() {
    this.mute(true);
    this.shot('shutter', this.direct, 1.1);
  }

  cheer(g = 1, pan = 0) {
    this.shot('cheering', 'nature', g, 0.96 + Math.random() * 0.08, pan, 0.12);
  }

  /** Every frame */
  update(dt, s) {
    const context = this.context;
    const currentTime = context.currentTime;
    const S = (p, v, k = 0.06) => p && p.setTargetAtTime(v, currentTime, k);
    const loops = this.loops;

    if (!loops.crunch) {
      return;
    }

    const cockpit = (this.interior = s.cam === 3 ? 1 : 0);
    const bonnet = s.cam === 2 ? 1 : 0;
    const lj = (this.lj = s.speed || 1);
    const rl = Math.pow(lj, 0.55);

    // Camera position relative to the own car
    const jd = Math.max(0, s.distance || 0);
    const w0 = (this.jd - jd) / Math.max(dt, 0.004);
    this.jv =
      Math.abs(w0) < 75 && jd > 1.5 && this.jd > 1.5 ? lerp(this.jv, 1 + clamp(w0, -60, 60) / 340, 0.2) : 1;
    this.jd = jd;
    const ud = s.helicopter && s.helicopter.d < 9 && jd > 9;
    const jg = jd ? Math.max(1 / (1 + Math.pow(jd / 12, 1.15)), ud ? 0.42 : 0) : 1;
    const jf = jd ? 20000 / (1 + Math.pow(jd / 24, 1.3)) : 20000;
    const jp = jd ? clamp((s.direction || 0) * smoothstep(1, 7, jd), -1, 1) * 0.85 : 0;

    for (const j of [this.jm, this.jb]) {
      S(j.g, jg, 0.05);
      S(j.f, jf, 0.08);
      S(j.p, jp, 0.05);
    }

    S(this.echo.gain, jd ? 0.55 * smoothstep(4, 40, jd) : 0, 0.2);
    S(this.cabinGains[0], cockpit ? 4.5 : 0, 0.08);
    S(this.cabinGains[1], cockpit ? 2.5 : 0, 0.08);
    S(this.cabinGains[2], cockpit ? -8 : 0, 0.08);

    for (const k of ['me', 'ri']) {
      const e = this.engines[k];
      const c = k === 'me' ? s.car : s.rival;

      if (!e) {
        continue;
      }

      if (!c) {
        S(e.g, 0);
        continue;
      }

      const mine = k === 'me';
      const q = e.S;
      this.roughness = lerp(this.roughness, Math.random() - 0.5, 0.12);
      const rpm = clamp(c.rpm, 860, 7600) * (1 + this.roughness * 0.012);
      let doppler = this.jv;

      if (!mine) {
        const d = s.rivalDist || 99;
        const w = e.d ? clamp((e.d - d) / Math.max(dt, 0.004), -60, 60) : 0;
        e.d = d;
        e.doppler = lerp(e.doppler, 1 + w / 340, 0.12);
        doppler = e.doppler;
      }

      const cut = c.shiftTimer > 0.06 ? 0 : 1;
      const want = c.throttle * cut;
      e.ld = lerp(e.ld, want, 1 - Math.exp(-dt * (want > e.ld ? 26 : 17)));
      const ld = mine ? smoothstep(0, 1, e.ld) : 1;
      const sin = Math.sin((ld * Math.PI) / 2);
      const cos = Math.cos((ld * Math.PI) / 2);

      // Crossfade between engine speeds, in phase.
      let i = 0;
      while (i < RPM_STEPS.length - 2 && rpm > RPM_STEPS[i + 1]) {
        i++;
      }

      const f = clamp(Math.log(rpm / RPM_STEPS[i]) / Math.log(RPM_STEPS[i + 1] / RPM_STEPS[i]), 0, 1);
      for (const v of e.v) {
        const w = v.i === i ? 1 - f : v.i === i + 1 ? f : 0;
        S(v.g, w * v.k * (v.on ? sin : cos), 0.022);
        S(v.r, (rpm / RPM_STEPS[v.i]) * doppler, 0.03);
      }

      const hi = smoothstep(900, 6800, rpm);
      let g =
        (mine ? lerp(0.34, 1.45, hi) * lerp(0.5, 1, ld) : lerp(0.6, 1.5, hi) * (0.5 + 0.5 * c.throttle)) *
        q.volume *
        1.75;

      if (rpm > 7250 && ld > 0.5) {
        g *= 0.72 + 0.28 * Math.sign(Math.sin(currentTime * 95));
      }
      if (s.quiet) {
        g *= s.quiet;
      }

      if (mine) {
        S(
          e.lp,
          cockpit
            ? 1500 + 1500 * ld
            : lerp(3200, 11000, clamp(ld * 0.7 + hi * 0.45, 0, 1)) * (bonnet ? 0.8 : 1),
          0.06
        );
        if (cockpit) {
          g *= 0.92;
        }
      } else {
        const d = s.rivalDist || 99;
        g *= 1 / (1 + d * d * 0.0045);
        S(e.lp, clamp(14000 / (1 + d * 0.06), 700, 12000), 0.15);

        if (e.pan) {
          S(e.pan.pan, clamp(s.rivalPan || 0, -1, 1) * 0.8);
        }
      }

      S(e.g, g, 0.045);
      if (e.whine) {
        const v = Math.abs(c.speed);
        const n = GEAR_TEETH[c.gear] || 13;
        S(e.whine.r, clamp(((rpm / 60) * n * 0.62) / 620, 0.15, 3.4) * doppler, 0.03);
        S(
          e.whine.g,
          e.whine.k * q.whine * smoothstep(2, 26, v) * (0.1 + 0.2 * ld) * (cockpit ? 3.4 : bonnet ? 1.4 : 1),
          0.08
        );
        S(e.turbo.r, (0.62 + c.boost * 0.42 * (0.55 + 0.45 * hi)) * doppler * (0.4 + 0.6 * lj), 0.14);
        S(e.turbo.g, e.turbo.k * q.turbo * c.boost * ld * 0.085, 0.12);
      }
    }

    // Tyres
    const car = s.car;
    const q = (this.engines.me && this.engines.me.S) || ENGINE_SOUNDS.rimba;
    const distance = Math.hypot(car.vx, car.vz);
    const wheels = car.wheels;
    const on = 1 - car.airborne;
    let gr = 0;
    let mu = 0;
    let gs = 0;
    let wd = 0;
    let wt = 0;
    let sl = 0;

    for (const wheel of wheels) {
      if (wheel.on) {
        sl = Math.max(sl, wheel.slip);
        wt += wheel.water / 4;

        if (wheel.kind === 'wood') {
          wd += 0.25;
        } else if (wheel.kind === 'grass') {
          gs += 0.25;
        } else {
          const m = clamp(wheel.mud * 1.25 * (0.5 + 0.5 * s.wet), 0, 1);
          mu += m / 4;
          gr += (1 - m) / 4;
        }
      }
    }

    const vv = clamp(distance / 30, 0, 1.3);
    const dr =
      clamp((sl - 0.16) * 1.5, 0, 1.15) * clamp(distance / 5 + (car.throttle > 0.6 ? 0.35 : 0), 0, 1) * on;
    const soft = 1 - 0.35 * s.wet;
    const K = 0.88;

    const T = (n, g, r, f, k = 0.06) => {
      const l = loops[n];
      S(l.g, g * l.k * K * (cockpit ? 0.85 : 1), k);
      S(l.r, r * rl * this.jv, 0.08);
      S(l.f, (cockpit ? Math.min(f, 2600) : f) * rl, 0.08);
    };

    this.drift = dr;
    T(
      'crunch',
      Math.pow(vv, 1.25) * (gr + wd * 0.25) * 0.95 * soft,
      0.66 + vv * 0.5 * q.wheel,
      1200 + vv * 6500
    );
    T('sweep', dr * gr * 1.25 * soft, 0.74 + 0.26 * vv + 0.14 * dr, 2200 + 5200 * dr + 2200 * vv, 0.045);
    T(
      'mudRoll',
      (Math.pow(vv, 1.1) * 0.62 + dr * 0.85) * mu,
      0.74 + 0.3 * vv + 0.16 * dr,
      1400 + 2600 * dr + 2200 * vv,
      0.05
    );
    T('grass', (vv * 0.8 + dr * 0.55) * gs, 0.8 + vv * 0.4, 3000 + vv * 6000, 0.05);
    T('water', clamp(wt * (0.35 + vv) * 1.35 + s.wet * vv * 0.2, 0, 1.1), 0.82 + vv * 0.32, 2200 + vv * 6500);
    T('windBody', vv * vv * 0.62 * (bonnet ? 1.35 : 1), 0.8 + vv * 0.35, 500 + vv * 1900, 0.12);

    // Stones hit the underbody and wheel arches: the faster, the more often.
    if (
      gr > 0.2 &&
      distance > 6 &&
      (this.next.rock -= dt * gr * (1 - 0.5 * s.wet) * (vv * vv * 9 + dr * 13) * (cockpit ? 1.7 : 1)) < 0
    ) {
      this.next.rock = -Math.log(1 - Math.random() * 0.98);
      this.shot(
        'rock',
        'tyres',
        (0.05 + Math.pow(Math.random(), 2.4) * 0.34) * (0.5 + 0.5 * vv) * (cockpit ? 2.3 : 1),
        (cockpit ? 0.42 : 0.62) + Math.random() * (cockpit ? 0.5 : 0.85),
        Math.random() * 1.6 - 0.8,
        0,
        0,
        cockpit ? 2400 : 0
      );
    }

    if (wd > 0.2 && distance > 2 && (this.next.planks -= distance * dt) < 0) {
      this.next.planks = this.pb ? 1.05 : 1.55;
      this.pb = !this.pb;
      this.shot('planks', 'tyres', 0.35 + 0.5 * vv, 0.86 + Math.random() * 0.2, this.pb ? 0.12 : -0.12, 0.15);
    }

    // The cabin floor shakes, loose metal scrapes, and a flat tyre slaps once per wheel turn.
    const kb = this.lease(
      'car-body',
      'cabin',
      'tyres',
      cockpit ? (0.1 + Math.pow(vv, 1.2) * 0.95) * (0.35 + 0.65 * on) * (1 - 0.35 * mu) : 0,
      0.12,
      ['lowpass', 2600]
    );
    if (kb) {
      S(kb.r, (0.72 + vv * 0.42) * rl, 0.1);
    }

    const st = this.lease(
      'car-body',
      'drag',
      'tyres',
      clamp(s.drag || 0, 0, 1) * smoothstep(0.8, 9, distance) * (0.35 + 0.65 * on) * 0.85,
      0.05,
      ['lowpass', 5000]
    );
    if (st) {
      S(st.r, (0.72 + vv * 0.42) * rl * this.jv, 0.1);
      S(st.f, (1800 + vv * 7000) * (1 - 0.45 * mu) * rl, 0.1);
    }

    const kp =
      s.puncture ??
      (car.damageEffect > 0.9 && car.damageRecord && car.damageRecord.tyres
        ? Math.min(
            1,
            car.damageRecord.tyres[0] +
              car.damageRecord.tyres[1] +
              car.damageRecord.tyres[2] +
              car.damageRecord.tyres[3]
          )
        : 0);
    const ke = this.lease(
      'car-body',
      'puncture',
      'tyres',
      clamp(kp, 0, 1) * smoothstep(0.6, 6, distance) * on * 0.95,
      0.05,
      ['lowpass', 4000]
    );

    if (ke) {
      S(ke.r, clamp(distance / 2.04 / 8, 0.22, 2.3) * (lj < 1 ? lj : 1) * this.jv, 0.06);
      S(ke.f, 1500 + 3500 * vv, 0.1);
    }

    // Helicopter: the rotor thump carries far; swish and turbine are only heard up close
    const helicopter = s.helicopter;
    const hd = helicopter ? Math.max(0, helicopter.d) : 999;
    const hk = hd < 9;
    const wh2 = helicopter ? clamp(((this.hd ?? hd) - hd) / Math.max(dt, 0.004), -60, 60) : 0;
    this.hd = hd;
    this.hv = helicopter && !hk ? lerp(this.hv || 1, 1 + wh2 / 340, 0.1) : 1;
    const hs = helicopter
      ? 1 +
        0.22 * clamp((helicopter.v || 0) / 40, 0, 1) +
        0.1 * Math.sin(currentTime * 1.3) * Math.sin(currentTime * 0.47)
      : 0;
    const ro = this.lease(
      'helicopter',
      'rotor',
      'nature',
      helicopter ? (hk ? 0.34 : 1.15 / (1 + Math.pow(hd / 26, 1.35))) * hs : 0,
      0.15,
      ['lowpass', 3000]
    );

    if (ro) {
      S(ro.r, this.hv * (0.4 + 0.6 * lj), 0.1);
      S(ro.f, hk ? 620 : clamp(9000 / (1 + Math.pow(hd / 30, 1.4)), 260, 9000), 0.15);
    }

    const de = this.lease(
      'helicopter',
      'swish',
      'nature',
      helicopter ? (hk ? 0.11 : 0.62 / (1 + Math.pow(hd / 15, 1.8))) * hs : 0,
      0.15,
      ['lowpass', 3000]
    );
    if (de) {
      S(de.r, this.hv * (0.4 + 0.6 * lj), 0.1);
      S(de.f, hk ? 1500 : clamp(12000 / (1 + Math.pow(hd / 26, 1.5)), 500, 12000), 0.15);
    }

    if (context.createStereoPanner && (ro || de)) {
      if (!this.hp) {
        this.hp = context.createStereoPanner();
        this.hp.connect(this.bus.nature);
      }

      for (const l of [ro, de]) {
        if (l && !l.hp) {
          l.n.disconnect();
          l.n.connect(this.hp);
          l.hp = 1;
        }
      }

      S(this.hp.pan, hk ? 0 : clamp((helicopter && helicopter.pan) || 0, -1, 1) * 0.8, 0.1);
    }

    {
      // Heavy machinery on site: low-revving diesel, load while working and a reversing beep
      const machinery = s.machinery;
      const kr = (this.workLevel = lerp(this.workLevel || 0, machinery ? machinery.k : 0, 0.08));
      const wd = machinery ? machinery.d : 999;
      const wk = machinery ? (cockpit ? 0.6 : 1) / (1 + Math.pow(wd / 17, 1.5)) : 0;
      const pf = clamp(5200 / (1 + Math.pow(wd / 38, 1.3)), 380, 5200);
      const d1 = this.lease('engine-badak', 'l900', 'nature', wk > 0.01 ? wk * (0.62 - 0.25 * kr) : 0, 0.2, [
        'lowpass',
        2000,
      ]);

      if (d1) {
        S(d1.r, 0.6 * lj, 0.1);
        S(d1.f, pf, 0.15);
      }

      const d2 = this.lease('engine-badak', 'g1400', 'nature', wk > 0.01 ? wk * (0.2 + 0.6 * kr) : 0, 0.25, [
        'lowpass',
        2000,
      ]);
      if (d2) {
        S(d2.r, (0.62 + 0.12 * kr + 0.012 * Math.sin(currentTime * 2.1)) * lj, 0.2);
        S(d2.f, pf * 0.8, 0.15);
      }

      if (context.createStereoPanner && (d1 || d2)) {
        if (!this.wipers) {
          this.wipers = context.createStereoPanner();
          this.wipers.connect(this.bus.nature);
        }

        for (const l of [d1, d2]) {
          if (l && !l.hp) {
            l.n.disconnect();
            l.n.connect(this.wipers);
            l.hp = 1;
          }
        }

        S(this.wipers.pan, clamp((machinery && machinery.pan) || 0, -1, 1) * 0.8, 0.12);
      }

      if (machinery && machinery.reverse < 110 && currentTime > (this.beep || 0)) {
        this.beep = currentTime + 0.98;
        const o = context.createOscillator();
        const f = context.createBiquadFilter();
        const g = context.createGain();
        const v = (0.085 * (cockpit ? 0.5 : 1)) / (1 + Math.pow(machinery.reverse / 24, 1.4));
        o.type = 'square';
        o.frequency.value = 1180;
        f.type = 'bandpass';
        f.frequency.value = 1350;
        f.Q.value = 1.1;
        g.gain.setValueAtTime(0, currentTime);
        g.gain.linearRampToValueAtTime(v, currentTime + 0.008);
        g.gain.setValueAtTime(v, currentTime + 0.44);
        g.gain.linearRampToValueAtTime(0, currentTime + 0.46);
        o.connect(f);
        f.connect(g);
        g.connect(this.wipers || this.bus.nature);
        o.start(currentTime);
        o.stop(currentTime + 0.5);
      }
    }

    // Gearbox, backfires and turbo
    const blowoff = car.boost > 0.4 && q.turbo;
    if (car.shifted) {
      car.shifted = 0;
      this.shot('gearshift', 'engine', cockpit ? 0.75 : 0.42, 0.96 + Math.random() * 0.1);

      if (this.lt > 0.7 && car.rpm > 5600 && Math.random() < 0.75 * q.backfire) {
        this.pop('backfire1', 0.34);
      }
    }

    const lift = this.lt > 0.7 && car.throttle < 0.4;
    if (lift && car.rpm > 3600 && currentTime - (this.lastBackfire || 0) > 0.45) {
      this.lastBackfire = currentTime;
      if (blowoff) {
        if (q.blowoff) {
          this.shot(q.blowoff, 'engine', 0.3 + 0.22 * car.boost, 0.94 + Math.random() * 0.12, 0, 0.1);
        } else {
          this.shot('blowoff', 'engine', 0.34 * q.turbo, 0.92 + Math.random() * 0.16);
        }
      }

      if (Math.random() < q.backfire) {
        this.pop('backfire' + (2 + ((Math.random() * 3) | 0)), 0.42 + Math.random() * 0.2, 0.07);
      }
    }

    if (
      car.throttle < 0.12 &&
      car.rpm > 3300 &&
      distance > 8 &&
      (this.next.backfire -= dt * q.backfire * 2.1) < 0
    ) {
      this.next.backfire = 0.4 + Math.random() * 1.7;
      this.pop('backfire' + (Math.random() < 0.7 ? 1 : 2), 0.12 + Math.random() * 0.2);
    }

    this.lt = Math.max(car.throttle, this.lt - dt * 7);
    if (car.land) {
      this.shot(
        'landing',
        'tyres',
        0.45 + car.land * 0.8,
        1.05 - car.land * 0.15 + Math.random() * 0.08,
        0,
        0.08
      );
      car.land = 0;
    }

    // Nature
    const night = s.night;
    const rain = s.rain;
    const day = 1 - night;
    const shy = 1 - clamp(distance / 40, 0, 0.6);
    const gust = 0.75 + 0.25 * Math.sin(currentTime * 0.37) + 0.18 * Math.sin(currentTime * 0.93 + 1);
    const fire = s.fire || 0;
    const saw = s.saw || 0;
    const idle = 1 - clamp(fire * 1.4 + saw * 0.7, 0, 1);
    const jungle = s.vegetation === 'jungle' ? 1 : 0.15;
    this.ambient('wind', clamp((0.1 + s.wind * 0.34) * gust, 0, 0.7), 0.5);
    this.ambient('rain', rain > 0.03 ? 0.18 + rain * 0.95 : 0, 0.5);
    this.ambient('roof', rain > 0.03 ? (cockpit ? 0.8 : 0.22) * (0.3 + rain) : 0, 0.4);
    this.ambient('river', s.river * 0.85, 0.2);
    this.ambient('waves', (s.sea || 0) * 0.85, 0.4);
    this.ambient('fire', fire * 1.1, 0.3);
    const g1 = this.ambient('chainsaw', saw * 0.34, 0.4, ['lowpass', 1500]);

    if (g1) {
      S(g1.f, 700 + saw * 3200, 0.3);
    }

    this.ambient('forest', day * jungle * (1 - rain * 0.8) * shy * idle * 0.55, 0.9);
    this.ambient('plantation', day * (1 - jungle) * (1 - rain * 0.7) * shy * idle * 0.55, 0.9);
    this.ambient('night', (night * 0.6 + s.dusk * 0.34) * (1 - rain * 0.75) * shy, 0.7);
    this.ambient('crowd', (s.crowd || 0) * 0.7, 0.25);

    if ((this.next.bird -= dt * (1 - rain * 0.85) * (night ? 0.1 : 1) * idle) < 0) {
      this.next.bird = 5 + Math.random() * 11;
      this.shot(
        'bird',
        'nature',
        0.1 + Math.random() * 0.22,
        0.88 + Math.random() * 0.26,
        Math.random() * 1.7 - 0.85,
        0.5,
        0,
        7000
      );
    }

    if (
      (this.next.frog -=
        dt * (s.wet > 0.4 ? 0.35 + night + (rain > 0.1 && rain < 0.8 ? 0.4 : 0) : night * 0.5) * shy) < 0
    ) {
      this.next.frog = 1.6 + Math.random() * 4.5;
      this.shot(
        'frog',
        'nature',
        0.08 + Math.random() * 0.2,
        0.72 + Math.random() * 0.4,
        Math.random() * 1.7 - 0.85,
        0.35,
        0,
        5000
      );
    }
  }

  pop(k, g, when = 0) {
    this.shot(k, 'engine', g, 0.84 + Math.random() * 0.34, 0, 0.28, when);
    this.backfired = 1;
  }
}
