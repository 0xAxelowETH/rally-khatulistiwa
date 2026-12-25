// Small DEFLATE decoder for the packed building model.

/** Deflate decoder (RFC 1951); a = input bytes, n = output length. */
export function inflate(a, n) {
  const o = new Uint8Array(n);
  let p = 0;
  let q = 0;
  let b = 0;
  let k = 0;

  const bit = c => {
    while (k < c) {
      b |= a[p++] << k;
      k += 8;
    }

    const v = b & ((1 << c) - 1);
    b >>>= c;
    k -= c;

    return v;
  };

  const tree = L => {
    const c = new Uint16Array(16);
    const f = new Uint16Array(17);
    const s = new Uint16Array(L.length);

    for (const l of L) {
      c[l]++;
    }

    c[0] = 0;
    for (let i = 1; i < 16; i++) {
      f[i + 1] = f[i] + c[i];
    }

    for (let i = 0; i < L.length; i++) {
      if (L[i]) {
        s[f[L[i]]++] = i;
      }
    }

    return { c, s };
  };

  const codes = t => {
    let v = 0;
    let m = 0;
    let i = 0;

    for (let l = 1; l < 16; l++) {
      if (!k) {
        b = a[p++];
        k = 8;
      }

      v |= b & 1;
      b >>>= 1;
      k--;
      const c = t.c[l];

      if (v - c < m) {
        return t.s[i + v - m];
      }

      i += c;
      m = (m + c) << 1;
      v <<= 1;
    }

    throw 'Corrupt DEFLATE data';
  };

  const LB = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195,
    227, 258,
  ];

  const LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];

  const DB = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
    4097, 6145, 8193, 12289, 16385, 24577,
  ];

  const UR = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  for (let end = 0; !end;) {
    end = bit(1);
    const j = bit(2);
    let H, D;

    if (!j) {
      b = k = 0;
      const l = a[p] | (a[p + 1] << 8);
      p += 4;
      o.set(a.subarray(p, p + l), q);
      p += l;
      q += l;
      continue;
    }

    if (j === 1) {
      const L = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280);
      H = tree(L);
      D = tree(new Uint8Array(30).fill(5));
    } else {
      const h = bit(5) + 257;
      const d = bit(5) + 1;
      const c = bit(4) + 4;
      const C = new Uint8Array(19);
      const L = new Uint8Array(h + d);

      for (let i = 0; i < c; i++) {
        C[UR[i]] = bit(3);
      }

      const T = tree(C);
      for (let i = 0; i < h + d;) {
        const s = codes(T);
        if (s < 16) {
          L[i++] = s;
          continue;
        }

        const v = s === 16 ? L[i - 1] : 0;
        let r = s === 16 ? 3 + bit(2) : s === 17 ? 3 + bit(3) : 11 + bit(7);

        while (r--) {
          L[i++] = v;
        }
      }

      H = tree(L.subarray(0, h));
      D = tree(L.subarray(h));
    }

    for (let s; (s = codes(H)) !== 256;) {
      if (s < 256) {
        o[q++] = s;
      } else {
        s -= 257;
        let l = LB[s] + bit(LE[s]);
        const e = codes(D);
        const x = e < 4 ? 0 : (e >> 1) - 1;
        let r = q - DB[e] - (x > 0 ? bit(x) : 0);

        while (l--) {
          o[q++] = o[r++];
        }
      }
    }
  }

  return o;
}
