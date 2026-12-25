import { dirGlsl } from './common';

// Every sky is `vec3 sky(vec3 d)` in untilted sky space (horizon at d.y = 0, forward -Z). Output is linear HDR.
// The gameplay camera sees only azimuth +-30 and elevation +8..-28 degrees, so compositions live in that window.

const PLANET = /* glsl */ `
// Distance to a unit sphere at centre c, or -1.
float hitSphere(vec3 d, vec3 c, float r){ float b = dot(d, c); float h = b * b - dot(c, c) + r * r; return h < 0.0 || b < 0.0 ? -1.0 : b - sqrt(h); }
`;

// Single-scattering shell around a unit planet at C, lit from L.
const ATMOSPHERE = /* glsl */ `
const float RA = 1.04, HS = 0.0065;
const vec3 BETA = vec3(1.4, 3.3, 8.2);
float sunDepth(vec3 p, vec3 L){
  float b = dot(p, L), r2 = dot(p, p);
  if (b < 0.0 && b * b - r2 + 0.998 > 0.0) return 60.0; // in the planet's shadow
  float far = -b + sqrt(max(b * b - r2 + RA * RA, 0.0)), dt = far / 8.0, sum = 0.0;
  for (int i = 0; i < 8; i++) sum += exp(-max(length(p + L * (float(i) + 0.5) * dt) - 1.0, 0.0) / HS) * dt;
  return sum;
}
vec3 atmosphere(vec3 d, vec3 C, vec3 L, float tMax, out vec3 transmit){
  transmit = vec3(1.0);
  float b = dot(d, C), h = b * b - dot(C, C) + RA * RA;
  if (h < 0.0 || b < 0.0) return vec3(0.0);
  h = sqrt(h);
  float t0 = b - h, t1 = b + h;
  if (tMax > 0.0) t1 = min(t1, tMax);
  float dt = (t1 - t0) / 40.0, depth = 0.0;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 40; i++) {
    vec3 p = d * (t0 + (float(i) + 0.5) * dt) - C;
    float rho = exp(-max(length(p) - 1.0, 0.0) / HS) * dt;
    depth += rho;
    sum += rho * exp(-BETA * (depth + sunDepth(p, L)));
  }
  transmit = exp(-BETA * depth);
  float mu = dot(d, L);
  float phase = 0.06 * (1.0 + mu * mu) + 0.035 * pow(max(mu, 0.0), 24.0);
  return sum * BETA * phase * 7.0;
}
`;

const MOON = /* glsl */ `
// Cratered sphere lit from L: returns coverage in a.
vec4 moonShade(vec3 n, vec3 L, float seed){
  float big = fbm(n * 3.0 + seed, 5);
  float craters = 0.0, height = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = 5.0 * pow(2.3, float(i));
    float v = n3(n * f + seed * 3.0);
    craters += smoothstep(0.62, 0.7, v) * (1.0 - smoothstep(0.7, 0.8, v)) / (1.0 + float(i));
    height += smoothstep(0.64, 0.82, v) / (1.0 + float(i));
  }
  vec3 bump = vec3(n3(n * 22.0 + 1.0), n3(n * 22.0 + 9.0), n3(n * 22.0 + 4.0)) - 0.5;
  float lit = max(dot(normalize(n + bump * 0.7), L), 0.0) * smoothstep(-0.05, 0.2, dot(n, L));
  float albedo = 0.35 + 0.9 * (big - 0.5) + craters * 0.25 - height * 0.12;
  return vec4(vec3(max(albedo, 0.05)) * (lit * vec3(1.0, 0.93, 0.85) + vec3(0.004, 0.006, 0.01)), 1.0);
}
`;

