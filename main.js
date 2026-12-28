import * as THREE from 'three';
import { Engine } from './engine.js';
import { createSkyDome, createStarfield, createMilkyWayBand } from './starfield.js';

const appEl = document.getElementById('app');
const hudEl = document.getElementById('hud');
const beginBtn = document.getElementById('begin-btn');
const debugEl = document.getElementById('debug');
const errorEl = document.getElementById('error');

const DEFAULT_FOV = 70;
const FOCUS_FOV = 48;
const PITCH_LIMIT = 1.25;
const DRAG_SENSITIVITY = 0.0042;
const KEY_SPEED = 1.3;
const IDLE_BEFORE_DRIFT = 2.5;
const DRIFT_SPEED = 0.01;

let engine = null;
try {
  engine = new Engine(appEl);
} catch (err) {
  console.error('Engine failed to start:', err);
  errorEl.textContent = 'This expedition needs WebGL. Please open it in a recent Chrome, Edge or Safari.';
  errorEl.hidden = false;
}

if (engine) boot(engine);

function boot(engine) {
  const { scene, camera, renderer } = engine;
  const canvas = renderer.domElement;

  // Scene content for Milestone 0
  const sky = createSkyDome();
  const stars = createStarfield({ count: engine.preset.starCount });
  const dust = createMilkyWayBand({ count: engine.preset.dustCount });
  scene.add(sky.object, dust.object, stars.object);

  const initialRatio = renderer.getPixelRatio();
  stars.setPixelRatio(initialRatio);
  dust.setPixelRatio(initialRatio);

  engine.onResize(() => {
    const ratio = renderer.getPixelRatio();
    stars.setPixelRatio(ratio);
    dust.setPixelRatio(ratio);
  });

  // Look state
  const look = { yaw: 0, pitch: 0, yawVel: 0, pitchVel: 0 };
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const keys = new Set();
  const warp = { target: DEFAULT_FOV };

  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let elapsed = 0;
  let lastInteraction = -10;
  let focused = false;
  let debugTimer = 0;

  const showDebug = new URLSearchParams(window.location.search).has('debug');
  if (showDebug) debugEl.hidden = false;

  function markInteraction() {
    lastInteraction = elapsed;
  }

  // ----- Pointer (mouse and touch) -----
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    look.yawVel = 0;
    look.pitchVel = 0;
    markInteraction();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    look.yaw -= dx * DRAG_SENSITIVITY;
    look.pitch -= dy * DRAG_SENSITIVITY;

    // Remember the throw speed so the view keeps gliding briefly after release.
    look.yawVel = -dx * DRAG_SENSITIVITY * 60;
    look.pitchVel = -dy * DRAG_SENSITIVITY * 60;
    markInteraction();
  });

  const endDrag = () => {
    dragging = false;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // ----- Keyboard (desktop) -----
  const arrowKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  window.addEventListener('keydown', (e) => {
    if (!arrowKeys.includes(e.key)) return;
    e.preventDefault();
    keys.add(e.key);
    markInteraction();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key));
  window.addEventListener('blur', () => keys.clear());

  // ----- Begin / Reset button -----
  beginBtn.addEventListener('click', () => {
    focused = !focused;
    warp.target = focused ? FOCUS_FOV : DEFAULT_FOV;
    hudEl.classList.toggle('is-focused', focused);
    beginBtn.textContent = focused ? 'Reset view' : 'Begin';
    markInteraction();
  });

  // ----- Save battery when the tab is hidden -----
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) engine.stop();
    else engine.start();
  });

  // ----- Frame update -----
  function update(dt, t) {
    elapsed = t;

    // Keyboard look
    if (keys.has('ArrowLeft')) look.yaw += KEY_SPEED * dt;
    if (keys.has('ArrowRight')) look.yaw -= KEY_SPEED * dt;
    if (keys.has('ArrowUp')) look.pitch += KEY_SPEED * dt;
    if (keys.has('ArrowDown')) look.pitch -= KEY_SPEED * dt;

    // Inertia after a drag or throw
    if (!dragging) {
      look.yaw += look.yawVel * dt;
      look.pitch += look.pitchVel * dt;
      const damping = Math.exp(-dt * 3.0);
      look.yawVel *= damping;
      look.pitchVel *= damping;
    }

    // Slow idle drift when the user has been still for a while
    if (!dragging && t - lastInteraction > IDLE_BEFORE_DRIFT) {
      look.yaw += DRIFT_SPEED * dt;
    }

    look.pitch = THREE.MathUtils.clamp(look.pitch, -PITCH_LIMIT, PITCH_LIMIT);

    euler.set(look.pitch, look.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);

    // Smooth field-of-view transition for the Begin button
    const fovDelta = warp.target - camera.fov;
    if (Math.abs(fovDelta) > 0.01) {
      camera.fov += fovDelta * Math.min(1, dt * 2.2);
      camera.updateProjectionMatrix();
    }

    stars.update(dt, t);
    dust.update(dt, t);

    if (showDebug) {
      debugTimer += dt;
      if (debugTimer >= 0.5) {
        debugTimer = 0;
        debugEl.textContent =
          `FPS ${engine.fps} · quality ${engine.quality} · ` +
          `pixel ratio ${renderer.getPixelRatio()} · ` +
          `stars ${engine.preset.starCount} + dust ${engine.preset.dustCount}`;
      }
    }
  }

  engine.onUpdate(update);
  engine.start();
}
