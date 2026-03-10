/* ============================================
   CQB Criss-Cross Entry — Canvas Animation
   ============================================ */

(function () {
  'use strict';

  // ── Constants ───────────────────────────────────────────
  const TOTAL_DURATION = 15; // seconds
  const FPS = 60;

  // Room layout (normalised 0-1, will be mapped to canvas)
  const ROOM = {
    x: 0.15, y: 0.10,
    w: 0.70, h: 0.70,
    doorCenterX: 0.50,
    doorWidth: 0.10
  };

  // Colours
  const C = {
    wall: '#1e293b',
    wallStroke: '#334155',
    floor: '#0f172a',
    grid: 'rgba(59,130,246,0.04)',
    doorGlow: 'rgba(34,211,238,0.3)',
    op1: '#3b82f6',
    op2: '#22d3ee',
    enemy: '#ef4444',
    fov1: 'rgba(59,130,246,0.12)',
    fov2: 'rgba(34,211,238,0.12)',
    fovEnemy: 'rgba(239,68,68,0.10)',
    deadZone: 'rgba(239,68,68,0.06)',
    controlFill: 'rgba(16,185,129,0.06)',
    controlStroke: 'rgba(16,185,129,0.25)',
  };

  // ── Keyframe helpers ────────────────────────────────────
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }
  function clamp01(t) { return Math.max(0, Math.min(1, t)); }
  function lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    return a + diff * t;
  }

  // ── Keyframe-based state interpolation ──────────────────
  // Each keyframe: { t, x, y, angle }
  function interpKeyframes(kfs, time) {
    if (time <= kfs[0].t) return { ...kfs[0] };
    if (time >= kfs[kfs.length - 1].t) return { ...kfs[kfs.length - 1] };
    for (let i = 0; i < kfs.length - 1; i++) {
      if (time >= kfs[i].t && time <= kfs[i + 1].t) {
        const raw = (time - kfs[i].t) / (kfs[i + 1].t - kfs[i].t);
        const t = easeInOut(raw);
        return {
          t: time,
          x: lerp(kfs[i].x, kfs[i + 1].x, t),
          y: lerp(kfs[i].y, kfs[i + 1].y, t),
          angle: lerpAngle(kfs[i].angle, kfs[i + 1].angle, t),
        };
      }
    }
    return { ...kfs[kfs.length - 1] };
  }

  // ── Operator keyframes ──────────────────────────────────
  // Positions in room-relative coords (0-1 within room rect)
  // Angles in radians (0 = up, clockwise)

  // Door position (y = 1.0 = bottom wall)
  const doorY = ROOM.y + ROOM.h;
  const doorCX = ROOM.x + ROOM.w * 0.5;
  const doorHalf = ROOM.w * 0.05;

  // Operator 1: starts left of door, crosses to far-right
  const op1Keyframes = [
    { t: 0,  x: doorCX - doorHalf - 0.04, y: doorY + 0.06, angle: -Math.PI * 0.15 },
    { t: 3,  x: doorCX - doorHalf - 0.04, y: doorY + 0.06, angle: -Math.PI * 0.10 },
    { t: 3.8, x: doorCX + 0.02,           y: doorY - 0.06, angle: -Math.PI * 0.3 },
    { t: 5.5, x: ROOM.x + ROOM.w - 0.08, y: doorY - 0.22, angle: -Math.PI * 0.55 },
    { t: 8,  x: ROOM.x + ROOM.w - 0.07, y: ROOM.y + 0.09, angle: -Math.PI * 0.75 },
    { t: 12, x: ROOM.x + ROOM.w - 0.07, y: ROOM.y + 0.09, angle: -Math.PI * 0.75 },
    { t: 15, x: ROOM.x + ROOM.w - 0.07, y: ROOM.y + 0.09, angle: -Math.PI * 0.75 },
  ];

  // Operator 2: starts right of door, crosses to far-left
  const op2Keyframes = [
    { t: 0,  x: doorCX + doorHalf + 0.04, y: doorY + 0.06, angle: Math.PI * 0.15 },
    { t: 3,  x: doorCX + doorHalf + 0.04, y: doorY + 0.06, angle: Math.PI * 0.10 },
    { t: 3.8, x: doorCX - 0.02,           y: doorY - 0.06, angle: Math.PI * 0.3 },
    { t: 5.5, x: ROOM.x + 0.08,          y: doorY - 0.22, angle: Math.PI * 0.55 },
    { t: 8,  x: ROOM.x + 0.07,           y: ROOM.y + 0.09, angle: Math.PI * 0.75 },
    { t: 12, x: ROOM.x + 0.07,           y: ROOM.y + 0.09, angle: Math.PI * 0.75 },
    { t: 15, x: ROOM.x + 0.07,           y: ROOM.y + 0.09, angle: Math.PI * 0.75 },
  ];

  // Enemy: static in far-right corner
  const enemyPos = {
    x: ROOM.x + ROOM.w - 0.10,
    y: ROOM.y + 0.16,
    angle: Math.PI * 0.9, // facing towards door
  };

  // ── Captions ────────────────────────────────────────────
  const captions = [
    { start: 0, end: 3, text: 'Оперативники готовятся у двери. Задача — войти и контролировать углы.' },
    { start: 3, end: 8, text: 'Крест-накрест: каждый забирает дальний угол, перекрывая слепые зоны напарника.' },
    { start: 8, end: 12.5, text: 'Комната под контролем. 360° покрытие — ни одной мёртвой зоны.' },
  ];

  // ── State ───────────────────────────────────────────────
  let canvas, ctx;
  let W, H;
  let currentTime = 0;
  let playing = true;
  let showEnemyFov = false;
  let animFrameId = null;
  let lastFrameTs = null;
  let detected = false;

  // DOM refs
  let scrubberTrack, scrubberFill, scrubberThumb, scrubberTimeEl;
  let captionEl;
  let playBtn, restartBtn, fovBtn;

  // ── Initialisation ──────────────────────────────────────
  function init() {
    canvas = document.getElementById('cqb-canvas');
    ctx = canvas.getContext('2d');
    captionEl = document.getElementById('caption-text');
    scrubberTrack = document.getElementById('scrubber-track');
    scrubberFill = document.getElementById('scrubber-fill');
    scrubberThumb = document.getElementById('scrubber-thumb');
    scrubberTimeEl = document.getElementById('scrubber-time');
    playBtn = document.getElementById('btn-play');
    restartBtn = document.getElementById('btn-restart');
    fovBtn = document.getElementById('btn-fov');

    resize();
    window.addEventListener('resize', resize);

    // Controls
    playBtn.addEventListener('click', togglePlay);
    restartBtn.addEventListener('click', restart);
    fovBtn.addEventListener('click', toggleEnemyFov);

    // Scrubber interaction
    let dragging = false;
    const scrubFromEvent = (e) => {
      const rect = scrubberTrack.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const ratio = clamp01((clientX - rect.left) / rect.width);
      currentTime = ratio * TOTAL_DURATION;
      updateScrubberUI();
      renderFrame();
    };
    scrubberTrack.addEventListener('mousedown', (e) => { dragging = true; playing = false; updatePlayBtn(); scrubFromEvent(e); });
    window.addEventListener('mousemove', (e) => { if (dragging) scrubFromEvent(e); });
    window.addEventListener('mouseup', () => { dragging = false; });
    scrubberTrack.addEventListener('touchstart', (e) => { dragging = true; playing = false; updatePlayBtn(); scrubFromEvent(e); e.preventDefault(); }, { passive: false });
    window.addEventListener('touchmove', (e) => { if (dragging) scrubFromEvent(e); });
    window.addEventListener('touchend', () => { dragging = false; });

    // Start
    lastFrameTs = performance.now();
    tick(lastFrameTs);
  }

  function resize() {
    const container = canvas.parentElement;
    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    W = canvas.width;
    H = canvas.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    W = rect.width;
    H = rect.height;
    renderFrame();
  }

  // ── Game loop ───────────────────────────────────────────
  function tick(ts) {
    if (playing) {
      const dt = (ts - lastFrameTs) / 1000;
      currentTime = Math.min(currentTime + dt, TOTAL_DURATION);
      if (currentTime >= TOTAL_DURATION) {
        playing = false;
        updatePlayBtn();
      }
      updateScrubberUI();
      renderFrame();
    }
    lastFrameTs = ts;
    animFrameId = requestAnimationFrame(tick);
  }

  // ── Rendering ───────────────────────────────────────────
  function renderFrame() {
    ctx.clearRect(0, 0, W, H);
    drawFloor();
    drawRoom();
    drawDeadZones();

    const s1 = interpKeyframes(op1Keyframes, currentTime);
    const s2 = interpKeyframes(op2Keyframes, currentTime);

    // After t=8 — green coverage
    if (currentTime >= 8) {
      drawCoverage(s1, s2);
    }

    // FoV cones
    drawFov(s1.x, s1.y, s1.angle, 0.22, Math.PI * 0.45, C.fov1, C.op1);
    drawFov(s2.x, s2.y, s2.angle, 0.22, Math.PI * 0.45, C.fov2, C.op2);

    // Enemy FoV (toggle)
    if (showEnemyFov) {
      drawFov(enemyPos.x, enemyPos.y, enemyPos.angle, 0.18, Math.PI * 0.35, C.fovEnemy, C.enemy);
    }

    // Trajectory trails (during movement)
    if (currentTime > 3 && currentTime < 9) {
      drawTrail(op1Keyframes, currentTime, C.op1);
      drawTrail(op2Keyframes, currentTime, C.op2);
    }

    // Draw operators
    drawOperator(s1.x, s1.y, C.op1, '1');
    drawOperator(s2.x, s2.y, C.op2, '2');

    // Enemy
    detected = currentTime >= 5.5;
    drawEnemy(enemyPos.x, enemyPos.y, detected);

    // Update captions
    updateCaption();
  }

  function drawFloor() {
    // Grid
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 0.5;
    const step = W * 0.04;
    for (let x = 0; x < W; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  }

  function drawRoom() {
    const rx = ROOM.x * W, ry = ROOM.y * H;
    const rw = ROOM.w * W, rh = ROOM.h * H;

    // Floor fill
    ctx.fillStyle = '#0c1322';
    ctx.fillRect(rx, ry, rw, rh);

    // Walls
    ctx.strokeStyle = C.wallStroke;
    ctx.lineWidth = 3;
    ctx.setLineDash([]);

    // Top wall
    ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + rw, ry); ctx.stroke();
    // Left wall
    ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx, ry + rh); ctx.stroke();
    // Right wall
    ctx.beginPath(); ctx.moveTo(rx + rw, ry); ctx.lineTo(rx + rw, ry + rh); ctx.stroke();

    // Bottom wall with door gap
    const doorLeft = ROOM.doorCenterX * W - (ROOM.doorWidth * W) / 2;
    const doorRight = ROOM.doorCenterX * W + (ROOM.doorWidth * W) / 2;
    ctx.beginPath(); ctx.moveTo(rx, ry + rh); ctx.lineTo(doorLeft, ry + rh); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(doorRight, ry + rh); ctx.lineTo(rx + rw, ry + rh); ctx.stroke();

    // Door glow
    ctx.strokeStyle = C.doorGlow;
    ctx.lineWidth = 4;
    ctx.shadowColor = 'rgba(34,211,238,0.5)';
    ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.moveTo(doorLeft, ry + rh - 1); ctx.lineTo(doorRight, ry + rh - 1); ctx.stroke();
    ctx.shadowBlur = 0;

    // Wall fill (thickness)
    ctx.fillStyle = C.wall;
    const wallT = 4;
    ctx.fillRect(rx - wallT, ry - wallT, rw + wallT * 2, wallT); // top
    ctx.fillRect(rx - wallT, ry, wallT, rh);                       // left
    ctx.fillRect(rx + rw, ry, wallT, rh);                           // right
    ctx.fillRect(rx - wallT, ry + rh, doorLeft - rx + wallT, wallT); // bottom-left
    ctx.fillRect(doorRight, ry + rh, rx + rw - doorRight + wallT, wallT); // bottom-right
  }

  function drawDeadZones() {
    if (currentTime >= 8) return; // No dead zones after control
    const rx = ROOM.x * W, ry = ROOM.y * H;
    const rw = ROOM.w * W, rh = ROOM.h * H;

    ctx.fillStyle = C.deadZone;
    // Top-left corner
    ctx.fillRect(rx + 2, ry + 2, rw * 0.25, rh * 0.25);
    // Top-right corner
    ctx.fillRect(rx + rw - rw * 0.25 - 2, ry + 2, rw * 0.25, rh * 0.25);
  }

  function drawCoverage(s1, s2) {
    const rx = ROOM.x * W, ry = ROOM.y * H;
    const rw = ROOM.w * W, rh = ROOM.h * H;
    const alpha = clamp01((currentTime - 8) / 1.5) * 0.08;
    ctx.fillStyle = `rgba(16, 185, 129, ${alpha})`;
    ctx.fillRect(rx + 2, ry + 2, rw - 4, rh - 4);

    // Border glow
    ctx.strokeStyle = `rgba(16, 185, 129, ${alpha * 3})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(rx + 4, ry + 4, rw - 8, rh - 8);
    ctx.setLineDash([]);
  }

  function drawFov(nx, ny, angle, radius, spread, fillColor, strokeColor) {
    const cx = nx * W;
    const cy = ny * H;
    const r = radius * Math.max(W, H);
    const startAngle = angle - spread / 2 - Math.PI / 2;
    const endAngle = angle + spread / 2 - Math.PI / 2;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, startAngle, endAngle);
    ctx.closePath();

    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, fillColor.replace(/[\d.]+\)$/, '0.25)'));
    grad.addColorStop(1, fillColor.replace(/[\d.]+\)$/, '0.0)'));
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawTrail(kfs, time, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    let started = false;
    for (let t = 3; t <= time; t += 0.1) {
      const s = interpKeyframes(kfs, t);
      if (!started) { ctx.moveTo(s.x * W, s.y * H); started = true; }
      else ctx.lineTo(s.x * W, s.y * H);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  function drawOperator(nx, ny, color, label) {
    const cx = nx * W;
    const cy = ny * H;
    const r = Math.max(8, W * 0.014);

    // Glow
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Inner ring
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Label
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.max(9, r * 0.9)}px Rajdhani, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 0.5);
  }

  function drawEnemy(nx, ny, isDetected) {
    const cx = nx * W;
    const cy = ny * H;
    const r = Math.max(7, W * 0.012);

    // Pulse if detected
    if (isDetected) {
      const pulse = 1 + 0.3 * Math.sin(currentTime * 6);
      ctx.shadowColor = C.enemy;
      ctx.shadowBlur = 20 * pulse;
      ctx.beginPath();
      ctx.arc(cx, cy, r * pulse, 0, Math.PI * 2);
      ctx.fillStyle = C.enemy;
      ctx.fill();
      ctx.shadowBlur = 0;

      // Crosshair
      ctx.strokeStyle = 'rgba(239,68,68,0.5)';
      ctx.lineWidth = 1;
      const ch = r * 2.2;
      ctx.beginPath(); ctx.moveTo(cx - ch, cy); ctx.lineTo(cx + ch, cy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy - ch); ctx.lineTo(cx, cy + ch); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, ch * 0.8, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.shadowColor = C.enemy;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = C.enemy;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // Label
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.max(8, r * 0.8)}px Rajdhani, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✕', cx, cy + 0.5);
  }

  // ── Captions ────────────────────────────────────────────
  function updateCaption() {
    let activeCaption = null;
    for (const c of captions) {
      if (currentTime >= c.start && currentTime < c.end) {
        activeCaption = c;
        break;
      }
    }
    if (activeCaption) {
      captionEl.textContent = activeCaption.text;
      captionEl.classList.add('visible');
    } else {
      captionEl.classList.remove('visible');
    }
  }

  // ── Scrubber UI ─────────────────────────────────────────
  function updateScrubberUI() {
    const pct = (currentTime / TOTAL_DURATION) * 100;
    scrubberFill.style.width = pct + '%';
    scrubberThumb.style.left = pct + '%';
    scrubberTimeEl.textContent = currentTime.toFixed(1) + 'с';
  }

  // ── Play/Pause ──────────────────────────────────────────
  function togglePlay() {
    if (currentTime >= TOTAL_DURATION) {
      currentTime = 0;
    }
    playing = !playing;
    if (playing) lastFrameTs = performance.now();
    updatePlayBtn();
  }

  function updatePlayBtn() {
    playBtn.innerHTML = playing
      ? '<span>⏸</span> Пауза'
      : '<span>▶</span> Старт';
  }

  function restart() {
    currentTime = 0;
    playing = true;
    lastFrameTs = performance.now();
    updatePlayBtn();
    updateScrubberUI();
    renderFrame();
  }

  function toggleEnemyFov() {
    showEnemyFov = !showEnemyFov;
    fovBtn.classList.toggle('active', showEnemyFov);
    renderFrame();
  }

  // ── Boot ────────────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
