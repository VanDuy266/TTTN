const motion = matchMedia("(prefers-reduced-motion: reduce)");
const TAU = 2 * Math.PI;
const colors = ["#50eaff", "#b277ff", "#ffbe5e"];
const visible = new Set();
let animation = 0;

function tick(now) {
  animation = 0;
  for (const effect of visible) effect.paint(now / 1000);
  if (visible.size && !motion.matches) animation = requestAnimationFrame(tick);
}

const viewport = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) visible.add(entry.target);
    else visible.delete(entry.target);
  }
  if (visible.size && !animation) animation = requestAnimationFrame(tick);
});

motion.addEventListener("change", () => {
  if (visible.size && !animation) animation = requestAnimationFrame(tick);
});

function pointOnRibbon(x, phase, center, swing) {
  return center + Math.sin(x * TAU * 1.15 - phase) * swing
    + Math.sin(x * TAU * 2.3 - phase * 0.83) * swing * 0.26;
}

function ribbon(ctx, width, height, time) {
  const center = height * .48;
  const phase = time * 1.13;
  const swing = height * .25;
  const head = .67 + .24 * ((Math.sin(time * .67) + 1) / 2);
  const start = Math.max(.025, head - .77);
  const beam = ctx.createLinearGradient(start * width, 0, head * width, 0);
  beam.addColorStop(0, "#644eff00");
  beam.addColorStop(.20, "#9253ff70");
  beam.addColorStop(.46, "#cb51ffd5");
  beam.addColorStop(.70, "#695dffed");
  beam.addColorStop(.88, "#32dcffff");
  beam.addColorStop(1, "#fffef3");

  for (let lane = -4; lane <= 4; lane++) {
    ctx.beginPath();
    for (let step = 0; step <= 54; step++) {
      const progress = step / 54;
      const x = start + progress * (head - start);
      const envelope = Math.sin(progress * Math.PI);
      const spread = lane * height * .045 * envelope;
      const wave = pointOnRibbon(x, phase, center, swing);
      const y = wave + spread * Math.cos(x * 18 - phase + lane * .22);
      if (step === 0) ctx.moveTo(x * width, y);
      else ctx.lineTo(x * width, y);
    }
    ctx.strokeStyle = beam;
    ctx.shadowColor = lane < 0 ? "#cf54ff" : "#43dfff";
    if (lane === 0) {
      ctx.globalAlpha = .34;
      ctx.lineWidth = 12;
      ctx.shadowBlur = 23;
      ctx.stroke();
    }
    ctx.globalAlpha = lane === 0 ? 1 : .48 + .13 * (4 - Math.abs(lane));
    ctx.lineWidth = lane === 0 ? 3.5 : 1.25;
    ctx.shadowBlur = lane === 0 ? 18 : 8;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const x = head * width;
  const y = pointOnRibbon(head, phase, center, swing);
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 23);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(.17, "#e2ffffec");
  glow.addColorStop(.38, "#5beaffad");
  glow.addColorStop(.67, "#536bff42");
  glow.addColorStop(1, "#50eaff00");
  ctx.shadowBlur = 0;
  ctx.fillStyle = glow;
  ctx.fillRect(x - 23, y - 23, 46, 46);
  for (let i = 0; i < 10; i++) {
    const progress = (i / 10 + time * .22) % 1;
    const sparkX = head - .055 - progress * .53;
    const dotY = pointOnRibbon(sparkX, phase, center, swing) + Math.cos(i * 5) * (6 + progress * 17);
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = (1 - progress) * .85;
    ctx.beginPath();
    ctx.arc(sparkX * width, dotY, .85 + (1 - progress) * 1.9, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function orbit(ctx, width, height, time) {
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(cx, cy) - 8.5;
  if (radius <= 0) return;
  const head = time * 1.34;
  for (let i = 0; i < 18; i++) {
    const along = i / 18;
    const angle = head - i * .101;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, angle - .114, angle);
    ctx.strokeStyle = colors[Math.min(2, Math.floor(along * 3))];
    ctx.lineWidth = 2.5 - along * 1.55;
    ctx.globalAlpha = 1 - along * .93;
    ctx.shadowBlur = 9;
    ctx.shadowColor = ctx.strokeStyle;
    ctx.stroke();
  }
  const x = cx + Math.cos(head) * radius;
  const y = cy + Math.sin(head) * radius;
  ctx.beginPath();
  ctx.arc(x, y, 2.4, 0, TAU);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#f5ffff";
  ctx.shadowColor = colors[0];
  ctx.shadowBlur = 9;
  ctx.fill();
  ctx.shadowBlur = 0;
}

class DadEnergy extends HTMLElement {
  connectedCallback() {
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.append(this.canvas);
      this.ctx = this.canvas.getContext("2d");
    }
    if (!this.ctx) return;
    this.sizing = new ResizeObserver(() => {
      this.measure();
      this.paint();
    });
    this.sizing.observe(this);
    viewport.observe(this);
  }

  disconnectedCallback() {
    this.sizing?.disconnect();
    viewport.unobserve(this);
    visible.delete(this);
  }

  measure() {
    const scale = Math.min(devicePixelRatio || 1, 2);
    this.width = this.clientWidth;
    this.height = this.clientHeight;
    this.canvas.width = Math.round(this.width * scale);
    this.canvas.height = Math.round(this.height * scale);
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }

  paint(now = performance.now() / 1000) {
    const { ctx, width, height } = this;
    if (!ctx || !width || !height) return;
    ctx.clearRect(0, 0, width, height);
    const draw = this.getAttribute("variant") === "orbit" ? orbit : ribbon;
    draw(ctx, width, height, motion.matches ? 1.25 : now);
  }
}

customElements.define("dad-energy", DadEnergy);
for (const frame of document.querySelectorAll(".logo-led")) {
  const effect = document.createElement("dad-energy");
  effect.setAttribute("variant", "orbit");
  effect.setAttribute("aria-hidden", "true");
  frame.append(effect);
}

class ChristmasSnow {
  constructor(layer) {
    this.layer = layer;
    this.canvas = document.createElement("canvas");
    layer.append(this.canvas);
    this.ctx = this.canvas.getContext("2d");
    this.flakes = [];
    this.ledges = [];
    this.cover = new WeakMap();
    this.last = 0;
    this.lastLayout = 0;
    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(layer);
  }

  measure() {
    this.width = this.layer.clientWidth;
    this.height = this.layer.clientHeight;
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.round(this.width * scale);
    this.canvas.height = Math.round(this.height * scale);
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.flakes = [];
    this.lastLayout = 0;
  }

  readLedges() {
    const ledges = [];
    const surfaces = document.querySelectorAll(
      ".landing-hero, .intro, .result-evidence, .trained-evidence, .training-evidence",
    );
    for (const surface of surfaces) {
      const rect = surface.getBoundingClientRect();
      if (rect.width < 100 || rect.top < 65 || rect.top > this.height - 30) continue;
      if (!this.cover.has(surface)) this.cover.set(surface, [1, 1]);
      const cover = this.cover.get(surface);
      for (const [side, x] of [rect.left + 13, rect.right - 13].entries()) {
        ledges.push({ surface, side, x, y: rect.top + 1, cover });
      }
    }
    this.ledges = ledges;
  }

  flake() {
    const ledge = this.ledges.length ? this.ledges[Math.floor(Math.random() * this.ledges.length)] : null;
    const x = ledge?.x ?? (Math.random() < .5 ? 14 : this.width - 14);
    return {
      ledge, x, y: ledge ? ledge.y - 35 - Math.random() * 112 : Math.random() * this.height,
      size: 1.1 + Math.random() * 1.6, speed: 16 + Math.random() * 26, phase: Math.random() * TAU,
      crystal: Math.random() < .28,
    };
  }

  paint(time) {
    const { ctx, width, height } = this;
    if (!ctx || !width || !height || motion.matches) return;
    const step = Math.min(.05, Math.max(0, time - this.last));
    this.last = time;
    if (time - this.lastLayout > .36) {
      this.readLedges();
      this.lastLayout = time;
    }
    const limit = width <= 600 ? 8 : 16;
    while (this.flakes.length < limit) this.flakes.push(this.flake());
    ctx.clearRect(0, 0, width, height);
    ctx.shadowBlur = 3;
    ctx.shadowColor = "#7daaba";
    for (const ledge of this.ledges) {
      const amount = ledge.cover[ledge.side];
      ctx.fillStyle = "#edfaff";
      ctx.beginPath();
      ctx.ellipse(ledge.x, ledge.y, 4 + amount * 1.4, 1.1 + amount * .21, 0, 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < this.flakes.length; i++) {
      const flake = this.flakes[i];
      const ledge = flake.ledge && this.ledges.find(
        (edge) => edge.surface === flake.ledge.surface && edge.side === flake.ledge.side,
      );
      flake.y += flake.speed * step;
      if (ledge && flake.y >= ledge.y) {
        ledge.cover[ledge.side] = Math.min(4, ledge.cover[ledge.side] + 1);
        this.flakes[i] = this.flake();
        continue;
      }
      if (flake.y >= height + 5 || (flake.ledge && !ledge)) {
        this.flakes[i] = this.flake();
        continue;
      }
      const float = Math.sin(time * .85 + flake.phase) * 8;
      const x = (ledge?.x ?? flake.x) + float;
      ctx.beginPath();
      if (flake.crystal) {
        const size = flake.size * 1.5;
        const rotation = flake.phase + time * .28;
        for (let ray = 0; ray < 6; ray++) {
          const angle = ray * TAU / 6 + rotation;
          ctx.moveTo(x, flake.y);
          ctx.lineTo(x + Math.cos(angle) * size, flake.y + Math.sin(angle) * size);
        }
        ctx.strokeStyle = "#edfaffcc";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = "#f4fdffe0";
        ctx.arc(x, flake.y, flake.size, 0, TAU);
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
  }
}

const snowLayer = document.querySelector(".dad-snow");
if (snowLayer) {
  const snow = new ChristmasSnow(snowLayer);
  if (snow.ctx) {
    visible.add(snow);
    if (!animation) animation = requestAnimationFrame(tick);
  }
}