// ---------------------------------------------------------------- 1: high orbit
const ORBIT = /* glsl */ `
${PLANET}${ATMOSPHERE}${MOON}
const vec3 SUN = ${dirGlsl(17, -0.4)};
vec3 vortex(vec3 n, vec3 centre, float radius, float twist){
  vec3 axis = normalize(centre);
  float r = distance(n, axis) / radius;
  float a = twist * exp(-r * r);
  float c = cos(a), s = sin(a);
  return n * c + cross(axis, n) * s + axis * dot(axis, n) * (1.0 - c);
}
float cloudCover(vec3 n){
  vec3 q = vortex(n, ${dirGlsl(-20, 62)}, 0.2, 5.0);
  q = vortex(q, ${dirGlsl(35, 40)}, 0.14, -4.5);
  q = vortex(q, ${dirGlsl(-62, 38)}, 0.17, 4.0);
  vec3 warp = vec3(fbm(q * 5.0, 4), fbm(q * 5.0 + 31.0, 4), fbm(q * 5.0 + 57.0, 4)) - 0.5;
  float base = fbm(q * 9.0 + warp * 3.2, 6);
  float fine = fbm(q * 38.0 + warp * 6.0, 4);
  return smoothstep(0.47, 0.76, base + (fine - 0.5) * 0.45);
}
vec3 stars(vec3 d){
  // Milky Way: only the unresolved glow is baked; individual stars are a live layer.
  vec3 pole = normalize(vec3(0.42, 0.75, 0.3));
  float band = exp(-pow(dot(d, pole) * 3.4, 2.0));
  float dust = smoothstep(0.42, 0.68, fbm(d * 9.0 + fbm(d * 4.0, 4) * 3.0, 6));
  float glow = fbm(d * 5.0, 5);
  return vec3(0.0012, 0.0016, 0.0028) + band * (vec3(0.008, 0.0085, 0.012) + vec3(0.028, 0.022, 0.019) * glow * glow) * (1.0 - 0.85 * dust);
}
vec3 sky(vec3 d){
  const float RHO = radians(56.0);
  const float D = 1.0 / sin(RHO);
  const vec3 C = vec3(0.0, -sin(RHO) * D, -cos(RHO) * D);
  float t = hitSphere(d, C, 1.0);
  vec3 color;
  if (t < 0.0) {
    color = stars(d);
    vec3 moonAt = ${dirGlsl(-17, 3.6)};
    const float MR = 0.026;
    float tm = hitSphere(d, moonAt, sin(MR));
    if (tm > 0.0) color = moonShade(normalize(d * tm - moonAt), normalize(vec3(0.85, 0.3, 0.1)), 4.0).rgb * 0.24;
    float mu = max(dot(d, SUN), 0.0);
    color += vec3(1.0, 0.78, 0.55) * (smoothstep(0.999975, 0.99999, mu) * 30.0 + pow(mu, 3000.0) * 1.6 + pow(mu, 260.0) * 0.12);
  } else {
    vec3 n = normalize(d * t - C);
    // Surface light is swung a little toward the camera's right so the dawn band has width.
    vec3 Ls = normalize(SUN + vec3(0.42, 0.2, 0.0));
    float mu = dot(n, Ls);
    float day = smoothstep(-0.06, 0.3, mu);
    vec3 sunlight = mix(vec3(1.0, 0.36, 0.14), vec3(1.0, 0.93, 0.86), smoothstep(0.02, 0.32, mu));
    float land = fbm(n * 7.0 + fbm(n * 13.0, 5) * 2.2, 7);
    float ground = smoothstep(0.52, 0.535, land);
    vec3 albedo = mix(vec3(0.012, 0.03, 0.06), mix(vec3(0.085, 0.07, 0.05), vec3(0.045, 0.055, 0.035), n3(n * 60.0)) * (0.6 + 1.2 * (fbm(n * 90.0, 4) - 0.3)), ground);
    float cloud = cloudCover(n);
    float shadow = cloudCover(normalize(n + Ls * 0.012));
    color = albedo * (1.0 - 0.6 * shadow) * sunlight * day * 1.5;
    color = mix(color, sunlight * vec3(0.5, 0.52, 0.55) * day * (1.0 - 0.45 * smoothstep(0.0, 0.6, shadow - cloud + 0.3)) * 1.5, cloud);
    // Night side: moonlight keeps cloud swirls legible, city webs glow dimly between them.
    float night = 1.0 - smoothstep(-0.04, 0.1, mu);
    float moonlit = max(dot(n, normalize(vec3(-0.5, 0.75, 0.45))), 0.0);
    color += night * mix(albedo * 0.09 + vec3(0.0012, 0.0022, 0.0045), vec3(0.016, 0.023, 0.038) * (0.3 + moonlit) * (0.45 + 1.1 * smoothstep(0.35, 0.7, fbm(n * 55.0 + cloud * 2.0, 5))), cloud);
    float people = smoothstep(0.45, 0.62, fbm(n * 16.0 + 7.0, 4)) * (0.25 + 0.75 * ground);
    vec3 wp = n * 210.0 + vec3(fbm(n * 70.0, 3), fbm(n * 70.0 + 5.0, 3), 0.0) * 3.0;
    float web = pow(1.0 - abs(n3(wp) * 2.0 - 1.0), 18.0) * smoothstep(0.35, 0.75, n3(n * 90.0 + 3.0)) + pow(1.0 - abs(n3(wp * 2.7 + 9.0) * 2.0 - 1.0), 14.0) * 0.45;
    float hubs = smoothstep(0.7, 0.95, n3(n * 150.0)) * (0.4 + n3(n * 700.0));
    color += vec3(0.11, 0.062, 0.028) * people * (web * 0.5 + hubs * 1.1) * night * (1.0 - cloud * 0.9);
  }
  vec3 transmit;
  vec3 air = atmosphere(d, C, SUN, t, transmit);
  color = color * transmit + air;
  // Thin airglow shell just above the limb on the night side.
  float b = dot(d, C), impact = sqrt(max(dot(C, C) - b * b, 0.0));
  if (t < 0.0) color += vec3(0.004, 0.02, 0.022) * exp(-pow((impact - 1.028) / 0.004, 2.0)) + vec3(0.006, 0.012, 0.03) * exp(-max(impact - 1.0, 0.0) / 0.014);
  else color += vec3(0.008, 0.02, 0.045) * pow(1.0 - clamp(dot(normalize(d * t - C), -d), 0.0, 1.0), 6.0);
  return color;
}
`;

