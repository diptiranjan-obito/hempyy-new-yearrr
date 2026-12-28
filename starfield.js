import * as THREE from 'three';

/*
 * All star layers share one shader. Each point is drawn by the GPU as a single
 * sprite, so thousands of stars cost very little on a mobile GPU.
 */

const STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uScale;

  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);

    // Each star breathes at its own speed and phase.
    float twinkle = 0.78 + 0.22 * sin(uTime * (0.8 + aPhase * 1.6) + aPhase * 6.2831);
    vTwinkle = twinkle;
    vColor = aColor;

    float depthScale = uScale / max(-mvPosition.z, 1.0);
    gl_PointSize = max(aSize * uPixelRatio * depthScale, 1.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  uniform float uOpacity;

  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = clamp(length(uv) * 2.0, 0.0, 1.0);

    // Soft, cubic falloff gives each star a gentle glow instead of a hard dot.
    float core = 1.0 - d;
    float glow = core * core * core;

    float alpha = glow * vTwinkle * uOpacity;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(vColor, alpha);
    #include <colorspace_fragment>
  }
`;

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;

  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uBottom;
  uniform vec3 uGlow;
  uniform vec3 uGlowDir;

  varying vec3 vDir;

  void main() {
    vec3 dir = normalize(vDir);
    float h = dir.y;

    vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 0.85, h));
    col = mix(col, uBottom, smoothstep(0.0, -0.85, h));

    // A soft lavender haze in one part of the sky gives the scene depth.
    float glow = pow(max(dot(dir, normalize(uGlowDir)), 0.0), 5.0);
    col += uGlow * glow;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Warm, cool, and lavender star tints chosen to suit the cream and lavender palette. */
const STAR_TINTS = ['#fff4e0', '#f0e6ff', '#ffe1b8', '#d8e6ff', '#ffd9ea'].map(
  (hex) => new THREE.Color(hex)
);

function randomDirection(target) {
  const u = Math.random() * 2 - 1;
  const angle = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return target.set(s * Math.cos(angle), u, s * Math.sin(angle));
}

/** Box-Muller transform: a normally distributed random number. */
function gaussian() {
  const u = Math.max(Math.random(), 1e-6);
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * Creates a GPU point layer from prepared attribute arrays.
 * Each layer rotates slowly, so the stars feel alive rather than frozen.
 */
function buildLayer({ positions, sizes, phases, colors, opacity, scale, rate }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uScale: { value: scale },
      uOpacity: { value: opacity },
    },
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;

  return {
    object: points,
    update(dt, elapsed) {
      material.uniforms.uTime.value = elapsed;
      points.rotation.y += dt * rate;
    },
    setPixelRatio(ratio) {
      material.uniforms.uPixelRatio.value = ratio;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** A large, dark gradient sphere that surrounds the camera. */
export function createSkyDome() {
  const geometry = new THREE.SphereGeometry(2500, 32, 16);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color('#070a1f') },
      uHorizon: { value: new THREE.Color('#1a1433') },
      uBottom: { value: new THREE.Color('#020206') },
      uGlow: { value: new THREE.Color('#5a3f7a') },
      uGlowDir: { value: new THREE.Vector3(0.6, 0.2, -0.8) },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -1;

  return {
    object: mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** The main starfield: scattered, twinkling stars at varied distances. */
export function createStarfield({ count = 5000, radiusMin = 300, radiusMax = 1400 } = {}) {
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const dir = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    randomDirection(dir);
    const r = radiusMin + (radiusMax - radiusMin) * Math.pow(Math.random(), 1.4);
    positions[i * 3] = dir.x * r;
    positions[i * 3 + 1] = dir.y * r;
    positions[i * 3 + 2] = dir.z * r;

    // Most stars are small; a few are bright.
    sizes[i] = 0.5 + Math.pow(Math.random(), 5) * 2.8;
    phases[i] = Math.random();

    const tint = STAR_TINTS[Math.floor(Math.random() * STAR_TINTS.length)];
    const brightness = 0.55 + Math.random() * 0.45;
    colors[i * 3] = tint.r * brightness;
    colors[i * 3 + 1] = tint.g * brightness;
    colors[i * 3 + 2] = tint.b * brightness;
  }

  return buildLayer({
    positions,
    sizes,
    phases,
    colors,
    opacity: 1.0,
    scale: 620,
    rate: 0.0012,
  });
}

/** A faint, dusty band of stars tilted across the sky, suggesting the Milky Way. */
export function createMilkyWayBand({ count = 3000, radius = 1300 } = {}) {
  const normal = new THREE.Vector3(0.35, 1, 0.2).normalize();
  const tangentA = new THREE.Vector3().crossVectors(normal, new THREE.Vector3(0, 0, 1)).normalize();
  const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();

  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const dust = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spread = gaussian() * 0.14;

    dust
      .set(0, 0, 0)
      .addScaledVector(tangentA, Math.cos(angle))
      .addScaledVector(tangentB, Math.sin(angle))
      .addScaledVector(normal, spread)
      .normalize();

    const r = radius * (0.85 + Math.random() * 0.3);
    positions[i * 3] = dust.x * r;
    positions[i * 3 + 1] = dust.y * r;
    positions[i * 3 + 2] = dust.z * r;

    sizes[i] = 0.3 + Math.random() * 0.9;
    phases[i] = Math.random();

    // Stars are densest near the centre of the band and fade out towards its edges.
    const density = Math.exp(-(spread * spread) / (2 * 0.1 * 0.1));
    const tint = STAR_TINTS[Math.floor(Math.random() * STAR_TINTS.length)];
    const brightness = 0.2 + 0.5 * density;
    colors[i * 3] = tint.r * brightness;
    colors[i * 3 + 1] = tint.g * brightness;
    colors[i * 3 + 2] = tint.b * brightness;
  }

  return buildLayer({
    positions,
    sizes,
    phases,
    colors,
    opacity: 0.7,
    scale: 620,
    rate: 0.0006,
  });
}
