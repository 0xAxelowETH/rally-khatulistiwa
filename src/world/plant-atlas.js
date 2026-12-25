// Paints the leaf atlas used when the photo atlas is not available.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { clamp, createRandom, lerp } from '../core/math.js';
import { photoImages } from '../render/uniforms.js';

export function createLeafAtlas() {
  const S = 512;
  const [, g] = createCanvas(S * 4, S * 3);
  const random = createRandom(5);

  const cell = (i, f) => {
    g.save();
    g.translate((i % 4) * S, (i >> 2) * S);
    g.beginPath();
    g.rect(3, 3, S - 6, S - 6);
    g.clip();
    f();
    g.restore();
  };

  const leaf = (x, y, a, l, w, h, sa, li) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);

    for (const s of [1, -1]) {
      g.fillStyle = `hsl(${h},${sa}%,${li * (s > 0 ? 1.14 : 0.84)}%)`;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(l * 0.42, w * s * 1.15, l, 0);
      g.lineTo(0, 0);
      g.fill();
    }

    g.restore();
  };

  const twig = (x, y, a, l, w) => {
    g.strokeStyle = '#3a2f20';
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  };

  // A twig with small leaves and ragged edges.
  cell(0, () => {
    const tips = [];
    for (let i = 0; i < 26; i++) {
      const a = random() * 6.28;
      const d = Math.pow(random(), 0.55) * 196;
      tips.push([256 + Math.cos(a) * d, 256 + Math.sin(a) * d * 0.92, a, d]);
      twig(256, 256, a, d, 3.2);
    }

    for (let p = 0; p < 3; p++) {
      for (const [x, y] of tips) {
        const n = 22;
        for (let i = 0; i < n; i++) {
          const b = random() * 6.28;
          const q = Math.sqrt(random()) * (56 - p * 6);
          const lx = x + Math.cos(b) * q;
          const ly = y + Math.sin(b) * q * 0.85;
          const up = clamp((300 - ly) / 330, 0, 1);
          leaf(
            lx,
            ly,
            b + (random() - 0.5) * 1.6,
            15 + random() * 13,
            4.6 + random() * 2.6,
            74 + random() * 26,
            26 + random() * 16,
            (7 + p * 6.5 + up * 9 + random() * 7) * (0.8 + 0.3 * up)
          );
        }
      }
    }
  });
  const blade = (x, y, a, l, w, h, sa, li) => {
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const px = -sin * w;
    const py = cos * w;

    for (const s of [1, -1]) {
      g.fillStyle = `hsl(${h},${sa}%,${li * (s > 0 ? 1.22 : 0.8)}%)`;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(
        x + cos * l * 0.35 + px * s * 1.5,
        y + sin * l * 0.35 + py * s * 1.5,
        x + cos * l,
        y + sin * l
      );
      g.lineTo(x, y);
      g.fill();
    }
  };

  const frond = dead => {
    const n = 54;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const y = 486 - t * 452;
      const l =
        236 * Math.pow(Math.sin(Math.PI * clamp(0.13 + t * 0.84, 0, 1)), 0.55) * (0.88 + random() * 0.16) +
        14;
      const an = lerp(1.18, 0.42, Math.pow(t, 0.8));

      for (const s of [-1, 1]) {
        const a = -Math.PI / 2 + s * (an + (random() - 0.5) * 0.16);
        const L2 = Math.min(l, 246 / Math.max(0.3, Math.abs(Math.cos(a))));

        if (dead) {
          blade(
            256,
            y,
            a + s * 0.3,
            L2 * (0.7 + random() * 0.3),
            3.4,
            34 + random() * 10,
            34,
            24 + random() * 16
          );
        } else {
          blade(256, y, a, L2, 4.3, 74 + random() * 16, 34 + random() * 14, 16 + random() * 12 + t * 5);
        }
      }
    }

    g.lineCap = 'round';
    for (const [w, c] of [
      [9, dead ? '#6d5636' : '#6f7a38'],
      [4, dead ? '#9b8055' : '#b7bd72'],
    ]) {
      g.strokeStyle = c;
      g.beginPath();
      g.moveTo(256, 508);
      g.lineTo(256, 30);
      g.lineWidth = w;
      g.stroke();
    }
  };

  cell(1, () => frond(false));
  cell(9, () => frond(true));

  // Frond-base scales on the oil-palm trunk.
  cell(8, () => {
    g.fillStyle = '#241c14';
    g.fillRect(0, 0, S, S);

    for (let row = 11; row >= -1; row--) {
      for (let k = -1; k < 9; k++) {
        const w = 64;
        const x = (k + (row & 1) * 0.5) * w + (random() - 0.5) * 8;
        const y = row * 47 + (random() - 0.5) * 8;
        const l = 30 + random() * 18;
        const h = 26 + random() * 12;
        const gradient = g.createLinearGradient(0, y - 20, 0, y + 74);
        gradient.addColorStop(0, `hsl(${h},14%,${l * 1.25}%)`);
        gradient.addColorStop(0.55, `hsl(${h},18%,${l * 0.8}%)`);
        gradient.addColorStop(1, 'hsl(26,24%,9%)');
        g.fillStyle = gradient;
        g.beginPath();
        g.moveTo(x - 7, y - 18);
        g.quadraticCurveTo(x + 32 - 30, y - 26, x + 12, y - 17);
        g.lineTo(x + 37, y + 44);
        g.quadraticCurveTo(x, y + 82, x - 34, y + 44);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(10,6,3,.75)';
        g.lineWidth = 3;
        g.stroke();

        for (let q = 0; q < 12; q++) {
          g.strokeStyle = `rgba(${random() < 0.5 ? '20,14,8' : '190,175,150'},${0.1 + random() * 0.2})`;
          g.lineWidth = 1.2;
          const u = (random() - 0.5) * 50;
          g.beginPath();
          g.moveTo(x + u * 0.35, y - 10);
          g.lineTo(x + u, y + 40 + random() * 20);
          g.stroke();
        }
      }
    }

    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(${84 + random() * 40},${104 + random() * 40},${50 + random() * 30},.16)`;
      g.beginPath();
      g.arc(random() * S, random() * S, 8 + random() * 26, 0, 7);
      g.fill();
    }
  });

  // Dense small-leaved canopy, brighter at the top.
  cell(10, () => {
    const tw = [];
    for (let i = 0; i < 40; i++) {
      const a = random() * 6.28;
      const d = Math.pow(random(), 0.6) * 214;
      tw.push([256 + Math.cos(a) * d, 256 + Math.sin(a) * d * 0.9, d]);
      twig(
        256,
        300,
        Math.atan2(tw[i][1] - 300, tw[i][0] - 256),
        Math.hypot(tw[i][0] - 256, tw[i][1] - 300) * 0.94,
        2.4
      );
    }

    for (let p = 0; p < 4; p++) {
      for (const [x, y] of tw) {
        for (let i = 0; i < 24; i++) {
          const b = random() * 6.28;
          const q = Math.sqrt(random()) * (42 - p * 4);
          const lx = x + Math.cos(b) * q;
          const ly = y + Math.sin(b) * q * 0.8;
          const up = clamp((330 - ly) / 330, 0, 1);
          leaf(
            lx,
            ly,
            b + (random() - 0.5) * 2,
            10 + random() * 9,
            3.6 + random() * 2,
            70 + random() * 22,
            30 + random() * 16,
            (8 + p * 5.5 + up * 11 + random() * 8) * (0.75 + 0.4 * up)
          );
        }
      }
    }
  });
  cell(11, () => {
    g.fillStyle = '#8b8b8b';
    g.fillRect(0, 0, S, S);

    for (let i = 0; i < 9000; i++) {
      const l = (90 + random() * 110) | 0;
      g.fillStyle = `rgba(${l},${l},${l},.35)`;
      g.fillRect(random() * S, random() * S, 1 + random() * 4, 1 + random() * 4);
    }
  });

  if (photoImages.moss) {
    cell(11, () => {
      g.drawImage(photoImages.moss, 0, 0, S, S);
      g.globalCompositeOperation = 'saturation';
      g.fillStyle = 'hsl(80,12%,50%)';
      g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = 'source-over';
    });
  }

  cell(2, () => {
    g.fillStyle = 'hsl(84,34%,24%)';
    g.beginPath();
    g.moveTo(256, 508);
    g.bezierCurveTo(84, 440, 92, 110, 256, 10);
    g.bezierCurveTo(420, 110, 428, 440, 256, 508);
    g.fill();

    for (let i = 0; i < 120; i++) {
      const y = 492 - i * 3.9;
      for (const s of [-1, 1]) {
        g.strokeStyle = `hsl(${78 + random() * 14},${30 + random() * 12}%,${17 + random() * 15}%)`;
        g.lineWidth = 3.4;
        g.beginPath();
        g.moveTo(256, y);
        g.lineTo(256 + s * 170, y - 40);
        g.stroke();
      }
    }

    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 24; i++) {
      const s = random() < 0.5 ? -1 : 1;
      const y = 90 + random() * 330;
      const w = 4 + random() * 13;
      g.beginPath();
      g.moveTo(256 + s * 200, y - 48);
      g.lineTo(256 + s * 200, y - 48 + w);
      g.lineTo(256 + s * (20 + random() * 60), y + 2);
      g.fill();
    }

    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(104,78,36,${0.12 + random() * 0.3})`;
      const s = random() < 0.5 ? -1 : 1;
      g.beginPath();
      g.ellipse(
        256 + s * (90 + random() * 46),
        70 + random() * 380,
        6 + random() * 16,
        3 + random() * 6,
        -0.3 * s,
        0,
        7
      );
      g.globalCompositeOperation = 'source-atop';
      g.fill();
    }

    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = '#9ba063';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(256, 508);
    g.lineTo(256, 30);
    g.stroke();
  });

  cell(3, () => {
    for (let i = 0; i < 330; i++) {
      const x = 40 + random() * 432;
      const h = 120 + Math.pow(random(), 0.7) * 360;
      const b = (x - 256) * 0.5 + (random() - 0.5) * 150;
      const w = 1.8 + random() * 2.8;
      const dry = random() < 0.28;
      g.fillStyle = dry
        ? `hsl(${40 + random() * 14},${26 + random() * 16}%,${26 + random() * 20}%)`
        : `hsl(${64 + random() * 26},${24 + random() * 16}%,${12 + random() * 21}%)`;
      g.beginPath();
      g.moveTo(x - w, 511);
      g.quadraticCurveTo(x + b * 0.25, 511 - h * 0.62, x + b, 511 - h * (0.86 + random() * 0.14));
      g.quadraticCurveTo(x + b * 0.25 + w * 1.4, 511 - h * 0.56, x + w, 511);
      g.fill();
    }
  });
  cell(4, () => {
    g.strokeStyle = '#3d3022';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(256, 508);
    g.lineTo(256, 40);
    g.stroke();

    for (let i = 0; i < 46; i++) {
      const y = 482 - i * 9.8;
      const w = 232 * Math.sin(Math.PI * clamp(0.2 + (i / 46) * 0.78, 0, 1));

      for (const s of [-1, 1]) {
        twig(256, y, s > 0 ? -0.32 : Math.PI + 0.32, w, 2.4);
        for (let k = 0; k < 24; k++) {
          const t = (k + random()) / 24;
          g.strokeStyle = `hsl(${92 + random() * 34},${17 + random() * 12}%,${9 + random() * 15 + t * 5}%)`;
          g.lineWidth = 2.1;
          const x = 256 + s * w * t;
          const yy = y - w * t * 0.33;
          const q = random() < 0.5 ? 1 : -1;
          g.beginPath();
          g.moveTo(x, yy);
          g.lineTo(x + s * (9 + random() * 12), yy + q * (9 + random() * 13));
          g.stroke();
        }
      }
    }
  });

  cell(5, () => {
    g.fillStyle = '#6d6355';
    g.fillRect(0, 0, S, S);

    for (let i = 0; i < 2600; i++) {
      const l = 18 + random() * 42;
      g.fillStyle = `hsla(${24 + random() * 14},${8 + random() * 12}%,${l}%,.42)`;
      g.fillRect(random() * S, random() * S, 1.5 + random() * 6, 10 + random() * 80);
    }

    for (let i = 0; i < 90; i++) {
      g.strokeStyle = `rgba(20,14,8,${0.25 + random() * 0.4})`;
      g.lineWidth = 1 + random() * 2.5;
      const x = random() * S;
      const y = random() * S;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (random() - 0.5) * 18, y + 40 + random() * 120);
      g.stroke();
    }

    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(${96 + random() * 60},${112 + random() * 50},${70 + random() * 40},.13)`;
      g.beginPath();
      g.arc(random() * S, random() * S, 6 + random() * 38, 0, 7);
      g.fill();
    }
  });

  if (photoImages.bark) {
    cell(5, () => {
      for (const m of [0, 1]) {
        g.save();
        if (m) {
          g.translate(S, 0);
          g.scale(-1, 1);
        }

        g.drawImage(photoImages.bark, 0, 0, S / 2 + 1, S);
        g.restore();
      }

      g.fillStyle = 'rgba(96,84,70,.22)';
      g.fillRect(0, 0, S, S);
    });
  }

  cell(6, () => {
    g.strokeStyle = '#59633a';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(256, 508);
    g.lineTo(256, 20);
    g.stroke();

    for (let i = 0; i < 40; i++) {
      const y = 484 - i * 11.8;
      const w = 204 * Math.pow(1 - i / 42, 0.75) * (0.9 + random() * 0.16) + 8;

      for (const s of [-1, 1]) {
        for (let k = 0; k < 9; k++) {
          const t = k / 9;
          leaf(
            256 + s * w * t * 0.95,
            y - w * t * 0.33,
            (s > 0 ? -0.35 : Math.PI + 0.35) + (k % 2 ? 0.75 : -0.75),
            26 * (1 - t * 0.75) + 5,
            4,
            78 + random() * 20,
            30 + random() * 12,
            13 + random() * 12 + i * 0.15
          );
        }
      }
    }
  });

  g.fillStyle = '#141c0b';
  g.fillRect(3 * S, S, S, S);
  cell(7, () => {
    for (let i = 0; i < 5200; i++) {
      const q = i / 5200;
      leaf(
        random() * S,
        random() * S,
        random() * 6.28,
        14 + random() * 11,
        4 + random() * 2.6,
        74 + random() * 24,
        30 + random() * 14,
        8 + q * 15 + random() * 10
      );
    }
  });
  const im = g.getImageData(0, 0, S * 4, S * 3);
  const D = im.data;
  const W = S * 4;
  const average = [];

  for (let i = 0; i < 12; i++) {
    const a = [0, 0, 0];
    let n = 0;

    for (let y = 0; y < S; y += 2) {
      for (let x = 0; x < S; x += 2) {
        const k = (((i >> 2) * S + y) * W + (i % 4) * S + x) << 2;
        if (D[k + 3] > 200) {
          a[0] += D[k];
          a[1] += D[k + 1];
          a[2] += D[k + 2];
          n++;
        }
      }
    }

    average.push(a.map(v => v / n));
  }

  const out = new Uint8Array(D.length);
  for (let y = 0; y < S * 3; y++) {
    for (let x = 0; x < W; x++) {
      const k = (y * W + x) << 2;
      const o = ((S * 3 - 1 - y) * W + x) << 2;
      const i = ((y / S) | 0) * 4 + ((x / S) | 0);
      const a = D[k + 3];

      for (let j = 0; j < 3; j++) {
        out[o + j] = a > 20 ? D[k + j] : average[i][j];
      }

      out[o + 3] = a;
    }
  }

  const texture = new THREE.DataTexture(out, W, S * 3, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  return texture;
}