// ---------------------------------------------------------------- 2: lunar wreckage
// The Moon from low orbit under a grazing sun from the left, Earth far off in the upper right.
const DEBRIS = /* glsl */ `
${PLANET}
const vec3 SUN = normalize(vec3(-0.88, 0.13, 0.45));
const float RHO = radians(42.0);
const vec3 AXIS = ${dirGlsl(0, -46)};
const vec3 C = AXIS / sin(RHO);
const vec3 EARTH = ${dirGlsl(18.5, 3.4)};
vec3 hash33(vec3 p){ p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
// Crater profile at x radii from the centre: height in .x, slope in .y (both per radius).
vec2 bowl(float x){
  if (x < 1.0) return vec2(-0.36 + 0.5 * x * x * x, 1.5 * x * x);
  float t = max(1.7 - x, 0.0) / 0.7;
  return vec2(0.14 * t * t, -0.4 * t);
}
// One octave of craters, one candidate per cell of a lattice: gradient over the unit sphere, height in .w.
vec4 craters(vec3 n, float f, float keep){
  vec3 p = n * f, base = floor(p - 0.5);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < min(uSamples, 1) * 8; i++) {
    vec3 cell = base + vec3(i & 1, (i >> 1) & 1, i >> 2);
    vec3 r = hash33(cell + f);
    if (r.x > keep) continue;
    vec3 o = p - cell - 0.25 - 0.5 * hash33(cell + f + 31.0);
    float radius = 0.12 + 0.31 * r.y * r.y, len = max(length(o), 1e-4);
    if (len > radius * 1.7) continue;
    vec2 h = bowl(len / radius) * (0.45 + 0.75 * r.z); // old craters are shallower
    sum += vec4(o / len * h.y, h.x * radius / f);
  }
  return sum;
}
// The few large craters that carry the composition: flat floor and central peak. xy = where on screen, w = radius.
const vec4 BIG[5] = vec4[5](vec4(-23.0, -12.0, 0.0, 0.075), vec4(22.0, -21.0, 0.0, 0.085), vec4(-12.0, -7.0, 0.0, 0.034), vec4(-27.0, -24.0, 0.0, 0.06), vec4(6.0, -7.4, 0.0, 0.04));
vec3 bigCentre[5];
vec4 bigCraters(vec3 n){
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 5; i++) {
    vec3 o = n - bigCentre[i];
    float radius = BIG[i].w, len = max(length(o), 1e-4);
    float x = len / radius;
    if (x > 1.7) continue;
    x *= 1.0 + 0.09 * (n3(n * 90.0) - 0.5); // slightly ragged rim
    vec2 h = bowl(x) * 0.5;
    if (x < 1.0 && h.x < -0.11) h = vec2(-0.11, 0.0); // lava-flat floor
    // Slumped terraces down the inner wall and a central peak.
    float wall = smoothstep(0.55, 0.7, x) * (1.0 - smoothstep(0.9, 1.0, x));
    float step1 = x * 22.0 + 9.0 * n3(n * 45.0); // broken, uneven ledges
    h += wall * vec2(0.008 * sin(step1), 0.17 * cos(step1));
    float peak = 0.15 * exp(-x * x * 20.0);
    sum += vec4(o / len * (h.y - 40.0 * x * peak), (h.x + peak) * radius);
  }
  return sum;
}
vec4 relief(vec3 n, float maria){
  n += (vec3(n3(n * 55.0), n3(n * 55.0 + 19.0), n3(n * 55.0 + 37.0)) - 0.5) * 0.009;
  float keep = 0.95 - 0.7 * maria; // the lava plains are young and smooth
  vec4 sum = bigCraters(n);
  // Loop bounds read a uniform (it is at least 1) so the D3D compiler cannot unroll them into a slow compile.
  float f = 5.0;
  for (int i = 0; i < min(uSamples, 1) * 4; i++) { sum += craters(n, f, keep * 0.8); f *= 2.2; }
  return sum;
}
vec3 skyFrom(float az, float el){ float a = radians(az), e = radians(el); return vec3(sin(a) * cos(e), sin(e), -cos(a) * cos(e)); }
vec3 moonSurface(vec3 n, vec3 d){
  for (int i = 0; i < 5; i++) {
    vec3 v = skyFrom(BIG[i].x, BIG[i].y);
    float hit = hitSphere(v, C, 1.0);
    bigCentre[i] = normalize(v * (hit > 0.0 ? hit : dot(v, C)) - C);
  }
  float maria = smoothstep(0.5, 0.57, fbm(n * 3.3 + 4.0, 6));
  float detail = 1.0 - smoothstep(0.1, 0.35, PX * 120.0 / max(dot(n, -d), 0.08));
  float mu = dot(n, SUN);
  vec3 along = SUN - n * mu;
  float flatLen = max(length(along), 1e-4), rise = mu / flatLen;
  along /= flatLen;
  // Sample 0 is the surface itself, the rest march toward the sun; one call site keeps the compile short.
  vec4 g = vec4(0.0);
  vec3 N = n;
  float mu0 = 0.0, shadow = smoothstep(-0.04, 0.03, mu), s = 0.0;
  for (int k = 0; k < min(uSamples, 1) * 12; k++) {
    vec4 r = relief(normalize(n + along * s), maria);
    if (k == 0) {
      g = r;
      // Finest craterlets and regolith only shape the shading, fading out before they alias.
      g.xyz += craters(n, 120.0, 0.55).xyz * detail * 0.7;
      // Hummocks and regolith from three turned noise octaves (single octaves show the lattice).
      float f = 30.0;
      vec3 q = n;
      for (int i = 0; i < 3; i++) {
        q = ROT * q;
        vec3 p = q * f;
        g.xyz += (vec3(n3(p), n3(p + 19.0), n3(p + 37.0)) - 0.5) * 0.24 * (i == 2 ? detail : 1.0);
        f *= 2.7;
      }
      N = normalize(n - (g.xyz - n * dot(g.xyz, n)));
      mu0 = max(dot(N, SUN), 0.0);
      if (shadow <= 0.0 || mu0 <= 0.0) break;
      s = 0.0012;
    } else {
      shadow *= clamp(0.5 + (g.w + s * rise + 0.5 * s * s - r.w) / max(s * 0.06, 1e-5), 0.0, 1.0);
      if (shadow < 0.01) break;
      s *= 1.5;
    }
  }
  float muv = max(dot(N, -d), 0.05);
  float tone = fbm(n * 14.0, 5);
  float albedo = mix(0.21, 0.058, maria) * (0.65 + 0.7 * tone);
  // Bright ejecta: a young ray system plus pale haloes on scattered small craters.
  vec3 o = n - bigCentre[2];
  float far = length(o) / BIG[2].w;
  vec3 spoke = normalize(o - n * dot(o, n) + 1e-5);
  albedo *= 1.0 + 1.3 * smoothstep(0.5, 0.75, n3(spoke * 7.0)) * exp(-far / 4.0) * smoothstep(0.8, 1.3, far) + 0.8 * exp(-pow((far - 1.0) / 0.35, 2.0));
  albedo *= 1.0 + 0.5 * smoothstep(0.66, 0.9, fbm(n * 26.0 + 7.0, 3));
  albedo *= 1.0 + clamp(g.w * 90.0, -0.15, 0.45); // fresh rock on the rims, dust in the floors
  float lit = mix(mu0, mu0 / (mu0 + muv), 0.55) * shadow;
  vec3 color = albedo * (lit * vec3(1.0, 0.98, 0.95) * 1.25 + vec3(0.0025, 0.0045, 0.009) * (0.5 + max(dot(N, EARTH), 0.0)));
  // Calm the middle of the field, where the shots fly: detail stays bright at the horizon and the flanks.
  float calm = smoothstep(0.075, 0.2, -d.y) * (1.0 - 0.7 * smoothstep(0.25, 0.55, abs(d.x)));
  return color * (1.0 - 0.8 * calm);
}
vec3 earth(vec3 d, vec3 color){
  const float SIZE = radians(2.4);
  vec3 centre = EARTH / sin(SIZE);
  float off = length(cross(d, EARTH)) / sin(SIZE); // 1 at the limb
  if (dot(d, EARTH) < 0.9) return color;
  float t = hitSphere(d, centre, 1.0);
  vec3 air = vec3(0.1, 0.32, 0.95);
  if (t > 0.0) {
    vec3 n = normalize(d * t - centre);
    vec3 m = n.zxy;
    vec3 warp = vec3(fbm(m * 2.5, 4), fbm(m * 2.5 + 9.0, 4), fbm(m * 2.5 + 21.0, 4)) - 0.5;
    float land = smoothstep(0.52, 0.56, fbm(m * 2.2 + warp * 1.5 + 3.0, 7));
    vec3 ground = mix(vec3(0.05, 0.13, 0.035), vec3(0.27, 0.17, 0.07), smoothstep(0.42, 0.62, fbm(m * 7.0, 4)));
    vec3 albedo = mix(vec3(0.008, 0.045, 0.19), ground, land);
    albedo = mix(albedo, vec3(0.75), smoothstep(0.78, 0.9, abs(n.y) + warp.x * 0.3));
    float cloud = smoothstep(0.47, 0.74, fbm(m * vec3(3.0, 6.5, 3.0) + warp * 4.5, 7));
    albedo = mix(albedo, vec3(0.82, 0.85, 0.9), cloud);
    float mu = dot(n, SUN);
    float day = smoothstep(-0.12, 0.3, mu) * (0.35 + 0.65 * max(mu, 0.0));
    float rim = pow(1.0 - clamp(dot(n, -d), 0.0, 1.0), 2.5);
    return albedo * day * 1.25 + air * (rim * 0.85 + 0.035) * smoothstep(-0.2, 0.35, mu) + vec3(0.001, 0.002, 0.005);
  }
  vec3 n = normalize(d - EARTH * dot(d, EARTH));
  float side = smoothstep(-0.35, 0.5, dot(n, SUN));
  return color + air * side * (0.55 * exp(-(off - 1.0) / 0.05) + 0.05 * exp(-(off - 1.0) / 0.3));
}
vec3 sky(vec3 d){
  float t = hitSphere(d, C, 1.0);
  vec3 color;
  if (t > 0.0) color = moonSurface(normalize(d * t - C), d);
  else {
  // Only a faint Milky Way; the stars themselves are a live layer.
  float band = exp(-pow(dot(d, normalize(vec3(0.42, 0.75, 0.3))) * 3.6, 2.0));
  float lanes = smoothstep(0.42, 0.68, fbm(d * 9.0 + fbm(d * 4.0, 4) * 3.0, 6));
  float glow = fbm(d * 7.0, 5);
  color = vec3(0.0004, 0.0005, 0.0008) + band * vec3(0.0075, 0.0078, 0.0095) * glow * glow * 2.0 * (1.0 - 0.85 * lanes);
  color = earth(d, color);
  }
  return color;
}
`;

