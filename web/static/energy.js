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
  const phase = time * 1.1;
  const swing = height * .18;
  const head = .56 + .34 * ((Math.sin(time * .62) + 1) / 2);
  const start = Math.max(.035, head - .71);
  const beam = ctx.createLinearGradient(start * width, 0, head * width, 0);
  beam.addColorStop(0, "#5c77ff00");
  beam.addColorStop(.30, "#7661e831");
  beam.addColorStop(.55, "#a96cffbb");
  beam.addColorStop(.83, "#48d5ffdd");
  beam.addColorStop(1, "#f5fffc");

  for (let lane = -2; lane <= 2; lane++) {
    ctx.beginPath();
    for (let step = 0; step <= 38; step++) {
      const progress = step / 38;
      const x = start + progress * (head - start);
      const spacing = lane * height * .068 * Math.sin(progress * Math.PI);
      const y = pointOnRibbon(x, phase, center, swing) + spacing * Math.cos(x * 12 - phase);
      if (step === 0) ctx.moveTo(x * width, y);
      else ctx.lineTo(x * width, y);
    }
    ctx.strokeStyle = beam;
    ctx.lineWidth = lane === 0 ? 2.8 : 1.05;
    ctx.shadowBlur = lane === 0 ? 15 : 6;
    ctx.shadowColor = lane < 0 ? colors[1] : colors[0];
    ctx.stroke();
  }
  const y = pointOnRibbon(head, phase, center, swing);
  const glow = ctx.createRadialGradient(head * width, y, 0, head * width, y, 17);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(.18, "#e2ffffcd");
  glow.addColorStop(.48, "#50eaff65");
  glow.addColorStop(1, "#50eaff00");
  ctx.shadowBlur = 0;
  ctx.fillStyle = glow;
  ctx.fillRect(head * width - 17, y - 17, 34, 34);
  for (let i = 0; i < 5; i++) {
    const progress = (i / 5 + time * .24) % 1;
    const x = head - .07 - progress * .32;
    const dotY = pointOnRibbon(x, phase, center, swing) + Math.cos(i * 5) * (8 + progress * 14);
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = (1 - progress) * .72;
    ctx.beginPath();
    ctx.arc(x * width, dotY, 1.4 + (1 - progress), 0, TAU);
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
