// Keyboard and mouse, desktop-first. Arrows / WASD fly, W/S work the
// throttle, the mouse can be the stick (hold and move, or toggle with
// the wheel for throttle). One-shot actions queue up for the game loop.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.actions = [];
    this.mouse = { x: 0, y: 0, down: false, clicked: null, wheel: 0 };
    this.stickFromMouse = false;
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.actions.push(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * canvas.width;
      this.mouse.y = ((e.clientY - r.top) / r.height) * canvas.height;
    });
    canvas.addEventListener('mousedown', (e) => {
      this.mouse.down = true;
      const r = canvas.getBoundingClientRect();
      this.mouse.clicked = {
        x: ((e.clientX - r.left) / r.width) * canvas.width,
        y: ((e.clientY - r.top) / r.height) * canvas.height,
        button: e.button,
      };
    });
    window.addEventListener('mouseup', () => { this.mouse.down = false; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.mouse.wheel += Math.sign(e.deltaY);
    }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  // Drain one-shot key presses since last frame.
  takeActions() {
    const a = this.actions;
    this.actions = [];
    return a;
  }

  takeClick() {
    const c = this.mouse.clicked;
    this.mouse.clicked = null;
    return c;
  }

  // Continuous flight controls for this frame.
  flightControls(canvasW, canvasH) {
    let pitch = 0, roll = 0;
    if (this.down('ArrowUp')) pitch -= 1;    // push: nose down (stick convention)
    if (this.down('ArrowDown')) pitch += 1;  // pull: nose up
    if (this.down('ArrowLeft', 'KeyA')) roll -= 1;
    if (this.down('ArrowRight', 'KeyD')) roll += 1;

    // Mouse stick: hold the button and offset from centre, or press M to
    // latch it. The further from centre, the harder the deflection.
    if (this.mouse.down || this.stickFromMouse) {
      const dx = (this.mouse.x - canvasW / 2) / (canvasW * 0.32);
      const dy = (this.mouse.y - canvasH / 2) / (canvasH * 0.32);
      if (Math.abs(dx) > 0.06) roll = Math.max(-1, Math.min(1, dx));
      if (Math.abs(dy) > 0.06) pitch = Math.max(-1, Math.min(1, dy));
    }

    let throttleDelta = 0;
    if (this.down('KeyW', 'ShiftLeft', 'ShiftRight')) throttleDelta += 0.55;
    if (this.down('KeyS', 'ControlLeft', 'ControlRight')) throttleDelta -= 0.55;
    if (this.mouse.wheel !== 0) {
      throttleDelta += -this.mouse.wheel * 1.4;
      this.mouse.wheel = 0;
    }
    return {
      pitchInput: pitch,
      rollInput: roll,
      throttleRate: throttleDelta, // per second; loop scales by dt
      brake: this.down('Space', 'KeyB'),
    };
  }
}