// ---------------------------------------------------------------- 3: re-entry
const REENTRY = /* glsl */ `
const vec3 SUN = ${dirGlsl(-13, -0.9)};
float deck(vec2 p, float seed){
  vec2 warp = vec2(fbm(vec3(p * 0.45, seed), 4), fbm(vec3(p * 0.45 + 7.0, seed), 4)) - 0.5;
  return fbm(vec3(p * vec2(0.55, 0.85) + warp * 2.6, seed), 7);
}
vec3 horizonColor(float toward){
  return mix(vec3(0.07, 0.016, 0.012), vec3(1.25, 0.4, 0.07), pow(toward, 6.0)) + vec3(0.9, 0.55, 0.22) * pow(toward, 60.0);
}
vec3 sky(vec3 d){
  float az = atan(d.x, -d.z);
  float el = asin(clamp(d.y, -1.0, 1.0));
  float h = el + 0.11 * az * az; // curved horizon
  float toward = max(cos(az + radians(13.0)), 0.0);
  vec3 horizon = horizonColor(toward);
  vec3 color;
  if (h > 0.0) {
    vec3 red = vec3(0.16, 0.03, 0.018) * (0.25 + 0.9 * toward * toward);
    color = vec3(0.002, 0.0022, 0.006) + vec3(0.008, 0.006, 0.02) * exp(-h / 0.22);
    color += red * exp(-h / 0.075) + horizon * exp(-h / 0.019);
    // Thin high cloud bars silhouetted in the afterglow.
    float bars = smoothstep(0.52, 0.72, fbm(vec3(az * 5.0, h * 130.0, 2.0) + fbm(vec3(az * 9.0, h * 40.0, 5.0), 4) * 1.5, 6));
    color *= 1.0 - 0.75 * bars * exp(-pow((h - 0.028) / 0.022, 2.0));
  } else {
    float depth = max(-h, 0.0008);
    float t = 1.0 / tan(depth + 0.004);
    vec2 p = vec2(sin(az), -cos(az)) * t * 0.9;
    vec3 ground = vec3(0.0028, 0.0022, 0.0042);
    ground += vec3(0.004, 0.0026, 0.003) * fbm(vec3(p * 1.7, 9.0), 6);
    vec2 toSun = vec2(-0.225, -0.974);
    float far = smoothstep(3.0, 18.0, t);
    for (int layer = 0; layer < 2; layer++) {
      float scale = layer == 0 ? 1.5 : 0.62;
      vec2 q = p * scale + float(layer) * 13.0;
      float density = deck(q, float(layer) * 5.0 + 1.0);
      float cover = smoothstep(0.5, 0.66, density);
      float lit = clamp((density - deck(q + toSun * 0.16, float(layer) * 5.0 + 1.0)) * 9.0 + 0.08, 0.0, 1.0);
      vec3 shade = mix(vec3(0.006, 0.0048, 0.01), vec3(0.018, 0.006, 0.008), far);
      vec3 sunlit = mix(vec3(0.03, 0.011, 0.012), vec3(0.42, 0.11, 0.028), far * toward * toward);
      ground = mix(ground, mix(shade, sunlit, lit), cover * (layer == 0 ? 0.92 : 0.85));
    }
    // Aerial perspective is confined to the horizon so the field stays dark.
    color = mix(ground, horizon * 0.5, exp(-depth / 0.028));
    color += horizon * 0.4 * exp(-depth / 0.008);
  }
  // Atmosphere line.
  color += vec3(0.9, 0.5, 0.25) * pow(toward, 4.0) * exp(-pow(h / 0.0028, 2.0));
  float mu = max(dot(d, SUN), 0.0);
  color += vec3(1.0, 0.5, 0.16) * (pow(mu, 1200.0) * 1.4 + pow(mu, 90.0) * 0.12) * smoothstep(-0.03, 0.01, h);
  // Plasma sheath: sheets streaming up past both flanks from a point below the ship.
  vec3 axis = ${dirGlsl(0, -48)};
  vec3 ax = normalize(cross(axis, vec3(0.0, 1.0, 0.0))), ay = cross(ax, axis);
  float radial = acos(clamp(dot(d, axis), -1.0, 1.0));
  float around = atan(dot(d, ay), dot(d, ax));
  vec3 sp = vec3(cos(around) * 7.0, sin(around) * 7.0, radial * 2.4);
  float wave = fbm(sp + fbm(sp * 0.6, 4) * 3.0, 6);
  float sheet = pow(1.0 - abs(wave * 2.0 - 1.0), 5.0);
  float fine = pow(fbm(vec3(cos(around) * 38.0, sin(around) * 38.0, radial * 3.0), 4), 2.5);
  float flank = smoothstep(0.32, 0.72, radial) * smoothstep(0.3, 0.62, abs(d.x)) * (1.0 - smoothstep(0.75, 0.95, d.y));
  color += vec3(0.42, 0.09, 0.025) * sheet * (0.15 + 2.2 * fine) * flank * 0.75;
  return color;
}
`;

