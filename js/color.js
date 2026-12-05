// OKHSL / OKHSV -> sRGB, after Björn Ottosson's reference implementation
// (https://bottosson.github.io/posts/colorpicker/). Hue is in degrees here.

function oklabToLinearSrgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

function srgbTransfer(x) {
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function computeMaxSaturation(a, b) {
  let k0, k1, k2, k3, k4, wl, wm, ws;
  if (-1.88170328 * a - 0.80936493 * b > 1) {
    k0 = 1.19086277; k1 = 1.76576728; k2 = 0.59662641; k3 = 0.75515197; k4 = 0.56771245;
    wl = 4.0767416621; wm = -3.3077115913; ws = 0.2309699292;
  } else if (1.81444104 * a - 1.19445276 * b > 1) {
    k0 = 0.73956515; k1 = -0.45954404; k2 = 0.08285427; k3 = 0.12541070; k4 = 0.14503204;
    wl = -1.2684380046; wm = 2.6097574011; ws = -0.3413193965;
  } else {
    k0 = 1.35733652; k1 = -0.00915799; k2 = -1.15130210; k3 = -0.50559606; k4 = 0.00692167;
    wl = -0.0041960863; wm = -0.7034186147; ws = 1.7076147010;
  }
  let S = k0 + k1 * a + k2 * b + k3 * a * a + k4 * a * b;
  const kl = 0.3963377774 * a + 0.2158037573 * b;
  const km = -0.1055613458 * a - 0.0638541728 * b;
  const ks = -0.0894841775 * a - 1.2914855480 * b;
  const l_ = 1 + S * kl, m_ = 1 + S * km, s_ = 1 + S * ks;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  const ldS = 3 * kl * l_ * l_, mdS = 3 * km * m_ * m_, sdS = 3 * ks * s_ * s_;
  const ldS2 = 6 * kl * kl * l_, mdS2 = 6 * km * km * m_, sdS2 = 6 * ks * ks * s_;
  const f = wl * l + wm * m + ws * s;
  const f1 = wl * ldS + wm * mdS + ws * sdS;
  const f2 = wl * ldS2 + wm * mdS2 + ws * sdS2;
  S = S - f * f1 / (f1 * f1 - 0.5 * f * f2);
  return S;
}

function findCusp(a, b) {
  const S = computeMaxSaturation(a, b);
  const rgb = oklabToLinearSrgb(1, S * a, S * b);
  const L = Math.cbrt(1 / Math.max(rgb[0], rgb[1], rgb[2]));
  return { L, C: L * S };
}

function findGamutIntersection(a, b, L1, C1, L0, cusp) {
  let t;
  if ((L1 - L0) * cusp.C - (cusp.L - L0) * C1 <= 0) {
    t = cusp.C * L0 / (C1 * cusp.L + cusp.C * (L0 - L1));
  } else {
    t = cusp.C * (L0 - 1) / (C1 * (cusp.L - 1) + cusp.C * (L0 - L1));
    const dL = L1 - L0, dC = C1;
    const kl = 0.3963377774 * a + 0.2158037573 * b;
    const km = -0.1055613458 * a - 0.0638541728 * b;
    const ks = -0.0894841775 * a - 1.2914855480 * b;
    const ldt = dL + dC * kl, mdt = dL + dC * km, sdt = dL + dC * ks;
    const L = L0 * (1 - t) + t * L1, C = t * C1;
    const l_ = L + C * kl, m_ = L + C * km, s_ = L + C * ks;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    const l1 = 3 * ldt * l_ * l_, m1 = 3 * mdt * m_ * m_, s1 = 3 * sdt * s_ * s_;
    const l2 = 6 * ldt * ldt * l_, m2 = 6 * mdt * mdt * m_, s2 = 6 * sdt * sdt * s_;
    const step = (w0, w1, w2) => {
      const v = w0 * l + w1 * m + w2 * s - 1;
      const v1 = w0 * l1 + w1 * m1 + w2 * s1;
      const v2 = w0 * l2 + w1 * m2 + w2 * s2;
      const u = v1 / (v1 * v1 - 0.5 * v * v2);
      return u >= 0 ? -v * u : Number.MAX_VALUE;
    };
    t += Math.min(
      step(4.0767416621, -3.3077115913, 0.2309699292),
      step(-1.2684380046, 2.6097574011, -0.3413193965),
      step(-0.0041960863, -0.7034186147, 1.7076147010),
    );
  }
  return t;
}

const K1 = 0.206, K2 = 0.03, K3 = (1 + K1) / (1 + K2);
const toeInv = x => (x * x + K1 * x) / (K3 * (x + K2));
const toST = cusp => ({ S: cusp.C / cusp.L, T: cusp.C / (1 - cusp.L) });

function getSTMid(a, b) {
  const S = 0.11516993 + 1 / (7.44778970 + 4.15901240 * b + a * (-2.19557347 + 1.75198401 * b + a * (-2.13704948 - 10.02301043 * b + a * (-4.24894561 + 5.38770819 * b + 4.69891013 * a))));
  const T = 0.11239642 + 1 / (1.61320320 - 0.68124379 * b + a * (0.40370612 + 0.90148123 * b + a * (-0.27087943 + 0.61223990 * b + a * (0.00299215 - 0.45399568 * b - 0.14661872 * a))));
  return { S, T };
}

function getCs(L, a, b) {
  const cusp = findCusp(a, b);
  const Cmax = findGamutIntersection(a, b, L, 1, L, cusp);
  const stMax = toST(cusp);
  const k = Cmax / Math.min(L * stMax.S, (1 - L) * stMax.T);
  const stMid = getSTMid(a, b);
  let Ca = L * stMid.S, Cb = (1 - L) * stMid.T;
  const Cmid = 0.9 * k * Math.sqrt(Math.sqrt(1 / (1 / (Ca ** 4) + 1 / (Cb ** 4))));
  Ca = L * 0.4; Cb = (1 - L) * 0.8;
  const C0 = Math.sqrt(1 / (1 / (Ca * Ca) + 1 / (Cb * Cb)));
  return { C0, Cmid, Cmax };
}

const clamp01 = x => Math.min(1, Math.max(0, x));
const finish = rgb => rgb.map(c => clamp01(srgbTransfer(c)));

/** OKHSL to sRGB (0..1 each). h in degrees, s and l in 0..1. */
export function okhsl(h, s, l) {
  if (l >= 1) return [1, 1, 1];
  if (l <= 0) return [0, 0, 0];
  const a = Math.cos(h / 180 * Math.PI), b = Math.sin(h / 180 * Math.PI);
  const L = toeInv(l);
  if (s <= 0) return finish(oklabToLinearSrgb(L, 0, 0));
  const { C0, Cmid, Cmax } = getCs(L, a, b);
  const mid = 0.8, midInv = 1.25;
  let C;
  if (s < mid) {
    const t = midInv * s;
    const k1 = mid * C0, k2 = 1 - k1 / Cmid;
    C = t * k1 / (1 - k2 * t);
  } else {
    const t = (s - mid) / (1 - mid);
    const k0 = Cmid, k1 = (1 - mid) * Cmid * Cmid * midInv * midInv / C0, k2 = 1 - k1 / (Cmax - Cmid);
    C = k0 + t * k1 / (1 - k2 * t);
  }
  return finish(oklabToLinearSrgb(L, C * a, C * b));
}

/** OKHSV to sRGB (0..1 each). h in degrees, s and v in 0..1. */
export function okhsv(h, s, v) {
  if (v <= 0) return [0, 0, 0];
  const a = Math.cos(h / 180 * Math.PI), b = Math.sin(h / 180 * Math.PI);
  const cusp = findCusp(a, b);
  const { S: Smax, T: Tmax } = toST(cusp);
  const S0 = 0.5, k = 1 - S0 / Smax;
  const Lv = 1 - s * S0 / (S0 + Tmax - Tmax * k * s);
  const Cv = s * Tmax * S0 / (S0 + Tmax - Tmax * k * s);
  let L = v * Lv, C = v * Cv;
  const Lvt = toeInv(Lv), Cvt = Cv * Lvt / Lv;
  const Lnew = toeInv(L);
  C = C * Lnew / L; L = Lnew;
  const scaleRgb = oklabToLinearSrgb(Lvt, a * Cvt, b * Cvt);
  const scaleL = Math.cbrt(1 / Math.max(scaleRgb[0], scaleRgb[1], scaleRgb[2], 0));
  L *= scaleL; C *= scaleL;
  return finish(oklabToLinearSrgb(L, C * a, C * b));
}

/** Accepts {"okhsl":[h,s,l]}, {"okhsv":[h,s,v]} or "#rrggbb". Returns sRGB [r,g,b] in 0..1. */
export function specToRgb(spec) {
  if (typeof spec === 'string' && spec.startsWith('#')) {
    const n = parseInt(spec.slice(1), 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }
  if (spec && spec.okhsl) return okhsl(...spec.okhsl);
  if (spec && spec.okhsv) return okhsv(...spec.okhsv);
  throw new Error(`Unrecognized color: ${JSON.stringify(spec)}`);
}

export const rgbToCss = ([r, g, b], alpha = 1) =>
  alpha >= 1 ? `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`
             : `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)} / ${alpha})`;
