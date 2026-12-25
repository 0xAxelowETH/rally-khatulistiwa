// Paints the texture atlas of the simple props.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { createRandom } from '../core/math.js';
import { photoImages } from '../render/uniforms.js';

export function createPropAtlas() {
  const [c, g] = createCanvas(2048, 512);
  const random = createRandom(8);
  const S = 512;
  const K = 2;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 2048, 512);

  for (let i = 0; i < 12; i++) {
    const h = S / 12;
    const y = i * h;
    const l = (178 + random() * 62) | 0;
    const gradient = g.createLinearGradient(0, y, 0, y + h);
    gradient.addColorStop(0, `rgb(${(l * 0.72) | 0},${(l * 0.71) | 0},${(l * 0.69) | 0})`);
    gradient.addColorStop(0.18, `rgb(${l},${l},${l - 5})`);
    gradient.addColorStop(1, `rgb(${(l * 0.9) | 0},${(l * 0.9) | 0},${(l * 0.87) | 0})`);
    g.fillStyle = gradient;
    g.fillRect(0, y, S, h);
    g.fillStyle = 'rgba(12,8,5,.8)';
    g.fillRect(0, y, S, 3);

    for (let k = 0; k < 46; k++) {
      g.fillStyle =
        random() < 0.7
          ? `rgba(60,42,26,${0.05 + random() * 0.16})`
          : `rgba(255,250,235,${0.05 + random() * 0.12})`;
      g.fillRect(random() * S, y + 4 + random() * (h - 6), 30 + random() * 200, 1 + random() * 1.4);
    }

    for (let k = 0; k < 2; k++) {
      const x = random() * S;
      const q = y + h * 0.5;
      g.strokeStyle = 'rgba(50,32,18,.45)';
      g.lineWidth = 1.4;

      for (let w = 2; w < 9; w += 2.4) {
        g.beginPath();
        g.ellipse(x, q, w * 1.7, w, 0, 0, 7);
        g.stroke();
      }
    }

    g.fillStyle = 'rgba(20,12,8,.6)';
    for (const x of [40, 298, 470]) {
      g.fillRect(x + random() * 4, y + h * 0.5, 3, 3);
    }

    g.fillRect(random() * S, y, 2.5, h);
  }

  for (let k = 0; k < 40; k++) {
    const x = random() * S;
    const gradient = g.createLinearGradient(0, S * 0.55, 0, S);
    gradient.addColorStop(0, 'rgba(52,36,22,0)');
    gradient.addColorStop(1, 'rgba(52,36,22,.30)');
    g.fillStyle = gradient;
    g.fillRect(x, 0, 8 + random() * 40, S);
  }

  if (photoImages['planks-gray']) {
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = '#fff';
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#e9e6e0';
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'multiply';

    for (const y of [0, 1]) {
      g.drawImage(photoImages['planks-gray'], 0, (y * S) / 2, S, S / 2);
    }

    for (let k = 0; k < 40; k++) {
      const x = random() * S;
      const gradient = g.createLinearGradient(0, S * 0.5, 0, S);
      gradient.addColorStop(0, 'rgba(120,100,80,0)');
      gradient.addColorStop(1, 'rgba(120,100,80,.35)');
      g.fillStyle = gradient;
      g.fillRect(x, 0, 8 + random() * 40, S);
    }

    g.restore();
  }

  g.save();
  g.translate(S, 0);
  g.beginPath();
  g.rect(0, 0, S, S);
  g.clip();

  for (let i = 0; i < 40; i++) {
    const w = S / 40;
    const gradient = g.createLinearGradient(i * w, 0, i * w + w, 0);
    gradient.addColorStop(0, '#6f7070');
    gradient.addColorStop(0.3, '#c9cac8');
    gradient.addColorStop(0.55, '#f1f1ee');
    gradient.addColorStop(1, '#6f7070');
    g.fillStyle = gradient;
    g.fillRect(i * w, 0, w + 1, S);
  }

  for (let k = 0; k < 150; k++) {
    const x = random() * S;
    const y = random() * S;
    const h = 20 + random() * 190;
    const gradient = g.createLinearGradient(0, y, 0, y + h);
    const a = 0.1 + random() * 0.32;
    gradient.addColorStop(0, `rgba(${(118 + random() * 40) | 0},${(52 + random() * 24) | 0},20,${a})`);
    gradient.addColorStop(1, 'rgba(110,50,20,0)');
    g.fillStyle = gradient;
    g.fillRect(x, y, 4 + random() * 26, h);
  }

  for (const y of [170, 341]) {
    g.fillStyle = 'rgba(0,0,0,.5)';
    g.fillRect(0, y, S, 3);
    g.fillStyle = 'rgba(120,56,22,.35)';
    g.fillRect(0, y + 3, S, 16);
  }

  g.restore();
  g.setTransform(K, 0, 0, K, 0, 0);

  {
    const S = 256;

    // Corner arrow (red and white).
    g.save();
    g.translate(S * 2, 0);
    g.beginPath();
    g.rect(4, 4, S - 8, S - 8);
    g.clip();
    g.fillStyle = '#f4f1ea';
    g.fillRect(0, 0, S, S);
    g.fillStyle = '#c81f1f';

    for (let i = -1; i < 3; i++) {
      const x = i * 104 + 14;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 52, 0);
      g.lineTo(x + 116, 128);
      g.lineTo(x + 52, 256);
      g.lineTo(x, 256);
      g.lineTo(x + 64, 128);
      g.fill();
    }

    g.restore();
  }

  g.setTransform(1, 0, 0, 1, 0, 0);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  return texture;
}
