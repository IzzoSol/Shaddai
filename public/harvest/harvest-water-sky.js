/**
 * harvest-water-sky.js — water surface and sky palette math.
 *
 * Shaddai original implementation. Clean-room: techniques re-derived from
 * general real-time rendering practice (summed directional waves with
 * analytic normals, time-of-day gradient palettes, buoyancy sampling) and
 * written from scratch. No third-party code or assets are reproduced.
 *
 * Browser: exposes window.ShaddaiWaterSky. Node: module.exports.
 */
(function (global) {
  'use strict';

  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lerp3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

  /**
   * Default wave set: directional sine waves { dirX, dirZ, wavelengthM,
   * amplitudeM, speed }. Directions need not be normalized.
   */
  var DEFAULT_WAVES = [
    { dirX: 1, dirZ: 0.3, wavelengthM: 18, amplitudeM: 0.22, speed: 1.1 },
    { dirX: -0.6, dirZ: 1, wavelengthM: 9, amplitudeM: 0.11, speed: 1.6 },
    { dirX: 0.8, dirZ: -0.7, wavelengthM: 4.5, amplitudeM: 0.05, speed: 2.3 },
    { dirX: -1, dirZ: -0.2, wavelengthM: 2.2, amplitudeM: 0.02, speed: 3.1 }
  ];

  function normalizeWaves(waves) {
    return (waves || DEFAULT_WAVES).map(function (w) {
      var len = Math.sqrt(w.dirX * w.dirX + w.dirZ * w.dirZ) || 1;
      return {
        dx: w.dirX / len, dz: w.dirZ / len,
        k: (2 * Math.PI) / w.wavelengthM,
        amp: w.amplitudeM,
        omega: w.speed * Math.sqrt(9.81 * (2 * Math.PI) / w.wavelengthM)
      };
    });
  }

  /** Water height at (x,z,time). waves optional (raw set); omit for defaults. */
  function waveHeight(x, z, time, waves) {
    var ws = normalizeWaves(waves);
    var h = 0;
    for (var i = 0; i < ws.length; i++) {
      h += ws[i].amp * Math.sin(ws[i].k * (ws[i].dx * x + ws[i].dz * z) - ws[i].omega * time);
    }
    return h;
  }

  /** Analytic surface normal at (x,z,time) from the same wave sum. */
  function waveNormal(x, z, time, waves) {
    var ws = normalizeWaves(waves);
    var dhx = 0, dhz = 0;
    for (var i = 0; i < ws.length; i++) {
      var phase = ws[i].k * (ws[i].dx * x + ws[i].dz * z) - ws[i].omega * time;
      var c = ws[i].amp * ws[i].k * Math.cos(phase);
      dhx += c * ws[i].dx; dhz += c * ws[i].dz;
    }
    var inv = 1 / Math.sqrt(dhx * dhx + 1 + dhz * dhz);
    return [-dhx * inv, inv, -dhz * inv];
  }

  /**
   * Buoyancy sample for a floating object: average height over sample offsets
   * plus pitch/roll from height differences. offsets: [[x,z],...] local.
   */
  function buoyancy(x, z, time, opts) {
    opts = opts || {};
    var offsets = opts.offsets || [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
    var waves = opts.waves;
    var sum = 0, hs = offsets.map(function (o) { var h = waveHeight(x + o[0], z + o[1], time, waves); sum += h; return h; });
    var mean = sum / hs.length;
    var spanX = 2, spanZ = 2;
    var pitch = Math.atan2((hs[3] - hs[4]), spanZ);
    var roll = Math.atan2((hs[1] - hs[2]), spanX);
    return { height: mean, pitchRad: pitch, rollRad: roll, samples: hs };
  }

  /**
   * Time-of-day sky palette. hour in [0,24). Keyframes: night, dawn, noon,
   * dusk; linear interpolation between neighbors (wrapping past midnight).
   * Returns { zenith, horizon, sunColor, sunIntensity, ambient }.
   */
  var SKY_KEYS = [
    { h: 0, zenith: [0.02, 0.03, 0.08], horizon: [0.05, 0.06, 0.12], sun: [0.2, 0.25, 0.4], sunI: 0.05, amb: 0.12 },
    { h: 6, zenith: [0.15, 0.25, 0.5], horizon: [0.95, 0.55, 0.3], sun: [1.0, 0.6, 0.35], sunI: 0.7, amb: 0.35 },
    { h: 12, zenith: [0.2, 0.45, 0.85], horizon: [0.65, 0.8, 0.95], sun: [1.0, 0.98, 0.92], sunI: 1.2, amb: 0.6 },
    { h: 18, zenith: [0.12, 0.2, 0.45], horizon: [0.9, 0.45, 0.25], sun: [1.0, 0.5, 0.3], sunI: 0.6, amb: 0.32 },
    { h: 24, zenith: [0.02, 0.03, 0.08], horizon: [0.05, 0.06, 0.12], sun: [0.2, 0.25, 0.4], sunI: 0.05, amb: 0.12 }
  ];

  function skyPalette(hour) {
    var h = ((hour % 24) + 24) % 24;
    for (var i = 0; i < SKY_KEYS.length - 1; i++) {
      var a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
      if (h >= a.h && h <= b.h) {
        var t = (h - a.h) / (b.h - a.h);
        return {
          zenith: lerp3(a.zenith, b.zenith, t),
          horizon: lerp3(a.horizon, b.horizon, t),
          sunColor: lerp3(a.sun, b.sun, t),
          sunIntensity: lerp(a.sunI, b.sunI, t),
          ambient: lerp(a.amb, b.amb, t)
        };
      }
    }
    return skyPalette(0);
  }

  /** Sun elevation/azimuth (radians) for an hour; elevation peaks at noon. */
  function sunPosition(hour) {
    var h = ((hour % 24) + 24) % 24;
    var dayT = (h - 6) / 12; // 0 at 06:00, 1 at 18:00
    var elevation = Math.sin(Math.max(0, Math.min(1, dayT)) * Math.PI) * (Math.PI / 3);
    var azimuth = dayT * Math.PI;
    return { elevationRad: elevation, azimuthRad: azimuth, isDay: h > 6 && h < 18 };
  }

  /** Sky gradient color at a view elevation t in [0,1] (0 horizon, 1 zenith). */
  function skyGradient(hour, t) {
    var p = skyPalette(hour);
    var s = Math.pow(clamp01(t), 0.6);
    return lerp3(p.horizon, p.zenith, s);
  }

  var api = {
    DEFAULT_WAVES: DEFAULT_WAVES, waveHeight: waveHeight, waveNormal: waveNormal,
    buoyancy: buoyancy, skyPalette: skyPalette, sunPosition: sunPosition, skyGradient: skyGradient
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ShaddaiWaterSky = api;
})(typeof window !== 'undefined' ? window : globalThis);