// ---------------------------------------------------------------- 4: storm layer
const STORM = /* glsl */ `
const vec3 SUN = ${dirGlsl(-7, 1.5)};
// Units are kilometres; the camera is at the origin, above the deck.
const vec4 TOWERS[5] = vec4[5](
  vec4(-14.5, -24.0, 5.2, 3.2), vec4(17.0, -31.0, 5.6, 4.4), vec4(-27.0, -9.0, 8.0, 5.5),
  vec4(25.0, -6.0, 7.0, 4.0), vec4(5.0, -52.0, 3.5, -0.5));
float billow(vec3 p, int octaves){
  float v = 0.0, a = 0.55;
  for (int o = 0; o < octaves; o++) { v += a * abs(n3(p) * 2.0 - 1.0); p = ROT * p * 2.13 + 5.7; a *= 0.52; }
  return v;
}
float density(vec3 p, int octaves){
  float puff = billow(p * 0.42, octaves);
  float deckTop = -4.4 + (fbm(vec3(p.xz * 0.11, 3.0), 3) - 0.5) * 3.4;
  float shape = (deckTop - p.y) * 0.75 + (puff - 0.42) * 2.2;
  for (int i = 0; i < 5; i++) {
    vec4 tw = TOWERS[i];
    float rise = clamp((p.y + 5.0) / (tw.w + 5.0), 0.0, 1.0);
    float radius = tw.z * (1.0 - 0.35 * sin(rise * 3.0) + 0.55 * smoothstep(0.72, 0.95, rise)); // waist, then anvil
    float body = min((radius - length(p.xz - tw.xy)) * 0.5, (tw.w - p.y) * 0.8);
    shape = max(shape, body + (puff - 0.5) * 3.6);
  }
  return clamp(shape, 0.0, 1.0);
}
vec3 backdrop(vec3 d){
  float toward = max(dot(d, SUN), 0.0);
  vec3 color = mix(vec3(0.012, 0.017, 0.033), vec3(0.002, 0.003, 0.009), smoothstep(0.0, 0.35, d.y));
  float slit = exp(-pow((d.y - 0.004) / 0.019, 2.0));
  float torn = 0.08 + 2.4 * pow(fbm(vec3(atan(d.x, -d.z) * 6.0, d.y * 70.0, 4.0) + fbm(d * 14.0, 4) * 2.0, 6), 3.0);
  color += slit * torn * (vec3(0.05, 0.065, 0.1) + vec3(0.5, 0.56, 0.64) * pow(toward, 22.0));
  return color + vec3(0.08, 0.1, 0.14) * pow(toward, 30.0);
}
vec3 sky(vec3 d){
  vec3 color = vec3(0.0);
  float transmit = 1.0;
  float t = 3.0 + hash12(d.xy * 3971.0 + d.z * 1733.0) * 0.1; // differs per supersample
  vec3 L = normalize(vec3(-0.35, 0.5, -0.75));
  float dist = 0.0, weight = 0.0;
  for (int i = 0; i < 230; i++) {
    vec3 p = d * t;
    float step = 0.09 + t * 0.0075;
    if (t > 75.0 || transmit < 0.015 || (p.y > 6.0 && d.y > 0.0) || p.y < -9.0) break;
    float rho = density(p, 5);
    if (rho > 0.005) {
      float shade = density(p + L * 0.55, 3) * 0.9 + density(p + L * 1.7, 2);
      float sun = exp(-shade * 2.0);
      float height = clamp((p.y + 6.5) / 9.0, 0.0, 1.0);
      vec3 ambient = mix(vec3(0.0025, 0.0032, 0.007), vec3(0.016, 0.022, 0.044), height * height);
      vec3 lit = ambient + vec3(0.085, 0.105, 0.17) * sun * (0.35 + 0.65 * height);
      // Silver lining on anything between the viewer and the slit of light.
      lit += vec3(0.3, 0.34, 0.42) * sun * pow(max(dot(d, SUN), 0.0), 12.0) * smoothstep(-0.12, 0.02, d.y);
      lit *= 1.0 - 0.45 * smoothstep(0.1, 0.45, -d.y);
      float alpha = 1.0 - exp(-rho * step * 2.4);
      color += transmit * alpha * lit;
      dist += transmit * alpha * t;
      weight += transmit * alpha;
      transmit *= 1.0 - alpha;
    } else step *= 1.6;
    t += step;
  }
  vec3 behind = backdrop(d);
  if (weight > 0.0) {
    float fog = 1.0 - exp(-dist / weight / 85.0);
    color = mix(color, behind * weight * 0.7 + vec3(0.008, 0.012, 0.024) * weight, fog);
  }
  if (d.y < -0.05) behind = mix(behind, vec3(0.003, 0.004, 0.009), smoothstep(0.05, 0.2, -d.y));
  return color + behind * transmit;
}
`;

