// Light, sky, fog and film look for each time of day and weather.
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { uniforms } from './uniforms.js';

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const TIME_PRESETS = {
  morning: {
    zenith: '#559edd',
    horizon: '#f3e1c4',
    sun: '#ffd79a',
    sunDisc: 0.85,
    elevation: 19,
    azimuth: 60,
    sunColor: '#ffd9a6',
    sunIntensity: 3.3,
    skyLight: '#b4d2ec',
    groundLight: '#8a7656',
    ambientIntensity: 2.6,
    luminance: 1,
    exposure: 1.03,
    night: 0,
  },
  noon: {
    zenith: '#2f80d4',
    horizon: '#cbe3ee',
    sun: '#fff2d2',
    sunDisc: 0.5,
    elevation: 56,
    azimuth: 40,
    sunColor: '#fff1da',
    sunIntensity: 4.1,
    skyLight: '#c4def6',
    groundLight: '#968564',
    ambientIntensity: 3.4,
    luminance: 1,
    exposure: 1.0,
    night: 0,
  },
  dusk: {
    zenith: '#465791',
    horizon: '#ffb266',
    sun: '#ff9648',
    sunDisc: 1,
    elevation: 9,
    azimuth: -72,
    sunColor: '#ffa05a',
    sunIntensity: 3.8,
    skyLight: '#aaa8cc',
    groundLight: '#925f46',
    ambientIntensity: 3.0,
    luminance: 0.96,
    exposure: 1.14,
    night: 0,
  },
  night: {
    zenith: '#0e1a38',
    horizon: '#2a3f68',
    sun: '#8ea8da',
    sunDisc: 0.3,
    elevation: 38,
    azimuth: 25,
    sunColor: '#9ab0dc',
    sunIntensity: 1.5,
    skyLight: '#5468a0',
    groundLight: '#2f3140',
    ambientIntensity: 3.2,
    luminance: 0.26,
    exposure: 1.22,
    night: 1,
  },
};

const WEATHER_PRESETS = {
  clear: {
    overcast: 0,
    rain: 0,
    fog: 0.0018,
    fogTint: 0.82,
    cloud: 0.5,
    wind: 0.45,
    wet: 0.03,
    haze: 0.3,
    skyHaze: 0.01,
    hillHaze: 0.055,
  },
  overcast: {
    overcast: 0.72,
    rain: 0,
    fog: 0.003,
    fogTint: 0.9,
    cloud: 0.86,
    wind: 0.7,
    wet: 0.35,
    haze: 0.5,
    skyHaze: 0.026,
    hillHaze: 0.11,
  },
  rain: {
    overcast: 0.9,
    rain: 0.62,
    fog: 0.0062,
    cloud: 1,
    wind: 1,
    wet: 0.92,
    haze: 0.78,
    skyHaze: 0.085,
    hillHaze: 0.34,
    lightBoost: 1.7,
  },
  storm: {
    overcast: 1,
    rain: 1,
    fog: 0.0088,
    cloud: 1,
    wind: 1.9,
    wet: 1,
    haze: 0.9,
    storm: 1,
    skyHaze: 0.13,
    hillHaze: 0.6,
    lightBoost: 1.55,
  },
  smoke: {
    overcast: 0.5,
    rain: 0,
    fog: 0.0125,
    cloud: 0.35,
    wind: 0.5,
    wet: 0,
    haze: 1,
    smoke: 1,
    skyHaze: 0.55,
    hillHaze: 1.6,
  },
  fog: {
    overcast: 0.48,
    rain: 0,
    fog: 0.015,
    cloud: 0.8,
    wind: 0.15,
    wet: 0.5,
    haze: 1,
    skyHaze: 0.8,
    hillHaze: 2.2,
  },
};

export const TIMES_OF_DAY = { morning: 'Morning', noon: 'Midday', dusk: 'Dusk', night: 'Night' };

export const WEATHERS = {
  clear: 'Clear',
  overcast: 'Overcast',
  rain: 'Rain',
  storm: 'Storm',
  fog: 'Fog',
  smoke: 'Smoke haze',
  dynamic: 'Changing',
};

