/** Cenas originais: scanner, estágios de pipeline, pods hexagonais, camadas e rede. */
import {
    CoverData, Palette, Scene, clamp, lerp, ease, alpha, truncate, MONO, SANS,
    drawCodeLine, materialLines, backdrop, RISKS, DOCKER_INSTR, pipelineStages,
} from "./core";

// Segurança: o código do post com um scanner; linhas de risco reais são sinalizadas.
export function securityScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const lines = materialLines(d);
    const risk = lines.map((l) => RISKS.find(([re]) => re.test(l.t))?.[1] ?? null);
    if (!risk.some(Boolean) && lines.length) {
        for (let k = 0; k < 2; k++) risk[Math.floor(rng() * lines.length)] = 'review';
    }
    const detected = new Map<number, number>();

    return (f) => {
        const { ctx, w, h, t, p } = f;
        const lh = clamp(h / 10, 14, 24);
        const fs = Math.round(lh * 0.62);
        ctx.font = `${fs}px ${MONO}`;
        ctx.textBaseline = 'middle';
        const gutter = fs * 3.2;
        const speed = lh * 0.55;
        const total = lines.length * lh;
        const off = (t * speed) % total;
        const n = Math.ceil(h / lh) + 2;
        const first = Math.floor(off / lh);

        const scanY = p.inside && f.live ? p.y * h : (Math.sin(t * 0.7) * 0.42 + 0.5) * h;
        const band = ctx.createLinearGradient(0, scanY - lh * 3, 0, scanY + lh * 3);
        band.addColorStop(0, alpha(pal.hi, 0));
        band.addColorStop(0.5, alpha(pal.hi, 0.13));
        band.addColorStop(1, alpha(pal.hi, 0));
        // o scanner fica por baixo do código, para a linha não parecer texto riscado
        ctx.fillStyle = band;
        ctx.fillRect(0, scanY - lh * 3, w, lh * 6);
        ctx.fillStyle = alpha(pal.hi, 0.55);
        ctx.fillRect(0, scanY + lh * 0.5 - 0.5, w, 1);

        for (let i = 0; i < n; i++) {
            const abs = first + i;
            const idx = abs % lines.length;
            const y = i * lh - (off % lh) + lh / 2;
            const near = 1 - clamp(Math.abs(y - scanY) / (h * 0.45), 0, 1);
            if (risk[idx] && Math.abs(y - scanY) < lh * 0.6 && !detected.has(abs)) detected.set(abs, t);
            const since = detected.has(abs) ? t - (detected.get(abs) as number) : -1;
            const flagged = since >= 0 && since < 6;

            if (flagged) {
                const pulse = 0.18 + 0.1 * Math.sin(since * 6) * Math.exp(-since);
                ctx.fillStyle = alpha(pal.bad, pulse * (1 - since / 6));
                ctx.fillRect(0, y - lh / 2, w, lh);
                ctx.fillStyle = pal.bad;
                ctx.fillRect(0, y - lh / 2, 3, lh);
            }
            ctx.fillStyle = alpha(pal.dim, 0.9);
            ctx.textAlign = 'right';
            ctx.fillText(String(idx + 1), gutter - fs * 0.8, y);
            ctx.textAlign = 'left';
            drawCodeLine(ctx, lines[idx].t, gutter, y, pal, flagged ? 1 : 0.35 + near * 0.5, w - gutter - (flagged ? fs * 9 : fs));

            if (flagged) {
                const label = `⚠ ${risk[idx]}`;
                ctx.font = `600 ${fs}px ${MONO}`;
                const tw = ctx.measureText(label).width + fs;
                const a = clamp(since * 4, 0, 1) * (1 - clamp((since - 5) / 1, 0, 1));
                ctx.fillStyle = alpha(pal.bad, 0.9 * a);
                ctx.beginPath();
                ctx.roundRect(w - tw - fs, y - lh * 0.38, tw, lh * 0.76, lh * 0.38);
                ctx.fill();
                ctx.fillStyle = alpha('#ffffff', a);
                ctx.fillText(label, w - tw - fs * 0.5, y);
                ctx.font = `${fs}px ${MONO}`;
            }
        }
        for (const [abs, at] of detected) if (t - at > 8 || abs < first - 2) detected.delete(abs);
    };
}

