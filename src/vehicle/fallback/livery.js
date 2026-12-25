// Paints the livery of the procedural cars.
import * as THREE from 'three';
import { createCanvas } from '../../core/canvas.js';
import { CARS } from '../../physics/cars.js';
import { BODY_SHAPES, interpolateProfile } from './body-shapes.js';

const FONT = 'italic 800 ';
const FONT_NUMBER = 'px "Saira Extra Condensed","Arial Narrow",sans-serif';
export const S = 2048;

export function paintLivery(id, pal, number) {
  const [A, B, D] = pal;
  const [c, g] = createCanvas(S, S);
  const b = BODY_SHAPES[id];
  const L = b.zf - b.zr;
  const X = z => ((b.zf - z) / L) * S;
  const Y = y => 505 - ((y - 0.15) / 1.75) * 500;
  const sp = CARS.find(q => q.id === id);
  const P = L / S;
  const K = '#070708';
  g.fillStyle = A;
  g.fillRect(0, 0, S, S);

  const poly = (col, ...p) => {
    g.fillStyle = col;
    g.beginPath();
    p.forEach(q => g.lineTo(...q));
    g.fill();
  };

  const line = (w, col, ...p) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    p.forEach(q => g.lineTo(...q));
    g.stroke();
  };

  // Nose on the left. The right side is mirrored, but its lettering stays readable.
  const side = flip => {
    const T = (t, z, y, h, col, it = FONT) => {
      g.save();
      g.translate(X(z), Y(y));

      if (flip) {
        g.scale(-1, 1);
      }

      g.font = it + h + FONT_NUMBER;
      g.fillStyle = col;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t, 0, 0);
      g.restore();
    };

    const zr = b.zr;
    const H = 1.95;

    // Graphics: a broken band from the door to the rear with leaf-shaped fins.
    poly(
      B,
      [X(zr), Y(H)],
      [X(zr + 1.55), Y(H)],
      [X(zr + 1.75), Y(0.92)],
      [X(zr + 1.02), Y(0.62)],
      [X(zr + 1.24), Y(0.15)],
      [X(zr), Y(0.15)]
    );
    poly(
      D,
      [X(zr + 1.55), Y(H)],
      [X(zr + 1.72), Y(H)],
      [X(zr + 1.9), Y(0.94)],
      [X(zr + 1.16), Y(0.62)],
      [X(zr + 1.38), Y(0.15)],
      [X(zr + 1.24), Y(0.15)],
      [X(zr + 1.02), Y(0.62)],
      [X(zr + 1.75), Y(0.92)]
    );

    for (let i = 0; i < 4; i++) {
      const z = zr + 0.16 + i * 0.19;
      const y = 0.8 - i * 0.02;
      poly(
        i === 1 ? D : A,
        [X(z), Y(y + 0.12)],
        [X(z + 0.12), Y(y + 0.12)],
        [X(z + 0.3), Y(y - 0.26)],
        [X(z + 0.18), Y(y - 0.26)]
      );
    }

    poly(D, [X(b.zf), Y(0.52)], [X(b.zf - 0.62), Y(0.6)], [X(b.zf - 0.62), Y(0.555)], [X(b.zf), Y(0.44)]);
    const dz = b.cowl - 0.74;
    const m = b.sill + 0.43;
    g.fillStyle = '#f8f7f3';
    g.fillRect(X(dz + 0.29), Y(m + 0.2), 0.58 / P, Y(m - 0.19) - Y(m + 0.2));
    g.fillStyle = D;
    g.fillRect(X(dz + 0.29), Y(m + 0.2), 0.58 / P, 24);
    T('RALLY KHATULISTIWA', dz, m + 0.165, 21, D === '#f3f1ec' || D === '#e9e6df' ? '#111' : '#fff', '700 ');
    T(number, dz, m - 0.02, 150, '#0c0b0b');
    T('RIMBA COFFEE', zr + 0.55, m - 0.19, 60, A === B ? D : A);
    T('TRABAS TYRES', b.zf - 0.3, 0.665, 34, B);
    T('PANTERA OIL', dz - 0.72, m + 0.27, 34, '#fff');
    T('WORKSHOP 88', dz + 0.05, b.sill + 0.12, 34, '#fff');
    g.fillStyle = K;

    if (b.clad) {
      g.fillRect(0, Y(b.sill + 0.075), S, 80);
      for (const z of sp.axleZ) {
        g.beginPath();
        g.ellipse(X(z), Y(sp.r + 0.02), (b.arch + 0.045) / P, ((b.arch + 0.045) / 1.75) * 500, 0, 0, 7);
        g.fill();
      }
    } else {
      g.fillRect(0, Y(b.sill + 0.03), S, 60);
    }

    if (b.style === 'modern') {
      const v = sp.axleZ[0] - b.arch - 0.1;
      poly(K, [X(v), Y(0.7)], [X(v - 0.17), Y(0.74)], [X(v - 0.13), Y(0.42)], [X(v), Y(0.36)]);

      for (let i = 0; i < 4; i++) {
        line(5, '#303236', [X(v - 0.01), Y(0.44 + i * 0.07)], [X(v - 0.14), Y(0.475 + i * 0.07)]);
      }

      const w = sp.axleZ[1] + b.arch + 0.06;
      poly(K, [X(w + 0.16), Y(0.8)], [X(w + 0.03), Y(0.83)], [X(w + 0.0), Y(0.62)], [X(w + 0.1), Y(0.6)]);
    }

    // Door gap.
    const bt = z => interpolateProfile(b.belt, z);
    const dl = [[b.cowl - 0.16, b.cowl - 1.28]];

    if ((b.sedan && id !== 'kancil') || id === 'badak') {
      dl.push([b.cowl - 1.31, b.cowl - 2.06]);
    }

    for (const [z0, z1] of dl) {
      for (const [w, col, o] of [
        [7, 'rgba(0,0,0,.85)', 0],
        [2.5, 'rgba(255,255,255,.22)', 5],
      ]) {
        line(
          w,
          col,
          [X(z0) + o, Y(bt(z0))],
          [X(z0 + 0.035) + o, Y(b.sill + 0.16)],
          [X(z0) + o, Y(b.sill + 0.09) - o],
          [X(z1 + 0.05) + o, Y(b.sill + 0.09) - o],
          [X(z1 + 0.015) + o, Y(b.sill + 0.3)],
          [X(z1) + o, Y(bt(z1))]
        );
      }

      g.fillStyle = K;
      g.beginPath();
      g.ellipse(X(z1 + 0.15), Y(bt(z1) - 0.1), 42, 13, 0, 0, 7);
      g.fill();
      g.fillStyle = '#5a5d61';
      g.fillRect(X(z1 + 0.2), Y(bt(z1) - 0.095), 56, 7);
    }

    line(
      6,
      'rgba(0,0,0,.8)',
      [X(b.cowl + 0.1), Y(1.05)],
      [X(b.cowl + 0.12), Y(0.8)],
      [X(sp.axleZ[0] - b.arch * 0.9), Y(0.68)]
    );
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(X(zr + 0.62), Y(bt(zr + 0.6) - 0.1), 32, 0, 7);
    g.stroke();

    // Soft shading around the wheel arches and along the underside.
    for (const z of sp.axleZ) {
      const G = g.createRadialGradient(X(z), Y(sp.r), (b.arch / P) * 0.9, X(z), Y(sp.r), (b.arch / P) * 1.55);
      G.addColorStop(0, 'rgba(0,0,0,.55)');
      G.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = G;
      g.fillRect(X(z) - 420, 0, 840, 512);
    }

    const gradient = g.createLinearGradient(0, Y(b.sill + 0.34), 0, Y(b.sill));
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = gradient;
    g.fillRect(0, Y(b.sill + 0.34), S, 300);
  };
  const reg = (y, h, f, x = 0, w = S) => {
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    f();
    g.restore();
  };

  reg(0, 512, () => side(false));
  reg(512, 512, () => side(true));

  // Top: world x -> vertical canvas axis.
  reg(1024, 512, () => {
    const Z = x => 256 + (x / 1.9) * 512;
    g.fillStyle = A;
    g.fillRect(0, 0, S, 512);
    poly(B, [X(b.wt), 0], [X(b.wt), 512], [S, 512], [S, 0]);
    poly(B, [X(b.zf), Z(0.13)], [X(b.cowl), Z(0.34)], [X(b.cowl), Z(-0.34)], [X(b.zf), Z(-0.13)]);
    poly(D, [X(b.zf), Z(0.05)], [X(b.cowl), Z(0.14)], [X(b.cowl), Z(-0.14)], [X(b.zf), Z(-0.05)]);
    const t2 = (b.wt + b.rt) / 2;
    poly(
      A,
      [X(b.wt - 0.02), Z(0.6)],
      [X(t2 + 0.1), Z(0.14)],
      [X(t2 + 0.1), Z(-0.14)],
      [X(b.wt - 0.02), Z(-0.6)]
    );

    const T = (t, z, x, h, col, rotation = Math.PI / 2, it = FONT) => {
      g.save();
      g.translate(X(z), Z(x));
      g.rotate(rotation);
      g.font = it + h + FONT_NUMBER;
      g.fillStyle = col;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t, 0, 0);
      g.restore();
    };

    g.fillStyle = '#f8f7f3';
    g.fillRect(X(t2 - 0.02) - 10, 256 - 95, 190, 190);
    T(number, t2 - 0.2, 0, 190, '#0c0b0b');
    T('RIMBA COFFEE', b.cowl + 0.5, 0, 62, D === '#0c0c0d' ? '#fff' : '#111');

    if (b.style === 'modern') {
      g.fillStyle = K;
      for (const s of [1, -1]) {
        for (let i = 0; i < 5; i++) {
          const z = b.cowl + 0.2 + i * 0.062;
          poly(
            K,
            [X(z), Z(s * 0.33)],
            [X(z + 0.045), Z(s * 0.33)],
            [X(z + 0.045 - 0.03), Z(s * 0.6)],
            [X(z - 0.03), Z(s * 0.6)]
          );
        }
      }

      poly(
        K,
        [X(b.cowl + 0.58), Z(0.2)],
        [X(b.cowl + 0.7), Z(0.17)],
        [X(b.cowl + 0.7), Z(-0.17)],
        [X(b.cowl + 0.58), Z(-0.2)]
      );
    }

    g.strokeStyle = 'rgba(0,0,0,.8)';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(X(b.cowl + 0.03), Z(0.7));
    g.lineTo(X(b.zf - 0.3), Z(0.6));
    g.quadraticCurveTo(X(b.zf - 0.1), Z(0.55), X(b.zf - 0.07), Z(0.3));
    g.lineTo(X(b.zf - 0.07), Z(-0.3));
    g.quadraticCurveTo(X(b.zf - 0.1), Z(-0.55), X(b.zf - 0.3), Z(-0.6));
    g.lineTo(X(b.cowl + 0.03), Z(-0.7));
    g.stroke();

    for (const s of [1, -1]) {
      g.fillStyle = '#8d9094';
      g.beginPath();
      g.arc(X(b.cowl + 0.84 > b.zf ? b.zf - 0.2 : b.cowl + 0.78), Z(s * 0.36), 9, 0, 7);
      g.fill();
    }

    g.fillStyle = K;
    g.fillRect(X(b.wt + 0.135), 0, 0.135 / P, 512);
    T('KHATULISTIWA', b.wt + 0.066, 0, 40, '#fff');

    if (b.sedan) {
      line(6, 'rgba(0,0,0,.8)', [X(b.rb - 0.05), Z(0.62)], [X(b.zr + 0.02), Z(0.6)]);
      line(6, 'rgba(0,0,0,.8)', [X(b.rb - 0.05), Z(-0.62)], [X(b.zr + 0.02), Z(-0.6)]);
    }
  });

  // Front
  const U = x => 512 + (x / 2) * 1024;
  const Q = y => 500 - ((y - 0.15) / 1.15) * 488;

  const hex = (x0, y0, x1, y1, s, col) => {
    g.save();
    g.beginPath();
    g.rect(U(x0), Q(y1), U(x1) - U(x0), Q(y0) - Q(y1));
    g.clip();
    g.strokeStyle = col;
    g.lineWidth = 2.4;

    for (let j = 0; j < 40; j++) {
      for (let i = 0; i < 70; i++) {
        const cx = U(x0) + (i + (j & 1) * 0.5) * s * 1.8;
        const cy = Q(y1) + j * s * 1.52;

        if (cx > U(x1) + s || cy > Q(y0) + s) {
          break;
        }

        g.beginPath();
        for (let k = 0; k < 7; k++) {
          g.lineTo(cx + Math.cos(k * 1.047 + 0.52) * s, cy + Math.sin(k * 1.047 + 0.52) * s);
        }

        g.stroke();
      }
    }

    g.restore();
  };

  const tx = (t, x, y, h, col, it = FONT) => {
    g.font = it + h + FONT_NUMBER;
    g.fillStyle = col;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t, U(x), Q(y));
  };

  reg(
    1536,
    512,
    () => {
      g.fillStyle = A;
      g.fillRect(0, 0, 1024, 512);

      if (b.style === 'modern') {
        poly(B, [U(-0.24), 0], [U(0.24), 0], [U(0.17), Q(0.62)], [U(-0.17), Q(0.62)]);
        poly(
          K,
          [U(-0.6), Q(0.275)],
          [U(0.6), Q(0.275)],
          [U(0.5), Q(0.565)],
          [U(0.4), Q(0.6)],
          [U(-0.4), Q(0.6)],
          [U(-0.5), Q(0.565)]
        );
        hex(-0.56, 0.29, 0.56, 0.59, 11, '#34373b');
        g.fillStyle = K;
        g.fillRect(U(-0.52), Q(0.45), U(0.52) - U(-0.52), 13);

        for (const s of [1, -1]) {
          poly(
            K,
            [U(s * 0.655), Q(0.27)],
            [U(s * 0.92), Q(0.32)],
            [U(s * 0.9), Q(0.6)],
            [U(s * 0.7), Q(0.545)]
          );
          for (let i = 0; i < 3; i++) {
            line(6, '#3a3d42', [U(s * (0.7 + i * 0.06)), Q(0.31)], [U(s * (0.725 + i * 0.055)), Q(0.54)]);
          }

          poly(
            D,
            [U(s * 0.6), Q(0.62)],
            [U(s * 0.9), Q(0.655)],
            [U(s * 0.9), Q(0.635)],
            [U(s * 0.6), Q(0.6)]
          );
        }

        poly(K, [U(-0.42), Q(0.7)], [U(0.42), Q(0.7)], [U(0.4), Q(0.672)], [U(-0.4), Q(0.672)]);
        g.fillStyle = K;
        g.fillRect(0, Q(0.262), 1024, 90);
        line(5, 'rgba(0,0,0,.7)', [0, Q(0.735)], [1024, Q(0.735)]);
        poly('#f4f4f2', [U(-0.045), Q(0.655)], [U(0), Q(0.7)], [U(0.045), Q(0.655)], [U(0), Q(0.625)]);
        poly('#c9130f', [U(-0.018), Q(0.655)], [U(0), Q(0.68)], [U(0.018), Q(0.655)], [U(0), Q(0.64)]);
        g.fillStyle = '#f5f4f0';
        g.fillRect(U(-0.17), Q(0.425), U(0.17) - U(-0.17), 44);
        tx('RK 88', 0, 0.375, 46, '#111');
        tx('TRABAS TYRES', 0.74, 0.245, 26, '#fff');
        tx('PANTERA OIL', -0.74, 0.245, 26, '#fff');
      } else if (b.style === 'jeep') {
        g.fillStyle = K;
        g.fillRect(U(-0.62), Q(1.03), U(0.62) - U(-0.62), Q(0.8) - Q(1.03));

        for (let i = -7; i <= 7; i++) {
          g.fillStyle = '#26282b';
          g.fillRect(U(i * 0.058) - 5, Q(1.02), 10, Q(0.81) - Q(1.02));
        }

        g.fillRect(0, Q(0.7), 1024, 400);
      } else {
        g.fillStyle = K;
        g.fillRect(U(-0.64), Q(0.735), U(0.64) - U(-0.64), Q(0.6) - Q(0.735));

        for (let i = 0; i < 7; i++) {
          g.fillStyle = '#54575b';
          g.fillRect(U(-0.62), Q(0.725 - i * 0.018), U(0.62) - U(-0.62), 3);
        }

        g.fillRect(U(-0.5), Q(0.42), U(0.5) - U(-0.5), 44);
      }

      const gradient = g.createLinearGradient(0, Q(0.5), 0, Q(0.2));
      gradient.addColorStop(0, 'rgba(0,0,0,0)');
      gradient.addColorStop(1, 'rgba(0,0,0,.5)');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 1024, 512);
    },
    0,
    1024
  );

  // Rear
  reg(
    1536,
    512,
    () => {
      g.fillStyle = B;
      g.fillRect(0, 0, 1024, 512);
      const y = interpolateProfile(b.belt, b.zr);
      poly(A, [0, Q(0.68)], [1024, Q(0.68)], [1024, Q(0.5)], [0, Q(0.5)]);

      if (b.style === 'modern') {
        g.fillStyle = K;
        g.fillRect(U(-0.88), Q(y - 0.045), U(0.88) - U(-0.88), Q(y - 0.185) - Q(y - 0.045));
        line(6, 'rgba(0,0,0,.85)', [U(-0.62), 0], [U(-0.6), Q(0.6)], [U(0.6), Q(0.6)], [U(0.62), 0]);
        poly(K, [0, Q(0.4)], [U(-0.7), Q(0.43)], [U(0.7), Q(0.43)], [1024, Q(0.4)], [1024, 512], [0, 512]);

        for (let i = -4; i <= 4; i++) {
          line(9, '#2b2d30', [U(i * 0.13), Q(0.4)], [U(i * 0.14), Q(0.2)]);
        }

        tx('KHATULISTIWA', 0, 0.725, 62, A);
        g.fillStyle = '#f5f4f0';
        g.fillRect(U(-0.18), Q(0.575), U(0.18) - U(-0.18), 46);
        tx('RK 88', 0, 0.522, 48, '#111');
      } else {
        line(6, 'rgba(0,0,0,.85)', [U(-0.62), 0], [U(-0.62), Q(0.62)], [U(0.62), Q(0.62)], [U(0.62), 0]);
        g.fillStyle = K;
        g.fillRect(0, Q(b.sill + 0.1), 1024, 400);
        tx('KHATULISTIWA', 0, y - 0.1, 54, A);
      }
    },
    1024,
    1024
  );
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  return texture;
}
