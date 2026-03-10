/* ============================================
   CQB «Нарезка пирога» — Pie Slicing Animation
   ============================================ */

(function () {
    'use strict';

    // ── Constants ───────────────────────────────────────────
    const TOTAL_DURATION = 15;
    const FPS = 60;

    // Room & corridor layout (normalised 0-1)
    const ROOM = {
        x: 0.30, y: 0.08,
        w: 0.58, h: 0.70,
    };
    // Corridor (left side approach)
    const CORRIDOR = {
        x: 0.05, y: 0.45,
        w: 0.25, h: 0.20,
    };
    // Door — on the left wall of the room, connecting to corridor
    const DOOR = {
        x: ROOM.x,
        yCenter: 0.55,
        height: 0.10,
    };

    // Colours
    const C = {
        wall: '#1e293b',
        wallStroke: '#334155',
        floor: '#0c1322',
        corridorFloor: '#0e1525',
        grid: 'rgba(59,130,246,0.04)',
        doorGlow: 'rgba(34,211,238,0.3)',
        op: '#3b82f6',
        fovOp: 'rgba(59,130,246,0.13)',
        enemy: '#ef4444',
        fovEnemy: 'rgba(239,68,68,0.10)',
        sliceArc: 'rgba(245,158,11,0.12)',
        sliceStroke: 'rgba(245,158,11,0.35)',
        clearedArc: 'rgba(16,185,129,0.08)',
        clearedStroke: 'rgba(16,185,129,0.25)',
        dangerArc: 'rgba(239,68,68,0.06)',
    };

    // ── Math helpers ────────────────────────────────────────
    function lerp(a, b, t) { return a + (b - a) * t; }
    function easeInOut(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }
    function clamp01(t) { return Math.max(0, Math.min(1, t)); }
    function lerpAngle(a, b, t) {
        let diff = b - a;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        return a + diff * t;
    }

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

    // ── Keyframes ───────────────────────────────────────────
    // Operator approaches from corridor, positions beside door frame,
    // then "slices" around the doorframe corner, sweeping the room in angular increments.

    const doorEdgeX = DOOR.x;
    const doorTopY = DOOR.yCenter - DOOR.height / 2;

    // Operator: starts in corridor → moves to door frame → pivots around corner
    const opKeyframes = [
        // In corridor, approaching
        { t: 0, x: 0.14, y: 0.55, angle: 0 },             // in corridor
        { t: 2.5, x: 0.24, y: 0.52, angle: -0.15 },         // near door
        { t: 3.5, x: 0.28, y: 0.49, angle: -0.3 },          // stacked on wall
        // Begin pie slice — small angular steps around door frame corner
        { t: 5, x: 0.285, y: 0.485, angle: -0.6 },        // first slice
        { t: 6.5, x: 0.29, y: 0.48, angle: -0.9 },         // deeper angle
        { t: 8, x: 0.295, y: 0.475, angle: -1.2 },        // mid-slice
        { t: 9.5, x: 0.30, y: 0.47, angle: -1.5 },         // almost full
        { t: 11, x: 0.305, y: 0.465, angle: -1.75 },       // full coverage
        // Final: step through door
        { t: 12.5, x: 0.38, y: 0.46, angle: -1.5 },         // inside room
        { t: 15, x: 0.38, y: 0.46, angle: -1.5 },
    ];

    // Enemies: two in the room at different angles
    const enemies = [
        { x: 0.70, y: 0.18, angle: Math.PI * 0.85, detectedAt: 8.0 },   // far-right corner
        { x: 0.55, y: 0.65, angle: Math.PI * 0.4, detectedAt: 10.5 },    // near-right
    ];

    // Captions
    const captions = [
        { start: 0, end: 2.5, text: 'Оперативник подходит к дверному проёму из коридора.' },
        { start: 2.5, end: 3.5, text: 'Прижимается к стене рядом с косяком — готовится «нарезать».' },
        { start: 3.5, end: 5, text: '«Нарезка пирога»: медленно наклоняется, открывая по «кусочку» комнаты.' },
        { start: 5, end: 8, text: 'Каждый шаг — новый угол обзора. Проверяем сектор за сектором.' },
        { start: 8, end: 11, text: 'Обнаружен противник! Оперативник фиксирует угрозу, продолжая нарезку.' },
        { start: 11, end: 13, text: 'Комната просканирована. Вход выполнен с минимальным риском.' },
    ];

    // ── Pie-slice visualization ─────────────────────────────
    // The "sliced" arcs represent the angular range already cleared
    function getSliceProgress(time) {
        // Returns 0-1 representing how much of the room has been "sliced"
        if (time < 3.5) return 0;
        if (time > 11) return 1;
        return clamp01((time - 3.5) / (11 - 3.5));
    }

    // ── State ───────────────────────────────────────────────
    let canvas, ctx, W, H;
    let currentTime = 0;
    let playing = true;
    let showEnemyFov = false;
    let showSliceGuide = true;
    let animFrameId = null;
    let lastFrameTs = null;

    let scrubberTrack, scrubberFill, scrubberThumb, scrubberTimeEl;
    let captionEl, playBtn, restartBtn, fovBtn, sliceBtn;

    // ── Init ────────────────────────────────────────────────
    function init() {
        canvas = document.getElementById('pie-canvas');
        ctx = canvas.getContext('2d');
        captionEl = document.getElementById('pie-caption-text');
        scrubberTrack = document.getElementById('pie-scrubber-track');
        scrubberFill = document.getElementById('pie-scrubber-fill');
        scrubberThumb = document.getElementById('pie-scrubber-thumb');
        scrubberTimeEl = document.getElementById('pie-scrubber-time');
        playBtn = document.getElementById('pie-btn-play');
        restartBtn = document.getElementById('pie-btn-restart');
        fovBtn = document.getElementById('pie-btn-fov');
        sliceBtn = document.getElementById('pie-btn-slice');

        resize();
        window.addEventListener('resize', resize);

        playBtn.addEventListener('click', togglePlay);
        restartBtn.addEventListener('click', restart);
        fovBtn.addEventListener('click', () => {
            showEnemyFov = !showEnemyFov;
            fovBtn.classList.toggle('active', showEnemyFov);
            renderFrame();
        });
        sliceBtn.addEventListener('click', () => {
            showSliceGuide = !showSliceGuide;
            sliceBtn.classList.toggle('active', showSliceGuide);
            renderFrame();
        });

        // Scrubber
        let dragging = false;
        const scrubFromEvent = (e) => {
            const rect = scrubberTrack.getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            currentTime = clamp01((clientX - rect.left) / rect.width) * TOTAL_DURATION;
            updateScrubberUI();
            renderFrame();
        };
        scrubberTrack.addEventListener('mousedown', (e) => { dragging = true; playing = false; updatePlayBtn(); scrubFromEvent(e); });
        window.addEventListener('mousemove', (e) => { if (dragging) scrubFromEvent(e); });
        window.addEventListener('mouseup', () => { dragging = false; });
        scrubberTrack.addEventListener('touchstart', (e) => { dragging = true; playing = false; updatePlayBtn(); scrubFromEvent(e); e.preventDefault(); }, { passive: false });
        window.addEventListener('touchmove', (e) => { if (dragging) scrubFromEvent(e); });
        window.addEventListener('touchend', () => { dragging = false; });

        lastFrameTs = performance.now();
        tick(lastFrameTs);
    }

    function resize() {
        const container = canvas.parentElement;
        const rect = container.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        W = rect.width;
        H = rect.height;
        renderFrame();
    }

    function tick(ts) {
        if (playing) {
            const dt = (ts - lastFrameTs) / 1000;
            currentTime = Math.min(currentTime + dt, TOTAL_DURATION);
            if (currentTime >= TOTAL_DURATION) { playing = false; updatePlayBtn(); }
            updateScrubberUI();
            renderFrame();
        }
        lastFrameTs = ts;
        animFrameId = requestAnimationFrame(tick);
    }

    // ── Rendering ───────────────────────────────────────────
    function renderFrame() {
        ctx.clearRect(0, 0, W, H);
        drawGrid();
        drawLayout();

        const op = interpKeyframes(opKeyframes, currentTime);
        const progress = getSliceProgress(currentTime);

        // Slice visualization
        if (showSliceGuide && progress > 0) {
            drawPieSlices(op, progress);
        }

        // Operator FoV
        drawFov(op.x, op.y, op.angle, 0.25, Math.PI * 0.38, C.fovOp, C.op);

        // Enemy FoV
        if (showEnemyFov) {
            enemies.forEach(en => {
                drawFov(en.x, en.y, en.angle, 0.16, Math.PI * 0.32, C.fovEnemy, C.enemy);
            });
        }

        // Trail
        if (currentTime > 0.5) drawTrail(opKeyframes, currentTime, C.op);

        // Operator
        drawOperator(op.x, op.y, C.op);

        // Enemies
        enemies.forEach(en => {
            drawEnemy(en.x, en.y, currentTime >= en.detectedAt);
        });

        // Pivot point indicator
        if (currentTime >= 3.5 && currentTime <= 12) {
            drawPivotPoint();
        }

        updateCaption();
    }

    function drawGrid() {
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

    function drawLayout() {
        // Room floor
        ctx.fillStyle = C.floor;
        ctx.fillRect(ROOM.x * W, ROOM.y * H, ROOM.w * W, ROOM.h * H);

        // Corridor floor
        ctx.fillStyle = C.corridorFloor;
        ctx.fillRect(CORRIDOR.x * W, CORRIDOR.y * H, CORRIDOR.w * W, CORRIDOR.h * H);

        const rx = ROOM.x * W, ry = ROOM.y * H;
        const rw = ROOM.w * W, rh = ROOM.h * H;
        const cx = CORRIDOR.x * W, cy = CORRIDOR.y * H;
        const cw = CORRIDOR.w * W, ch = CORRIDOR.h * H;

        ctx.strokeStyle = C.wallStroke;
        ctx.lineWidth = 3;

        // Room walls
        // Top
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + rw, ry); ctx.stroke();
        // Right
        ctx.beginPath(); ctx.moveTo(rx + rw, ry); ctx.lineTo(rx + rw, ry + rh); ctx.stroke();
        // Bottom
        ctx.beginPath(); ctx.moveTo(rx, ry + rh); ctx.lineTo(rx + rw, ry + rh); ctx.stroke();

        // Left wall — with door gap
        const doorTopPx = (DOOR.yCenter - DOOR.height / 2) * H;
        const doorBotPx = (DOOR.yCenter + DOOR.height / 2) * H;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx, doorTopPx); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(rx, doorBotPx); ctx.lineTo(rx, ry + rh); ctx.stroke();

        // Corridor walls
        // Top
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(rx, cy); ctx.stroke();
        // Bottom
        ctx.beginPath(); ctx.moveTo(cx, cy + ch); ctx.lineTo(rx, cy + ch); ctx.stroke();
        // Left
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + ch); ctx.stroke();

        // Door glow
        ctx.strokeStyle = C.doorGlow;
        ctx.lineWidth = 4;
        ctx.shadowColor = 'rgba(34,211,238,0.5)';
        ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.moveTo(rx + 1, doorTopPx); ctx.lineTo(rx + 1, doorBotPx); ctx.stroke();
        ctx.shadowBlur = 0;

        // Wall fills
        ctx.fillStyle = C.wall;
        const wt = 4;
        ctx.fillRect(rx - wt, ry - wt, rw + wt * 2, wt);        // top
        ctx.fillRect(rx + rw, ry, wt, rh);                         // right
        ctx.fillRect(rx - wt, ry + rh, rw + wt * 2, wt);          // bottom
        ctx.fillRect(rx - wt, ry, wt, doorTopPx - ry);             // left-top
        ctx.fillRect(rx - wt, doorBotPx, wt, ry + rh - doorBotPx); // left-bottom

        // Corridor wall fills
        ctx.fillRect(cx - wt, cy - wt, rx - cx + wt, wt);
        ctx.fillRect(cx - wt, cy + ch, rx - cx + wt, wt);
        ctx.fillRect(cx - wt, cy, wt, ch);

        // Room label
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.font = `bold ${W * 0.025}px Rajdhani, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('КОМНАТА', rx + rw / 2, ry + rh / 2);

        ctx.font = `bold ${W * 0.016}px Rajdhani, sans-serif`;
        ctx.fillText('КОРИДОР', cx + cw / 2, cy + ch / 2);
    }

    function drawPieSlices(op, progress) {
        // Draw the "pie" — the angular range being cleared from the pivot point
        const pivotX = DOOR.x * W;
        const pivotY = (DOOR.yCenter - DOOR.height / 2) * H;
        const radius = Math.max(W, H) * 0.45;

        // Full unchecked arc (danger)
        const startAngle = -Math.PI;       // into room, upward
        const endAngle = -Math.PI * 0.05;  // across room, downward

        // Cleared portion
        const clearedEnd = lerp(startAngle, endAngle, progress);

        // Draw danger (unchecked) arc
        if (progress < 1) {
            ctx.beginPath();
            ctx.moveTo(pivotX, pivotY);
            ctx.arc(pivotX, pivotY, radius, clearedEnd, endAngle);
            ctx.closePath();
            ctx.fillStyle = C.dangerArc;
            ctx.fill();
        }

        // Draw cleared arc
        ctx.beginPath();
        ctx.moveTo(pivotX, pivotY);
        ctx.arc(pivotX, pivotY, radius, startAngle, clearedEnd);
        ctx.closePath();
        ctx.fillStyle = C.clearedArc;
        ctx.fill();
        ctx.strokeStyle = C.clearedStroke;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Current slice line (the "cutting edge")
        if (progress > 0 && progress < 1) {
            ctx.beginPath();
            ctx.moveTo(pivotX, pivotY);
            const tipX = pivotX + Math.cos(clearedEnd) * radius * 0.6;
            const tipY = pivotY + Math.sin(clearedEnd) * radius * 0.6;
            ctx.lineTo(tipX, tipY);
            ctx.strokeStyle = C.sliceStroke;
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 4]);
            ctx.stroke();
            ctx.setLineDash([]);

            // "Slice" label
            ctx.fillStyle = 'rgba(245,158,11,0.7)';
            ctx.font = `bold ${Math.max(10, W * 0.013)}px Rajdhani, sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const labelX = pivotX + Math.cos(clearedEnd) * radius * 0.32;
            const labelY = pivotY + Math.sin(clearedEnd) * radius * 0.32;
            ctx.fillText(`${Math.round(progress * 100)}%`, labelX + 8, labelY);
        }
    }

    function drawPivotPoint() {
        const px = DOOR.x * W;
        const py = (DOOR.yCenter - DOOR.height / 2) * H;
        const r = Math.max(4, W * 0.007);

        // Pulse
        const pulse = 1 + 0.2 * Math.sin(currentTime * 4);
        ctx.beginPath();
        ctx.arc(px, py, r * pulse * 1.8, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(245,158,11,0.3)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 10;
        ctx.fill();
        ctx.shadowBlur = 0;

        // Label
        ctx.fillStyle = 'rgba(245,158,11,0.6)';
        ctx.font = `${Math.max(9, W * 0.011)}px Inter, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('Точка опоры', px + r * 2, py - r);
    }

    function drawFov(nx, ny, angle, radius, spread, fillColor, strokeColor) {
        const cx = nx * W, cy = ny * H;
        const r = radius * Math.max(W, H);
        const sa = angle - spread / 2 - Math.PI / 2;
        const ea = angle + spread / 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, sa, ea);
        ctx.closePath();
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, fillColor.replace(/[\d.]+\)$/, '0.28)'));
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
        for (let t = 0; t <= time; t += 0.15) {
            const s = interpKeyframes(kfs, t);
            if (!started) { ctx.moveTo(s.x * W, s.y * H); started = true; }
            else ctx.lineTo(s.x * W, s.y * H);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
    }

    function drawOperator(nx, ny, color) {
        const cx = nx * W, cy = ny * H;
        const r = Math.max(8, W * 0.014);
        ctx.shadowColor = color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.max(9, r * 0.9)}px Rajdhani, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('OP', cx, cy + 0.5);
    }

    function drawEnemy(nx, ny, isDetected) {
        const cx = nx * W, cy = ny * H;
        const r = Math.max(7, W * 0.012);
        if (isDetected) {
            const pulse = 1 + 0.3 * Math.sin(currentTime * 6);
            ctx.shadowColor = C.enemy;
            ctx.shadowBlur = 20 * pulse;
            ctx.beginPath();
            ctx.arc(cx, cy, r * pulse, 0, Math.PI * 2);
            ctx.fillStyle = C.enemy;
            ctx.fill();
            ctx.shadowBlur = 0;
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
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.max(8, r * 0.8)}px Rajdhani, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✕', cx, cy + 0.5);
    }

    // ── UI ──────────────────────────────────────────────────
    function updateCaption() {
        let active = null;
        for (const c of captions) {
            if (currentTime >= c.start && currentTime < c.end) { active = c; break; }
        }
        if (active) {
            captionEl.textContent = active.text;
            captionEl.classList.add('visible');
        } else {
            captionEl.classList.remove('visible');
        }
    }

    function updateScrubberUI() {
        const pct = (currentTime / TOTAL_DURATION) * 100;
        scrubberFill.style.width = pct + '%';
        scrubberThumb.style.left = pct + '%';
        scrubberTimeEl.textContent = currentTime.toFixed(1) + 'с';
    }

    function togglePlay() {
        if (currentTime >= TOTAL_DURATION) currentTime = 0;
        playing = !playing;
        if (playing) lastFrameTs = performance.now();
        updatePlayBtn();
    }

    function updatePlayBtn() {
        playBtn.innerHTML = playing ? '<span>⏸</span> Пауза' : '<span>▶</span> Старт';
    }

    function restart() {
        currentTime = 0;
        playing = true;
        lastFrameTs = performance.now();
        updatePlayBtn();
        updateScrubberUI();
        renderFrame();
    }

    // Boot
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