export function pipelineScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const stages = pipelineStages(d);
    const lines = materialLines(d);
    const wave = stages.map(() => rng() * 2 - 1);
    type Commit = { born: number; failAt: number; hash: string; speed: number; lane: number };
    const commits: Commit[] = [];
    const pulses = stages.map(() => -10);
    let nextSpawn = 0;
    const hex = () => Math.floor(rng() * 0xfffffff).toString(16).padStart(7, '0');

    // pré-popula para o quadro parado já ter commits no meio do caminho
    for (let k = 0; k < 5; k++) commits.push({ born: -k * 1.3, failAt: rng() < 0.2 ? 1 + Math.floor(rng() * (stages.length - 1)) : -1, hash: hex(), speed: 0.16 + rng() * 0.06, lane: rng() * 2 - 1 });

    return (f) => {
        const { ctx, w, h, t, p, live } = f;
        backdrop(f, lines, pal, 0.06);
        const pad = w * 0.08;
        const node = (i: number) => ({ x: pad + ((w - pad * 2) * i) / (stages.length - 1), y: h * 0.48 + wave[i] * h * 0.12 });
        const r = clamp(h / 18, 6, 12);

        // trilhos
        for (let lane = -1; lane <= 1; lane++) {
            ctx.beginPath();
            for (let i = 0; i < stages.length - 1; i++) {
                const a = node(i), b = node(i + 1);
                const dx = (b.x - a.x) / 2;
                if (i === 0) ctx.moveTo(a.x, a.y + lane * r * 0.9);
                ctx.bezierCurveTo(a.x + dx, a.y + lane * r * 0.9, b.x - dx, b.y + lane * r * 0.9, b.x, b.y + lane * r * 0.9);
            }
            ctx.strokeStyle = alpha(pal.c[lane === 0 ? 0 : 2], lane === 0 ? 0.35 : 0.14);
            ctx.lineWidth = lane === 0 ? 2 : 1;
            ctx.stroke();
        }

        // commits
        const rate = p.inside && live ? 0.45 : 1.3;
        if (live && t > nextSpawn) {
            commits.push({ born: t, failAt: rng() < 0.18 ? 1 + Math.floor(rng() * (stages.length - 1)) : -1, hash: hex(), speed: 0.16 + rng() * 0.06, lane: rng() * 2 - 1 });
            nextSpawn = t + rate * (0.7 + rng() * 0.6);
        }
        ctx.font = `${Math.round(r * 1.05)}px ${MONO}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        for (let k = commits.length - 1; k >= 0; k--) {
            const c = commits[k];
            const prog = (t - c.born) * c.speed * (stages.length - 1);
            const stop = c.failAt > 0 ? c.failAt : stages.length - 1;
            const pos = Math.min(prog, stop);
            const seg = Math.min(Math.floor(pos), stages.length - 2);
            const lt = ease(pos - seg);
            const a = node(seg), b = node(seg + 1);
            const x = lerp(a.x, b.x, lt);
            const y = lerp(a.y, b.y, lt) + c.lane * r * 0.9 * (1 - Math.abs(lt - 0.5) * 2);
            if (Math.floor(prog) !== Math.floor(prog - f.dt * c.speed * (stages.length - 1)) && prog <= stop) pulses[Math.floor(prog)] = t;
            const failed = c.failAt > 0 && prog >= c.failAt;
            const doneFor = prog - stop;
            const fade = doneFor > 0 ? 1 - clamp(doneFor * 0.8, 0, 1) : 1;
            if (fade <= 0) { commits.splice(k, 1); continue; }
            const col = failed ? pal.bad : pal.hi;
            ctx.fillStyle = alpha(col, 0.18 * fade);
            ctx.beginPath(); ctx.arc(x, y, r * 1.4, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = alpha(col, fade);
            ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, Math.PI * 2); ctx.fill();
            if (h > 160) {
                ctx.fillStyle = alpha(col, 0.75 * fade);
                ctx.fillText(failed ? `✕ ${c.hash}` : c.hash, x, y - r * 1.9);
            }
        }

        // nós + nomes dos estágios
        ctx.font = `600 ${Math.round(clamp(h / 16, 10, 14))}px ${MONO}`;
        stages.forEach((s, i) => {
            const { x, y } = node(i);
            const since = t - pulses[i];
            const glow = since < 1.2 ? 1 - since / 1.2 : 0;
            ctx.fillStyle = alpha(pal.c[0], 0.12 + glow * 0.35);
            ctx.beginPath(); ctx.arc(x, y, r * (2 + glow), 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = pal.bg[0];
            ctx.strokeStyle = glow > 0 ? pal.hi : pal.c[0];
            ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = alpha(pal.text, 0.9);
            ctx.fillText(truncate(ctx, s, (w - pad * 2) / stages.length - 6), x, y + r * 2.6);
        });
        ctx.textAlign = 'left';
    };
}

// Kubernetes: pods escalando com a carga; o ponteiro controla a carga.
export function orchestrationScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const lines = materialLines(d);
    const kinds = Array.from(new Set(d.code.map((l) => l.t.match(/^\s*kind:\s*(\w+)/)?.[1]).filter(Boolean))) as string[];
    const kind = kinds.find((k) => /Autoscaler|Deployment|StatefulSet|Pod/.test(k)) ?? kinds[0] ?? 'Deployment';
    const name = d.code.map((l) => l.t.match(/^\s*name:\s*["']?([\w.-]+)/)?.[1]).find(Boolean) ?? d.key;
    const ph = rng() * 10;
    let cells: { x: number; y: number; a: number; d: number }[] = [];
    let built = '';
    let load = 0.5;
    let hist: number[] = [];
    let lastSample = 0;
    let fresh = true;
    const SAMPLE = 0.05; // segundos por ponto do gráfico de CPU
    const auto = (t: number) => clamp(0.5 + 0.32 * Math.sin(t * 0.45 + ph) + 0.12 * Math.sin(t * 1.3 + ph), 0.05, 1);

    return (f) => {
        const { ctx, w, h, t, p, live } = f;
        backdrop(f, lines, pal, 0.05);
        const r = clamp(h / 9, 10, 26);
        const sig = `${w}x${h}`;
        if (built !== sig) {
            built = sig;
            fresh = true;
            // já começa no estado estável: carga atual, histórico preenchido e pods posicionados
            load = auto(t);
            hist = Array.from({ length: 160 }, (_, i) => auto(t - (159 - i) * SAMPLE));
            lastSample = t;
            cells = [];
            const cw = Math.sqrt(3) * r, chh = 1.5 * r;
            const cx0 = w * 0.62, cy0 = h * 0.5;
            for (let row = -6; row <= 6; row++) for (let col = -10; col <= 10; col++) {
                const x = cx0 + col * cw + (Math.abs(row) % 2 ? cw / 2 : 0), y = cy0 + row * chh;
                if (x < w * 0.3 - r || x > w + r || y < -r || y > h + r) continue;
                cells.push({ x, y, a: 0, d: Math.hypot((x - cx0) / 1.4, y - cy0) });
            }
            cells.sort((a, b) => a.d - b.d);
        }
        const target = p.inside && live ? clamp(p.x * 1.15 - 0.05, 0.05, 1) : auto(t);
        load = lerp(load, target, clamp(f.dt * 2.5, 0, 1));
        while (t - lastSample >= SAMPLE) {
            lastSample += SAMPLE;
            hist.push(load);
            if (hist.length > 160) hist.shift();
        }
        const replicas = Math.max(1, Math.round(load * Math.min(cells.length, 40)));
        if (fresh) {
            cells.forEach((c, i) => (c.a = i < replicas ? 1 : 0));
            fresh = false;
        }

        cells.forEach((c, i) => {
            const on = i < replicas;
            c.a = lerp(c.a, on ? 1 : 0, clamp(f.dt * (on ? 5 : 3), 0, 1));
            const pts = (rr: number) => {
                ctx.beginPath();
                for (let k = 0; k < 6; k++) {
                    const ang = ((-90 + 60 * k) * Math.PI) / 180;
                    const X = c.x + rr * Math.cos(ang), Y = c.y + rr * Math.sin(ang);
                    k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
                }
                ctx.closePath();
            };
            pts(r * 0.86);
            ctx.strokeStyle = alpha(pal.c[0], 0.16);
            ctx.lineWidth = 1;
            ctx.stroke();
            if (c.a > 0.02) {
                pts(r * 0.86 * (0.55 + 0.45 * c.a));
                const hot = load > 0.8 && i > replicas * 0.7;
                ctx.fillStyle = alpha(hot ? pal.c[2] : i % 5 === 0 ? pal.c[1] : pal.c[0], 0.85 * c.a);
                ctx.fill();
            }
        });

        // painel: recurso + réplicas + gráfico de CPU
        const fs = Math.round(clamp(h / 15, 10, 15));
        const px = 16, py = 16;
        ctx.font = `600 ${fs}px ${MONO}`;
        ctx.textBaseline = 'top';
        ctx.fillStyle = alpha(pal.hi, 0.95);
        ctx.fillText(truncate(ctx, `${kind}/${name}`, w * 0.5), px, py);
        ctx.font = `${fs}px ${MONO}`;
        ctx.fillStyle = alpha(pal.text, 0.85);
        ctx.fillText(`replicas ${replicas}  cpu ${Math.round(load * 100)}%`, px, py + fs * 1.5);
        const gw = Math.min(w * 0.36, 260), gh = h * 0.28, gx = px, gy = h - gh - 14;
        ctx.strokeStyle = alpha(pal.c[2], 0.8);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        hist.forEach((v, i) => {
            const X = gx + (i / 159) * gw, Y = gy + gh - v * gh;
            i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
        });
        ctx.stroke();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = alpha(pal.c[1], 0.5);
        ctx.beginPath(); ctx.moveTo(gx, gy + gh * 0.3); ctx.lineTo(gx + gw, gy + gh * 0.3); ctx.stroke();
        ctx.setLineDash([]);
        ctx.textBaseline = 'middle';
    };
}

// Containers: as instruções do Dockerfile do post viram camadas sendo construídas.
export function containersScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    let steps = d.code.filter((l) => DOCKER_INSTR.test(l.t)).map((l) => l.t.trim());
    if (steps.length < 3) {
        const si = d.code.findIndex((l) => /^\s*services\s*:/.test(l.t));
        if (si >= 0) steps = d.code.slice(si + 1).map((l) => l.t.match(/^\s{2}([\w.-]+):\s*$/)?.[1]).filter(Boolean).map((s) => `service ${s}`) as string[];
    }
    if (steps.length < 3) steps = materialLines(d).slice(0, 6).map((l) => l.t.trim());
    steps = steps.slice(0, 7);
    const dur = steps.map(() => 0.5 + rng() * 0.9);
    const lines = materialLines(d);
    const total = dur.reduce((a, b) => a + b, 0) + 3.5;

    return (f) => {
        const { ctx, w, h, t, p, live } = f;
        backdrop(f, lines, pal, 0.05);
        const cyc = (t % total);
        let acc = 0, cur = steps.length;
        const prog = dur.map((d0, i) => {
            const v = clamp((cyc - acc) / d0, 0, 1);
            if (v < 1 && cur === steps.length && cyc >= acc) cur = i;
            acc += d0;
            return v;
        });
        const fadeOut = clamp((cyc - (total - 0.8)) / 0.8, 0, 1);
        const n = steps.length;
        const slab = clamp((h * 0.78) / n, 12, 30);
        const depth = slab * 0.55;
        const sw = Math.min(w * 0.42, 420);
        const sx = w > 520 ? w * 0.52 : w * 0.5 - sw / 2;
        const tilt = (p.inside && live ? (p.x - 0.5) : Math.sin(t * 0.3) * 0.25) * depth;
        const fs = Math.round(clamp(slab * 0.5, 9, 14));
        ctx.font = `${fs}px ${MONO}`;
        ctx.textBaseline = 'middle';

        for (let i = 0; i < n; i++) {
            const v = ease(prog[i]);
            if (v <= 0) continue;
            const yBase = h * 0.88 - (i + 1) * slab;
            const y = yBase - (1 - v) * slab * 2;
            const a = v * (1 - fadeOut);
            const col = i === n - 1 ? pal.hi : pal.c[i % 3];
            // topo
            ctx.fillStyle = alpha(col, 0.55 * a);
            ctx.beginPath();
            ctx.moveTo(sx, y); ctx.lineTo(sx + sw, y); ctx.lineTo(sx + sw + depth + tilt, y - depth * 0.6); ctx.lineTo(sx + depth + tilt, y - depth * 0.6);
            ctx.closePath(); ctx.fill();
            // lateral
            ctx.fillStyle = alpha(col, 0.3 * a);
            ctx.beginPath();
            ctx.moveTo(sx + sw, y); ctx.lineTo(sx + sw + depth + tilt, y - depth * 0.6); ctx.lineTo(sx + sw + depth + tilt, y - depth * 0.6 + slab - 3); ctx.lineTo(sx + sw, y + slab - 3);
            ctx.closePath(); ctx.fill();
            // frente
            ctx.fillStyle = alpha(pal.bg[0], 0.85 * a);
            ctx.fillRect(sx, y, sw, slab - 3);
            ctx.fillStyle = alpha(col, 0.22 * a);
            ctx.fillRect(sx, y, sw * (i === cur ? prog[i] : 1), slab - 3);
            ctx.strokeStyle = alpha(col, 0.9 * a);
            ctx.lineWidth = 1;
            ctx.strokeRect(sx + 0.5, y + 0.5, sw - 1, slab - 4);
            ctx.save();
            ctx.beginPath();
            ctx.rect(sx + 2, y, sw - fs * 0.8, slab - 3);
            ctx.clip();
            drawCodeLine(ctx, truncate(ctx, steps[i], sw - fs * 1.6), sx + fs * 0.7, y + (slab - 3) / 2, pal, a, sw - fs * 1.4);
            ctx.restore();
        }

        // log estilo buildkit à esquerda
        if (w > 520) {
            const lx = 18, lh = fs * 1.6;
            let y = h * 0.16;
            ctx.font = `${fs}px ${MONO}`;
            for (let i = 0; i < n && i <= cur; i++) {
                const done = prog[i] >= 1;
                const label = `=> [${i + 1}/${n}] ${steps[i]}`;
                ctx.fillStyle = alpha(done ? pal.text : pal.hi, (done ? 0.55 : 0.95) * (1 - fadeOut));
                const timeW = ctx.measureText('0.0s').width;
                const logW = sx - lx - timeW - fs * 2.5;
                ctx.fillText(truncate(ctx, label, logW), lx, y);
                if (done) {
                    ctx.fillStyle = alpha(pal.c[0], 0.8 * (1 - fadeOut));
                    ctx.textAlign = 'right';
                    ctx.fillText(`${dur[i].toFixed(1)}s`, lx + logW + fs * 0.8 + timeW, y);
                    ctx.textAlign = 'left';
                }
                y += lh;
            }
        }
    };
}

// Grafo: as seções do post são nós; sinais percorrem as ligações.
export function graphScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const labels = (d.headings.length >= 3 ? d.headings : [d.title, ...d.headings, ...d.tags]).slice(0, 9);
    const lines = materialLines(d);
    // nós principais em colunas: cada rótulo ocupa só a largura da própria coluna, sem sobreposição
    const COLS = 3;
    const rows = Math.max(1, Math.ceil(labels.length / COLS));
    const nodes = labels.map((label, i) => ({
        label, main: true,
        bx: (i % COLS) / COLS + 0.035 + rng() * 0.05,
        by: 0.1 + ((Math.floor(i / COLS) + 0.5) / rows) * 0.8 + (rng() - 0.5) * (0.5 / rows),
        ph: rng() * 6, x: 0, y: 0,
    }));
    for (let k = 0; k < 26; k++) nodes.push({ label: '', main: false, bx: rng(), by: rng(), ph: rng() * 6, x: 0, y: 0 });
    const edges: [number, number][] = [];
    for (let i = 1; i < labels.length; i++) edges.push([i - 1, i]);
    for (let i = labels.length; i < nodes.length; i++) edges.push([i, Math.floor(rng() * nodes.length)]);
    for (let k = 0; k < 4; k++) edges.push([Math.floor(rng() * labels.length), Math.floor(rng() * labels.length)]);
    const signals = Array.from({ length: 7 }, () => ({ e: Math.floor(rng() * labels.length), s: rng(), v: 0.25 + rng() * 0.3 }));

    return (f) => {
        const { ctx, w, h, t, p, live } = f;
        backdrop(f, lines, pal, 0.045);
        for (const n of nodes) {
            let x = n.bx * w + Math.sin(t * 0.4 + n.ph) * (n.main ? 5 : 10);
            let y = n.by * h + Math.cos(t * 0.33 + n.ph) * (n.main ? 4 : 8);
            if (p.inside && live) {
                const dx = x - p.x * w, dy = y - p.y * h, dd = Math.hypot(dx, dy) || 1;
                const push = clamp(90 - dd, 0, 90) * 0.5;
                x += (dx / dd) * push; y += (dy / dd) * push;
            }
            n.x = lerp(n.x || x, x, 0.2); n.y = lerp(n.y || y, y, 0.2);
        }
        for (const [a, b] of edges) {
            const A = nodes[a], B = nodes[b];
            const main = A.main && B.main;
            ctx.strokeStyle = alpha(main ? pal.c[0] : pal.c[2], main ? 0.45 : 0.12);
            ctx.lineWidth = main ? 1.6 : 1;
            ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
        }
        for (const s of signals) {
            s.s += f.dt * s.v * (p.inside && live ? 2.2 : 1);
            if (s.s >= 1) { s.s = 0; s.e = Math.floor(rng() * Math.max(1, labels.length - 1)); }
            const [a, b] = edges[s.e];
            const A = nodes[a], B = nodes[b];
            const x = lerp(A.x, B.x, s.s), y = lerp(A.y, B.y, s.s);
            ctx.fillStyle = alpha(pal.hi, 0.2);
            ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = pal.hi;
            ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
        }
        const fs = Math.round(clamp(h / 17, 9, 13));
        ctx.font = `500 ${fs}px ${SANS}`;
        ctx.textBaseline = 'middle';
        nodes.forEach((n, i) => {
            if (!n.main) {
                ctx.fillStyle = alpha(pal.c[i % 3], 0.5);
                ctx.beginPath(); ctx.arc(n.x, n.y, 1.8, 0, Math.PI * 2); ctx.fill();
                return;
            }
            ctx.fillStyle = alpha(pal.c[i % 3], 0.2);
            ctx.beginPath(); ctx.arc(n.x, n.y, 11, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = pal.c[i % 3];
            ctx.beginPath(); ctx.arc(n.x, n.y, 4.5, 0, Math.PI * 2); ctx.fill();
            if (h > 120) {
                const text = truncate(ctx, n.label, w / COLS - 0.09 * w - 30);
                const tw = ctx.measureText(text).width;
                ctx.fillStyle = alpha(pal.bg[0], 0.7);
                ctx.fillRect(n.x + 12, n.y - fs * 0.75, tw + 6, fs * 1.5);
                ctx.fillStyle = alpha(pal.text, 0.92);
                ctx.fillText(text, n.x + 15, n.y);
            }
        });
    };
}