export function getEnvironment(tm, wx, hill) {
  const t = TIME_PRESETS[tm];
  const w = WEATHER_PRESETS[wx];
  const overcast = w.overcast;
  const z = hexToRgb(t.zenith);
  const h = hexToRgb(t.horizon);
  const l = c => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  const st = w.storm ? 0.74 : 1;
  const gz = [0.47, 0.54, 0.58].map(
    c => c * (t.night ? 0.13 : lerp(0.55, 1, l(z) * 1.4)) * st * (w.rain ? 0.95 : 1.04)
  );
  const gh = [0.72, 0.77, 0.78].map(
    c => c * (t.night ? 0.17 : lerp(0.6, 1, l(h) * 0.95)) * st * (w.rain ? 0.98 : 1)
  );

  if (tm === 'dusk') {
    gh[0] *= 1.12;
    gh[2] *= 0.9;
  }

  if (w.smoke) {
    const q = t.night ? 0.16 : lerp(0.62, 1, l(z));
    [0.6, 0.5, 0.4].forEach((v, i) => {
      gz[i] = v * q;
    });
    [0.8, 0.66, 0.5].forEach((v, i) => {
      gh[i] = v * q;
    });
  }

  const mix = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
  const el = t.elevation / 57.3;
  const az = t.azimuth / 57.3;
  const su = hexToRgb(t.sun);
  const night = t.night;
  const la = night ? Math.sqrt(w.lightBoost || 1) : w.lightBoost || 1;
  const hl = mix(hexToRgb(hill), [0.45, 0.5, 0.53], 0.3 * overcast).map(
    c => c * (night ? 0.16 : tm === 'dusk' ? 0.78 : 1)
  );

  return {
    zenith: mix(z, gz, overcast),
    horizon: mix(h, gh, overcast),
    sun: su.map(c => c * t.sunDisc * (1 - 0.93 * overcast)),
    dir: [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)],
    sunColor: mix(hexToRgb(t.sunColor), [0.9, 0.95, 1], overcast * 0.7),
    sunIntensity: t.sunIntensity * (1 - 0.7 * overcast),
    skyLight: mix(hexToRgb(t.skyLight), night ? [0.2, 0.26, 0.4] : [0.78, 0.84, 0.88], overcast * 0.7),
    groundLight: hexToRgb(t.groundLight),
    ambientIntensity: t.ambientIntensity * (1 + 0.62 * overcast) * (w.storm ? 0.88 : 1),
    exposure: t.exposure,
    luminance: t.luminance * (1 - 0.22 * overcast),
    night: night,
    fog: w.fog * (night ? 1.15 : 1),
    cloud: w.cloud,
    rain: w.rain,
    wet: w.wet,
    wind: w.wind,
    haze: w.haze,
    storm: w.storm || 0,
    fogTint: w.fogTint || 1,
    skyHaze: w.skyHaze,
    hillHaze: w.hillHaze,
    cloudLight: mix(
      su.map((c, i) => c * [1, 1.02, 1.05][i]),
      [0.8, 0.83, 0.86],
      overcast
    ).map(
      c => c * (night ? 0.24 : lerp(0.92, w.rain ? 0.98 : 1.12, overcast) * la) * (tm === 'dusk' ? 1.02 : 1)
    ),
    cloudAmbient: mix(z, h, 0.42).map((c, i) => lerp(c, gh[i], overcast * 0.7) * (night ? 0.55 : 0.58) * la),
    hill: hl,
    tree: [0.075, 0.105, 0.07].map(c => c * (night ? 0.25 : 1) * (1 + overcast * 0.35)),
  };
}

// Film look: saturation, contrast, gamma, black lift, shadow tint, highlight tint, exposure target of the
// eye.
const FILM_LOOKS = {
  morning: [1.14, 0.14, 0.92, 0.007, [-0.01, 0.003, 0.02], [0.022, 0.008, -0.012], 0.48],
  noon: [1.12, 0.17, 0.91, 0.005, [-0.01, 0.003, 0.018], [0.014, 0.006, -0.01], 0.52],
  dusk: [1.1, 0.15, 0.91, 0.008, [-0.006, 0.002, 0.02], [0.044, 0.01, -0.034], 0.47],
  night: [0.84, 0.14, 0.92, 0.008, [-0.008, 0.003, 0.02], [0.014, 0.008, 0], 0.22],
};

export function getFilmLook(tm, e) {
  const f = FILM_LOOKS[tm] || FILM_LOOKS.noon;
  const o = clamp((e.cloud - 0.5) * 2, 0, 1) * clamp(e.haze * 1.4 - 0.3, 0, 1);
  const k = 1 - 0.75 * o;
  return {
    saturation: f[0] - 0.02 * o,
    contrast: f[1] * (1 - 0.3 * o),
    gamma: f[2],
    warmth: f[3] + 0.008 * o,
    shadowTint: f[4].map((v, i) => lerp(v, [-0.012, 0.004, 0.018][i], o * 0.6)),
    highlightTint: f[5].map(v => v * k),
    exposureTarget: f[6] * (1 - 0.08 * o),
  };
}

export function mixEnvironments(a, b, k) {
  const o = {};
  for (const q in a) {
    o[q] = Array.isArray(a[q]) ? a[q].map((v, i) => lerp(v, b[q][i], k)) : lerp(a[q], b[q], k);
  }

  return o;
}

export function applyEnvironment(e, L) {
  uniforms.uZenith.value.set(...e.zenith);
  uniforms.uHorizon.value.set(...e.horizon);
  uniforms.uSun.value.set(...e.sun);
  uniforms.uSunDirection.value.set(...e.dir).normalize();
  uniforms.uCloud.value = e.cloud;
  uniforms.uRain.value = e.rain;
  uniforms.uWind.value = e.wind;
  uniforms.uNight.value = e.night;
  uniforms.uHaze.value = e.haze;
  uniforms.uHill.value.set(...e.hill);
  uniforms.uTree.value.set(...e.tree);
  uniforms.uLuminance.value = e.luminance;
  uniforms.uFogTint.value = e.fogTint;
  uniforms.uBackdrop.value.x = e.skyHaze;
  uniforms.uBackdrop.value.y = e.hillHaze;
  uniforms.uCloudLight.value.set(...e.cloudLight);
  uniforms.uCloudAmbient.value.set(...e.cloudAmbient);
  L.sun.color.setRGB(...e.sunColor, THREE.SRGBColorSpace);
  L.sun.intensity = e.sunIntensity;
  L.hemi.color.setRGB(...e.skyLight, THREE.SRGBColorSpace);
  L.hemi.groundColor.setRGB(...e.groundLight, THREE.SRGBColorSpace);
  L.hemi.intensity = e.ambientIntensity;
  L.scene.fog.density = e.fog;
  uniforms.uShadowStrength.value = clamp(e.sunIntensity / 3.6, 0, 1);
  L.renderer.toneMappingExposure = e.exposure * 1.12;
}
