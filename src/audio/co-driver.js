// Turns pace notes into spoken calls from single recorded words.
import { state } from '../game/state.js';
import { SAMPLE_STEP } from '../track/constants.js';
import { SOUND_CLIPS } from './sound-clips.js';

// Replacements for words that are missing from the recording. The rule: never call out anything wrong, and
// match the level of danger on the road (a bridge is only narrow = "care"; a river slows the car and fire
// only smokes = "caution"; a flood or rocks on the road = "double caution"; bog = "onto mud"). "Long" and
// distances above 200 m have no equivalent and are left out.
const SUBSTITUTES = {
  left6: 'left5',
  right6: 'right5',
  left0: 'left1',
  right0: 'right1',
  leftSquare: 'left1',
  rightSquare: 'right1',
  bridge: 'care',
  river: 'caution',
  fire: 'caution',
  flood: 'doubleCaution',
  rock: 'doubleCaution',
  bog: 'ontoMud',
  doubleCaution: 'caution',
  caution: 'care',
  care: 'caution',
  overCrest: 'crest',
  overJump: 'jump',
};

const CALL = {
  water: 'river',
  jump: 'jump',
  bridge: 'bridge',
  bog: 'bog',
  flood: 'flood',
  fire: 'fire',
  rock: 'rock',
  crest: 'crest',
};

function stripPrefix(word) {
  return /^[+&]/.test(word) ? word.slice(1) : word;
}

export function findClip(clips, word) {
  const base = stripPrefix(word);
  const prefix = word.slice(0, word.length - base.length);
  const seen = new Set();

  for (let candidate = base; candidate && !seen.has(candidate); candidate = SUBSTITUTES[candidate]) {
    seen.add(candidate);
    if (prefix && clips[prefix + candidate]) {
      return prefix + candidate;
    }

    if (clips[candidate]) {
      return candidate;
    }
  }

  return null;
}

function isCorner(word) {
  return /^[+&]?(left|right)([0-6]|Square)$/.test(word);
}

/**
 * Short pause before a word, in seconds; distances get a slightly longer one so they sound like separate
 * information.
 */
function pauseBefore(previous, next) {
  return /^dist\d/.test(next)
    ? 0.085
    : next === 'finish'
      ? 0.06
      : /^(care|caution|doubleCaution)$/.test(previous)
        ? 0.05
        : /^[+&]/.test(next)
          ? 0.03
          : /^(dontCut|care|caution|doubleCaution)$/.test(next)
            ? 0.045
            : 0.015;
}

export class CoDriver {
  constructor(audio) {
    this.audio = audio;
    this.name = '';
    this.queue = [];
    this.loudness = 3.1;
    audio.coDriver = this;
  }

  get ready() {
    const f = this.audio.file[this.name];
    return !!(f && f.b && SOUND_CLIPS[this.name]);
  }

  /** Loads the recording. Languages without their own recording use the English voice. */
  load(language = 'en') {
    const audio = this.audio;
    const clips = SOUND_CLIPS;
    const name = clips['nav-' + language] ? 'nav-' + language : 'nav-en';
    const previousName = this.name;

    if (name !== previousName) {
      this.silence();
    }

    this.name = name;
    if (!clips[name]) {
      return Promise.resolve(false);
    }

    return Promise.resolve(audio.load(name)).then(() => {
      if (this.name === name && previousName && previousName !== name) {
        delete audio.file[previousName];
      }

      return this.ready;
    });
  }

