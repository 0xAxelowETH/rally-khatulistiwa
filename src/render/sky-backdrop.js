// Photographic clouds and hills behind the track.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { smoothstep } from '../core/math.js';
import { uniforms } from './uniforms.js';

const cache = new Map();
const HILLS = { tea: 'mountain', coast: 'shore', quarry: 'rock', jungle: 'karst' };

function cloudKind(tm, wx) {
  return /rain|storm/.test(wx)
    ? 'clouds-rain'
    : (/overcast|fog/.test(wx) ? 'clouds-overcast-' : 'clouds-clear-') + tm;
}

function hillImage(id) {
  return 'hills-' + (HILLS[id.replace(/-reversed$/, '')] || 'plain');
}

function requiredImages(tm, wx, id) {
  return [
    ...new Set([
      ...(wx === 'dynamic' ? ['clear', 'overcast', 'rain'] : [wx]).map(w => cloudKind(tm, w)),
      hillImage(id),
    ]),
  ];
}

function loadTexture(n, small) {
  if (cache.has(n)) {
    return cache.get(n).p;
  }

  const e = { t: null };
  cache.set(n, e);
  return (e.p = new Promise(ok => {
    const image = new Image();
    image.onload = () => {
      let q = image;
      if (small) {
        const [c, g] = createCanvas(image.naturalWidth >> 1, image.naturalHeight >> 1);
        g.drawImage(image, 0, 0, c.width, c.height);
        q = c;
      }

      const t = (e.t = new THREE.Texture(q));
      t.wrapS = THREE.RepeatWrapping;
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.colorSpace = THREE.NoColorSpace;
      t.needsUpdate = true;
      ok(t);
    };

    image.onerror = () => {
      cache.delete(n);
      ok(null);
    };

    image.src = `assets/images/${n}.jpg`;
  }));
}

function isAvailable(n) {
  return cache.has(n) ? cache.get(n).t : null;
}

export const skyBackdrop = {
  a: '',
  b: '',
  k: 0,
  bk: '',
  small: false,
  isWebGL2: true,
  load(tm, wx, id) {
    if (!this.isWebGL2) {
      return Promise.resolve(false);
    }

    const L = requiredImages(tm, wx, id);
    this.active = L;
    return Promise.all(L.map(n => loadTexture(n, this.small))).then(t => {
      if (this.active === L) {
        for (const [n, e] of cache) {
          if (!L.includes(n) && n !== this.a && n !== this.b && n !== this.bk && e.t) {
            e.t.dispose();
            cache.delete(n);
          }
        }
      }

      return t.every(Boolean);
    });
  },
  // wx = the weather being approached (never "dynamic"); instant = without fading.
  approach(tm, wx, id, instant) {
    this.wanted = cloudKind(tm, wx);
    const b = hillImage(id);

    if (this.bk !== b && isAvailable(b)) {
      this.bk = b;
      uniforms.uHills.value = isAvailable(b);
    }

    if (instant && isAvailable(this.wanted)) {
      this.a = this.b = this.wanted;
      this.k = 0;
      uniforms.uClouds.value = uniforms.uClouds2.value = isAvailable(this.a);
    }
  },
  step(dt) {
    if (this.wanted && this.b !== this.wanted && !this.k && isAvailable(this.wanted)) {
      if (!this.a) {
        this.a = this.b = this.wanted;
        uniforms.uClouds.value = uniforms.uClouds2.value = isAvailable(this.a);
      } else {
        this.b = this.wanted;
        uniforms.uClouds2.value = isAvailable(this.b);
        this.k = 0.001;
      }
    }

    if (this.k) {
      this.k += dt / 5;
      if (this.k >= 1) {
        this.a = this.b;
        this.k = 0;
        uniforms.uClouds.value = isAvailable(this.a);
      }
    }

    uniforms.uCloudMix.value = this.k ? smoothstep(0, 1, this.k) : 0;
    uniforms.uBackdropOn.value = this.a && this.bk && isAvailable(this.a) ? 1 : 0;
    uniforms.uBackdrop.value.w += dt * 0.00006 * (1 + uniforms.uWind.value);
  },
};
