import * as THREE from 'three';

/**
 * Quality presets. Lower presets use fewer pixels and fewer stars,
 * which keeps mid-range Android phones smooth.
 */
export const QUALITY_PRESETS = {
  low: {
    pixelRatio: 1.0,
    antialias: false,
    starCount: 2500,
    dustCount: 1500,
  },
  medium: {
    pixelRatio: 1.5,
    antialias: true,
    starCount: 4500,
    dustCount: 2500,
  },
  high: {
    pixelRatio: 2.0,
    antialias: true,
    starCount: 7000,
    dustCount: 4000,
  },
};

/**
 * Chooses a quality level. An explicit ?quality=low|medium|high in the URL
 * wins; otherwise phones default to medium and desktops to high.
 */
export function detectQuality() {
  const requested = new URLSearchParams(window.location.search).get('quality');
  if (requested && QUALITY_PRESETS[requested]) return requested;

  const isMobile = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent);
  return isMobile ? 'medium' : 'high';
}

export class Engine {
  constructor(container, quality = detectQuality()) {
    this.container = container;
    this.quality = QUALITY_PRESETS[quality] ? quality : 'medium';
    this.preset = QUALITY_PRESETS[this.quality];

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.preset.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x05060f, 1);

    const pixelRatio = Math.min(window.devicePixelRatio || 1, this.preset.pixelRatio);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      70,
      window.innerWidth / window.innerHeight,
      0.1,
      6000
    );

    this.clock = new THREE.Clock();
    this.updaters = new Set();
    this.resizeHandlers = new Set();

    this.running = false;
    this.rafId = 0;
    this.fps = 0;
    this._frames = 0;
    this._fpsTimer = 0;

    this._handleResize = this._handleResize.bind(this);
    this._tick = this._tick.bind(this);

    window.addEventListener('resize', this._handleResize);
    window.addEventListener('orientationchange', this._handleResize);

    this.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.stop();
      console.warn('WebGL context lost. Reload the page to continue.');
    });
  }

  /** Registers a function called once per frame as fn(deltaSeconds, elapsedSeconds). */
  onUpdate(fn) {
    this.updaters.add(fn);
    return () => this.updaters.delete(fn);
  }

  /** Registers a function called when the viewport changes as fn(width, height). */
  onResize(fn) {
    this.resizeHandlers.add(fn);
    return () => this.resizeHandlers.delete(fn);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.rafId = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  _tick() {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this._tick);

    // Clamp the delta so a long pause (tab switch, phone lock) never causes a jump.
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const elapsed = this.clock.elapsedTime;

    for (const fn of this.updaters) fn(dt, elapsed);

    this.renderer.render(this.scene, this.camera);
    this._trackFps(dt);
  }

  _trackFps(dt) {
    this._frames += 1;
    this._fpsTimer += dt;
    if (this._fpsTimer >= 0.5) {
      this.fps = Math.round(this._frames / this._fpsTimer);
      this._frames = 0;
      this._fpsTimer = 0;
    }
  }

  _handleResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    for (const fn of this.resizeHandlers) fn(width, height);
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this._handleResize);
    window.removeEventListener('orientationchange', this._handleResize);
    this.updaters.clear();
    this.resizeHandlers.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