  /**
   * Speaks a list of words. Returns the length of the speech in seconds, or 0 if nothing was said.
   * @param {object} options now: cut off other speech; expiry: drop the call if it would have to wait longer
   *   than this (seconds); speed: factor for the playback speed
   */
  say(code, options = {}) {
    const audio = this.audio;
    const context = audio.context;
    const clips = SOUND_CLIPS[this.name];

    if (!this.ready || (context.state !== 'running' && !context.startRendering)) {
      return 0;
    }

    const file = audio.file[this.name];
    const words = []
      .concat(code || [])
      .map(word => findClip(clips, word))
      .filter(Boolean);

    if (!words.length) {
      return 0;
    }

    const currentTime = context.currentTime;
    this.queue = this.queue.filter(call => call.endTime > currentTime + 0.01);

    if (options.now) {
      this.silence();
    }

    // Entries that waited too long are dropped; speech that no longer matters is cut at a word boundary.
    for (const call of this.queue.slice()) {
      if (call.startTime > currentTime + 0.03) {
        if (currentTime - call.queuedAt > 1.2 || this.queue.length > 2) {
          this.cancel(call, currentTime);
        }
      } else if (call.endTime - currentTime > 0.5) {
        this.cut(call, currentTime);
      }
    }

    let start = currentTime + 0.012;
    for (const call of this.queue) {
      start = Math.max(start, call.endTime + 0.05);
    }

    if (start - currentTime > (options.expiry ?? 1.9)) {
      return 0;
    }

    const speed = (options.speed || 1) * (start - currentTime > 0.3 ? 1.06 : 1);
    const call = { queuedAt: currentTime, startTime: start, words: [], output: context.createGain() };
    call.output.connect(audio.bus.nav || audio.bus.ui);
    let time = start;

    words.forEach((word, i) => {
      const [offset, length, level] = clips[word];
      const source = context.createBufferSource();
      const envelope = context.createGain();
      const duration = length / speed;
      const volume = this.loudness * Math.min(level, 0.8);

      if (i) {
        time += pauseBefore(words[i - 1], word) / speed;
      }

      source.buffer = file.b;
      source.playbackRate.value = speed;
      envelope.gain.setValueAtTime(0, time);
      envelope.gain.linearRampToValueAtTime(volume, time + 0.005);
      envelope.gain.setValueAtTime(volume, time + duration - 0.022);
      envelope.gain.linearRampToValueAtTime(0, time + duration);
      source.connect(envelope);
      envelope.connect(call.output);
      source.start(time, file.o + offset, length + 0.02);
      call.words.push({ word: word, source: source, end: time + duration });
      time += duration;
    });

    call.endTime = time;
    call.words[call.words.length - 1].source.onended = () => {
      try {
        call.output.disconnect();
      } catch (_) {}
    };

    this.queue.push(call);
    this.current = words;
    this.unduck(currentTime);

    return time - currentTime;
  }

  /** Other sounds duck from the first to the last word. */
  unduck(t) {
    if (!this.audio.duck) {
      return;
    }

    const waiting = this.queue.filter(call => call.endTime > t);
    if (waiting.length) {
      this.audio.duck(
        Math.max(t, Math.min(...waiting.map(call => call.startTime)) - 0.05),
        Math.max(...waiting.map(call => call.endTime))
      );
    } else {
      this.audio.duck(t, t);
    }
  }

  cancel(call, t) {
    call.output.gain.cancelScheduledValues(t);
    call.output.gain.setTargetAtTime(0, t, 0.012);

    for (const word of call.words) {
      try {
        word.source.stop(t + 0.07);
      } catch (_) {}
    }

    this.queue = this.queue.filter(v => v !== call);
  }

  /**
   * Cuts the rest of the speech: the corner being called stays intact, trailing details and distances are
   * dropped.
   */
  cut(call, t) {
    let last = call.words.findIndex(word => word.end > t + 0.02);
    if (last < 0) {
      return;
    }

    const corner = call.words.findIndex(word => isCorner(word.word));
    last = Math.max(last, corner);

    for (const word of call.words.splice(last + 1)) {
      word.source.onended = null;
      try {
        word.source.stop(0);
      } catch (_) {}
    }

    const final = call.words[call.words.length - 1];
    call.endTime = final.end;

    final.source.onended = () => {
      try {
        call.output.disconnect();
      } catch (_) {}
    };
  }

  silence() {
    const currentTime = this.audio.context.currentTime;
    for (const call of this.queue.slice()) {
      this.cancel(call, currentTime);
    }

    this.queue = [];
    this.unduck(currentTime);
  }

  /**
   * Turns one entry of track.notes into a list of words. During a race the other notes of the stage are
   * considered as well: a jump in the middle of a corner is called together with the corner, and a hazard
   * directly followed by a corner is spoken in one breath.
   * @param {object} options distance: metres to the note; linked: spoken while still in another corner;
   *   next: the following note
   */
  static fromNote(note, options = {}) {
    if (!note) {
      return [];
    }

    const track = state.track;
    const notes = track && track.notes && track.notes.includes(note) ? track.notes : null;
    const i = notes ? notes.indexOf(note) : -1;
    const words = [];
    const called = state.race && state.race.called;
    const near = options.distance != null && options.distance < 24;
    const cockpit = (c, h) => c.dir && h.s > c.s - 5 && h.s < c.e - 8;

    if (note.ex) {
      if (note.ex === 'jump' && notes && notes.some(c => cockpit(c, note))) {
        return [];
      }

      words.push(CALL[note.ex] || 'care');

      // Corner right behind a jump, bridge or river: one breath.
      const j = notes ? notes.findIndex((c, q) => q > i && c.dir && c.s > note.s) : -1;
      const c = j < 0 ? null : notes[j];

      if (c && /jump|bridge|water/.test(note.ex) && c.s - note.e < 30 && !(called && called[j])) {
        if (called) {
          called[j] = 1;
        }

        words.push(...CoDriver.corner(c, track, c.s - note.e < 14 ? '+' : '&', near));
        return CoDriver.addDistance(words, c, track, notes, j, null);
      }

      return CoDriver.addDistance(words, note, track, notes, i, options.next);
    }

    let prefix = '';
    if (options.linked) {
      let p = null;
      if (notes) {
        for (let q = i - 1; q >= 0 && !p; q--) {
          if (notes[q].dir) {
            p = notes[q];
          }
        }
      }

      prefix = p && note.s - p.e >= 16 ? '&' : '+';
    }

    // The tightest corners after a long straight start with a warning.
    if (!prefix && !near && note.severity <= 1 && notes) {
      let p = null;
      for (let q = i - 1; q >= 0 && !p; q--) {
        if (notes[q].dir) {
          p = notes[q];
        }
      }

      if (note.s - (p ? p.e : track.startS) > 62) {
        words.push('care');
      }
    }

    words.push(...CoDriver.corner(note, track, prefix, near));
    return near ? words : CoDriver.addDistance(words, note, track, notes, i, options.next);
  }