// ---------------------------------------------------------------- 5: last city
const CITY = /* glsl */ `
const float H = 9.0;           // camera height above the streets, in city blocks
const float FAR = 190.0;
const vec2 FIRES[5] = vec2[5](vec2(-12.0, -31.0), vec2(14.0, -46.0), vec2(-38.0, -75.0), vec2(9.0, -92.0), vec2(34.0, -26.0));
const mat2 GRID = mat2(0.891, 0.454, -0.454, 0.891);
float gHit; // distance to whatever city() hit, so smoke stays behind nearer roofs
vec2 ih(vec2 c){ vec3 p = fract(vec3(c.xyx) * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.xx + p.yz) * p.zy); }
float fireLight(vec2 w){
  float sum = 0.0;
  for (int i = 0; i < 5; i++) { vec2 o = w - FIRES[i]; sum += exp(-dot(o, o) / 26.0); }
  return sum;
}
float buildingHeight(vec2 cell){
  vec2 r = ih(cell);
  float district = n3(vec3(cell * 0.07, 2.0));
  float height = 0.15 + r.x * r.x * 1.6 + smoothstep(0.55, 0.85, district) * r.y * 3.0;
  if (r.y > 0.985) height += 3.0 + r.x * 3.0;
  // Distant downtown spires are what break the horizon.
  float far = smoothstep(55.0, 100.0, length(cell));
  if (r.x > 0.982) height += far * smoothstep(0.55, 0.75, district) * (4.0 + r.y * r.y * 12.0);
  // Burnt-out blocks around each fire, so the flames are seen rather than walled in.
  return height * (1.0 - 0.85 * min(fireLight(transpose(GRID) * cell) * 1.6, 1.0));
}
vec3 haze(vec3 d){
  float az = atan(d.x, -d.z);
  float glow = fbm(vec3(az * 4.0, 1.0, 6.0), 4);
  return vec3(0.014, 0.012, 0.017) + vec3(0.11, 0.045, 0.018) * pow(glow, 3.0);
}
vec3 overcast(vec3 d){
  float t = 7.0 / max(d.y + 0.035, 0.02);
  vec2 p = d.xz * t;
  vec2 warp = vec2(fbm(vec3(p * 0.05, 1.0), 4), fbm(vec3(p * 0.05 + 9.0, 1.0), 4)) - 0.5;
  float c = fbm(vec3(p * 0.075 + warp * 2.4, 4.0), 7);
  float body = smoothstep(0.36, 0.72, c);
  float lit = fireLight(p * 3.0) + 0.5 * fireLight(p * 1.3);
  vec3 cloud = vec3(0.004, 0.0045, 0.008) + body * (vec3(0.022, 0.017, 0.022) + vec3(0.17, 0.055, 0.016) * min(lit, 1.2) + vec3(0.02, 0.012, 0.009) * pow(c, 3.0) * 4.0);
  return mix(haze(d), cloud, smoothstep(0.0, 0.11, d.y));
}
vec3 city(vec3 d){
  vec2 rd = GRID * d.xz;
  vec2 cell = floor(vec2(0.5));
  cell = vec2(0.0);
  vec2 step2 = sign(rd);
  vec2 inv = 1.0 / max(abs(rd), vec2(1e-5));
  vec2 side = 0.5 * inv;
  vec2 ro = vec2(0.5);
  float tIn = 0.0;
  float tGround = d.y < 0.0 ? H / -d.y : 1e5;
  for (int i = 0; i < 260; i++) {
    float tOut = min(side.x, side.y);
    if (tIn > FAR || tIn > tGround) break;
    float height = buildingHeight(cell);
    vec2 r = ih(cell + 17.0);
    vec2 margin = vec2(0.1) + 0.14 * r;
    if (height > 6.0) margin = vec2(0.02 + 0.2 * r.x, 0.02 + 0.2 * r.y);
    // Avenues every seventh block.
    if (mod(cell.x, 7.0) < 0.5 || mod(cell.y, 11.0) < 0.5) height = 0.0;
    float yOut = H + d.y * tOut, yIn = H + d.y * tIn;
    if (height > 0.0 && min(yIn, yOut) < height) {
      vec2 lo = cell + margin - ro, hi = cell + 1.0 - margin - ro;
      vec2 t0 = lo * step2 * inv, t1 = hi * step2 * inv;
      t0 = mix(t0, t1, step(step2, vec2(0.0)));
      t1 = mix(hi * step2 * inv, lo * step2 * inv, step(step2, vec2(0.0)));
      float tx = max(t0.x, t0.y), ty = d.y < 0.0 ? (H - height) / -d.y : 0.0;
      float enter = max(tx, ty);
      float leave = min(min(t1.x, t1.y), tGround);
      if (d.y > 0.0) leave = min(leave, (height - H) / d.y);
      if (enter < leave && enter > 0.0) {
        float y = H + d.y * enter;
        vec2 at = rd * enter + ro;
        vec2 world = transpose(GRID) * at;
        float fire = fireLight(world);
        vec3 color;
        if (d.y < 0.0 && ty >= tx) {
          vec2 uv = (at - cell - margin) / (1.0 - 2.0 * margin);
          float rim = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
          vec2 block = floor(uv * (2.0 + floor(r * 3.0)));
          color = vec3(0.0045, 0.0052, 0.0075) * (0.45 + 1.1 * ih(block + cell * 7.0).x);
          color += vec3(0.006, 0.0065, 0.009) * (1.0 - smoothstep(0.03, 0.09, rim));
          color += vec3(0.05, 0.015, 0.004) * fire * 0.35;
        } else {
          bool xface = t0.x > t0.y;
          float u = xface ? at.y : at.x;
          float facing = xface ? 1.0 : 0.55;
          vec2 wuv = vec2(u * 11.0, y * 9.0);
          vec2 id = floor(wuv);
          vec2 fw = abs(fract(wuv) - 0.5);
          float detail = 1.0 - smoothstep(35.0, 80.0, enter);
          vec2 pick = ih(id + cell * 31.0);
          float floorOn = step(0.45, ih(vec2(id.y, cell.x * 13.0 + cell.y)).x);
          float win = (1.0 - smoothstep(0.24, 0.34, fw.x)) * (1.0 - smoothstep(0.18, 0.3, fw.y));
          float occupied = max(step(0.35, r.x), step(2.5, height));
          float lit = step(0.8 - 0.25 * floorOn, pick.x) * occupied;
          float mean = 0.055 * occupied;
          vec3 warm = mix(vec3(0.11, 0.066, 0.035), vec3(0.055, 0.065, 0.075), step(0.82, r.y));
          color = vec3(0.0028, 0.0032, 0.005) * facing;
          color += warm * mix(mean, win * lit * (0.25 + 0.75 * pick.y), detail) * (0.6 + 0.4 * facing);
          color += vec3(0.075, 0.022, 0.005) * fire * facing * exp(-y * 0.8);
          color += vec3(0.022, 0.012, 0.007) * exp(-y * 4.0); // street glow climbing the walls
        }
        gHit = enter;
        return mix(haze(d), color, exp(-enter / 85.0));
      }
    }
    tIn = tOut;
    if (side.x < side.y) { side.x += inv.x; cell.x += step2.x; }
    else { side.y += inv.y; cell.y += step2.y; }
  }
  if (d.y < 0.0 && tGround < FAR) {
    gHit = tGround;
    vec2 at = rd * tGround + ro;
    vec2 world = transpose(GRID) * at;
    float fire = fireLight(world);
    vec2 f = abs(fract(at) - 0.5);
    float street = smoothstep(0.36, 0.5, max(f.x, f.y));
    float avenue = step(mod(floor(at.x), 7.0), 0.5) + step(mod(floor(at.y), 11.0), 0.5);
    vec3 color = vec3(0.002, 0.0022, 0.003) + vec3(0.016, 0.009, 0.005) * street * (0.4 + n3(vec3(at * 0.6, 1.0)));
    if (avenue > 0.0) {
      float lane = min(abs(fract(at.x) - 0.3), abs(fract(at.x) - 0.7));
      lane = min(lane, min(abs(fract(at.y) - 0.3), abs(fract(at.y) - 0.7)));
      color += vec3(0.028, 0.017, 0.01) * (0.35 + exp(-lane * 22.0)) * (0.5 + n3(vec3(at * 1.7, 5.0)));
    }
    float embers = pow(fbm(vec3(world * 1.6, 3.0), 4), 4.0);
    color += vec3(0.65, 0.16, 0.025) * fire * embers * 3.5 + vec3(0.02, 0.005, 0.001) * fire;
    return mix(haze(d), color, exp(-tGround / 85.0));
  }
  return d.y < 0.012 ? haze(d) : overcast(d);
}
vec3 smoke(vec3 d, vec3 color){
  float flat2 = max(length(d.xz), 1e-4);
  vec2 dir = d.xz / flat2;
  for (int i = 0; i < 5; i++) {
    vec2 at = FIRES[i];
    float along = dot(at, dir);
    if (along <= 0.0) continue;
    float t = along / flat2;
    float y = H + d.y * t;
    if (y < 0.0 || y > 22.0 || t > gHit + 1.5) continue;
    float across = dot(at, vec2(-dir.y, dir.x)) + y * y * 0.022 + y * 0.12;
    float width = 0.9 + y * 0.2;
    vec3 p = vec3(across * 0.55, y * 0.45, float(i) * 7.0);
    float billow = fbm(p + fbm(p * 0.8, 4) * 2.6, 6);
    float body = 1.0 - smoothstep(0.35, 1.15, abs(across) / width + (0.55 - billow) * 2.2);
    float alpha = body * (1.0 - smoothstep(13.0, 22.0, y)) * smoothstep(0.0, 1.8, y) * 0.88;
    vec3 tint = vec3(0.007, 0.007, 0.01) + vec3(0.42, 0.11, 0.018) * exp(-y * 0.45) * (0.2 + 2.0 * billow * billow) + vec3(0.025, 0.014, 0.012) * smoothstep(0.45, 0.75, billow);
    color = mix(color, mix(haze(d), tint, exp(-t / 130.0)), alpha);
    color += vec3(0.5, 0.13, 0.02) * exp(-y * 2.2) * exp(-across * across / 1.6) * exp(-t / 110.0) * 0.5;
  }
  return color;
}
vec3 sky(vec3 d){
  gHit = 1e5;
  vec3 color = smoke(d, city(d));
  return color + haze(d) * 0.9 * exp(-abs(d.y) / 0.025);
}
`;

export const SKIES: readonly string[] = [ORBIT, DEBRIS, REENTRY, STORM, CITY];