  /** One corner: direction + number, then at most two details. */
  static corner(note, track, prefix = '', short) {
    const words = [
      prefix + (note.dir === 'left' ? 'left' : 'right') + (note.hairpin ? 'Square' : note.severity),
    ];
    if (short) {
      return words;
    }

    const traits = note.traits || (note.traits = CoDriver.traits(note, track));
    if (traits.change) {
      words.push(traits.change);
    } else if (traits.long) {
      words.push('long');
    }

    if (traits.jump) {
      words.push('overJump');
    }
    if (traits.rock && !traits.jump) {
      words.push('dontCut');
    }

    return words;
  }

  /**
   * Corner traits, computed once from the track: long, tightening or opening, a jump in the middle, rocks
   * or a fence on the inside.
   */
  static traits(note, track) {
    const traits = { long: note.severity > 0 && note.deg > 95 };
    if (!track || !track.curvature) {
      return traits;
    }

    const step = SAMPLE_STEP;
    const first = Math.round(note.s / step);
    const count = Math.round((note.e - note.s) / step);

    const meanCurvature = (u, v) => {
      let s = 0;
      let c = 0;

      for (let i = Math.floor(first + u * count); i < first + v * count; i++) {
        s += Math.abs(track.curvature[i] || 0);
        c++;
      }

      return s / Math.max(c, 1);
    };

    if (count > 12 && note.severity) {
      const early = meanCurvature(0.12, 0.4);
      const late = meanCurvature(0.6, 0.88);

      if (late > early * 1.4) {
        traits.change = 'tightens';
      } else if (early > late * 1.4) {
        traits.change = 'opens';
      }
    }

    traits.jump = track.notes.some(h => h.ex === 'jump' && h.s > note.s - 5 && h.s < note.e - 8);
    if (note.severity <= 4 && track.colliders && track.pointAt) {
      const inside = note.dir === 'left' ? -1 : 1;
      const obstacles = new Set();

      for (let s = note.s; s <= note.e; s += 2.5) {
        for (let e = 0.5; e < 2.8; e += 0.55) {
          const point = track.pointAt(s, inside * (track.halfWidth + e));
          for (const c of track.colliders.get(Math.floor(point.x / 8) * 65536 + Math.floor(point.z / 8)) ||
            []) {
            if (
              (c.kind === 'rock' || c.kind === 'rail') &&
              Math.hypot(c.x - point.x, c.z - point.z) < c.r + 0.3
            ) {
              obstacles.add(c);
            }
          }
        }
      }

      traits.rock = obstacles.size > 1;
    }

    return traits;
  }

  /** Distance to the next note, spoken last. */
  static addDistance(words, note, track, notes, i, next) {
    let following = next;
    if (notes) {
      following = notes.find(
        (c, q) =>
          q > i &&
          (note.ex ? c.dir || c.s >= note.e : c.s >= note.e - 3) &&
          !(c.ex === 'jump' && notes.some(metres => metres.dir && c.s > metres.s - 5 && c.s < metres.e - 8))
      );
    }

    const toFinish = !following && track && track.finishS;
    const metres = following ? following.s - note.e : toFinish ? track.finishS - note.e : 0;

    if (metres >= 37) {
      const rounded = Math.round(metres / 10) * 10;
      if (rounded <= 200) {
        words.push('dist' + Math.max(40, rounded));
      }
    }

    if (toFinish && notes && note.dir && metres > 20) {
      words.push('finish');
    }

    return words;
  }

  /** Start procedure: countdown, then the distance to the first note. */
  static start(track) {
    const words = ['go'];
    const first = track && track.notes && track.notes.find(c => c.s > track.startS + 6);

    if (first) {
      const metres = Math.round((first.s - track.startS) / 10) * 10;
      if (metres >= 40 && metres <= 200) {
        words.push('dist' + metres);
      }
    }

    return words;
  }
}
