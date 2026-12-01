/**
 * Variações de cena. Cada uma monta a capa com o material do próprio post
 * (linhas de código, seções, tags); quando o post não tem o material, cai num
 * conjunto plausível para o tema.
 */
import {
    CoverData, Palette, Scene, Frame, clamp, lerp, ease, alpha, truncate, hash, rngFrom,
    MONO, SANS, drawCodeLine, materialLines, backdrop, RISKS, NOT_JOBS, pipelineStages, DOCKER_INSTR,
} from './core';

const GOOD = '#4ade80';
const RUN = '#60a5fa';

const hex7 = (s: string) => hash(s).toString(16).padStart(8, '0').slice(0, 7);

/** Rótulo arredondado; devolve a largura ocupada. */
function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fs: number, bg: string, fg: string, align: 'left' | 'center' | 'right' = 'left') {
    const tw = ctx.measureText(text).width + fs;
    const ph = fs * 1.5;
    const x0 = align === 'left' ? x : align === 'center' ? x - tw / 2 : x - tw;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(x0, y - ph / 2, tw, ph, ph / 2);
    ctx.fill();
    ctx.fillStyle = fg;
    const prev = ctx.textAlign;
    ctx.textAlign = 'left';
    ctx.fillText(text, x0 + fs / 2, y);
    ctx.textAlign = prev;
    return tw;
}

/** Relógio próprio da cena: anda mais rápido no hover sem mexer no tempo do motor. */
function clock(speedUp = 2) {
    let c = 0;
    return (f: Frame) => (c += f.dt * (f.p.inside && f.live ? speedUp : 1));
}

const words = (s: string) => s.split(/[:—–?!]/)[0].split(/\s+/).filter((w) => w.length > 3);
const shortHeading = (s: string, n = 3) => words(s).slice(0, n).join(' ') || s;

/* ================================================================== segurança */

const FILE_BY_LANG: Record<string, string> = {
    py: 'app.py', python: 'app.py', js: 'index.js', javascript: 'index.js', ts: 'index.ts', typescript: 'index.ts',
    dockerfile: 'Dockerfile', docker: 'Dockerfile', hcl: 'main.tf', terraform: 'main.tf', tf: 'main.tf',
    sh: 'deploy.sh', bash: 'deploy.sh', shell: 'deploy.sh', sql: 'query.sql', go: 'main.go', json: 'config.json',
};

function fileFor(d: CoverData, lang: string, line: string) {
    if (/^\s*\.[\w.*-]+\s*$/.test(line) || lang === 'gitignore') return '.gitignore';
    if (lang === 'yaml' || lang === 'yml') return /gitlab/.test(d.key) || /stages:|script:/.test(line) ? '.gitlab-ci.yml' : 'config.yaml';
    return FILE_BY_LANG[lang] ?? 'src/main';
}

/** Correção sugerida para uma linha de risco ('' = a linha só sai; null = a linha só entra). */
function fixFor(kind: string, s: string): string | null {
    const out = (() => {
        switch (kind) {
            case 'sqli':
                return s.replace(/\bf(["'])/, '$1').replace(/'?\{[^}]+\}'?/g, '?').replace(/'?(["'])\s*\+\s*[\w.]+/, '?$1');
            case 'secret':
                return s.replace(/^(.*?(password|passwd|pwd|secret|token|api[_-]?key|private[_-]?key|client_secret)\w*["']?\s*[:=]\s*).*/i,
                    (_m, pre: string, k: string) => `${pre}\${${k.toUpperCase().replace(/[^A-Z]/g, '_')}}`);
            case 'rce':
                return s.replace(/shell\s*=\s*True/i, 'shell=False').replace(/\beval\s*\(/, 'ast.literal_eval(').replace(/\bexec\s*\(/, 'run_safe(');
            case 'hardening':
                return s.replace(/USER\s+root/i, 'USER app').replace(/user:\s*root/i, 'user: "1000:1000"').replace(/chmod\s+777/, 'chmod 750')
                    .replace(/--privileged/, '--cap-drop=ALL').replace(/\|\s*(ba)?sh\b.*/, '-o install.sh && sha256sum -c install.sha256');
            case 'tls':
                return s.replace(/http:\/\//gi, 'https://');
            case 'leak':
                return /^\s*\.[\w.*-]+\s*$/.test(s) ? null : '';
        }
        return s;
    })();
    return out === s ? '' : out;
}

type Hunk = { file: string; at: number; before: string[]; del: string | null; add: string | null; after: string[]; kind: string };

function buildHunks(d: CoverData, rng: () => number): Hunk[] {
    const lines = materialLines(d);
    const hunks: Hunk[] = [];
    lines.forEach((l, i) => {
        if (hunks.length >= 6) return;
        const kind = RISKS.find(([re]) => re.test(l.t))?.[1];
        if (!kind) return;
        if (kind === 'secret' && /[:=]\s*["']?\$/.test(l.t)) return; // já vem de variável
        if (/[┆❯│]/.test(l.t)) return; // saída de ferramenta colada no post, não é código
        if (hunks.some((x) => x.del === l.t || x.add === l.t)) return;
        const fix = fixFor(kind, l.t);
        hunks.push({
            file: fileFor(d, l.l, l.t), at: i + 1, kind,
            before: lines.slice(Math.max(0, i - 2), i).map((x) => x.t),
            del: fix === null ? null : l.t,
            add: fix === null ? l.t : fix || null,
            after: lines.slice(i + 1, i + 3).map((x) => x.t),
        });
    });
    if (!hunks.length && lines.length) {
        // sem risco aparente: o patch acrescenta duas linhas do próprio post
        const i = Math.floor(rng() * Math.max(1, lines.length - 4));
        hunks.push({ file: fileFor(d, lines[i].l, lines[i].t), at: i + 1, kind: 'review', before: lines.slice(Math.max(0, i - 2), i).map((x) => x.t), del: null, add: lines[i].t, after: lines.slice(i + 1, i + 3).map((x) => x.t) });
    }
    return hunks;
}

// Patch: um agente propõe a correção da linha de risco; o diff é digitado e revalidado.
export function patchScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const hunks = buildHunks(d, rng);
    const lines = materialLines(d);
    const tick = clock(2.2);
    const T = 6;

    return (f) => {
        const { ctx, w, h } = f;
        const c = tick(f);
        backdrop(f, lines, pal, 0.035);
        if (!hunks.length) return;
        const k = Math.floor(c / T) % hunks.length;
        const ph = (c % T) / T;
        const hk = hunks[k];
        const lh = clamp(h / 8.6, 14, 24);
        const fs = Math.round(lh * 0.6);
        ctx.textBaseline = 'middle';
        const rows: [string, string][] = [
            ...hk.before.map((s) => [' ', s] as [string, string]),
            ...(hk.del !== null ? [['-', hk.del] as [string, string]] : []),
            ...(hk.add !== null ? [['+', hk.add] as [string, string]] : []),
            ...hk.after.map((s) => [' ', s] as [string, string]),
        ];
        const y0 = (h - (rows.length + 1) * lh) / 2 + lh / 2;
        const gx = 14, gut = fs * 4.2;

        // cabeçalho do hunk + estado do agente
        ctx.font = `${fs}px ${MONO}`;
        ctx.fillStyle = alpha(pal.c[2], 0.85);
        const n = rows.length;
        ctx.fillText(truncate(ctx, `@@ -${hk.at},${n} +${hk.at},${n} @@ ${hk.file}`, w * 0.55), gx, y0);
        ctx.font = `600 ${fs}px ${MONO}`;
        const done = ph > 0.66;
        const label = ph < 0.22 ? `● ${hk.kind} em ${hk.file}:${hk.at}` : !done ? '✎ agente corrigindo…' : '✓ semgrep: 0 findings';
        pill(ctx, label, w - 14, y0, fs, alpha(done ? GOOD : ph < 0.22 ? pal.bad : pal.hi, done ? 0.2 : 0.18), done ? GOOD : ph < 0.22 ? pal.bad : pal.hi, 'right');

        ctx.font = `${fs}px ${MONO}`;
        rows.forEach(([sign, text], i) => {
            const y = y0 + (i + 1) * lh;
            const appear = clamp((ph - i * 0.015) * 12, 0, 1);
            if (appear <= 0) return;
            let shown = text;
            let a = 0.55 * appear;
            if (sign === '-') {
                const on = clamp((ph - 0.12) * 8, 0, 1);
                ctx.fillStyle = alpha(pal.bad, 0.16 + 0.1 * on);
                ctx.fillRect(0, y - lh / 2, w, lh);
                ctx.fillStyle = pal.bad;
                ctx.fillRect(0, y - lh / 2, 3, lh);
                a = 0.9;
            } else if (sign === '+') {
                const typed = clamp((ph - 0.22) / 0.42, 0, 1);
                if (typed <= 0) return;
                shown = text.slice(0, Math.ceil(text.length * typed));
                ctx.fillStyle = alpha(GOOD, 0.14);
                ctx.fillRect(0, y - lh / 2, w, lh);
                ctx.fillStyle = GOOD;
                ctx.fillRect(0, y - lh / 2, 3, lh);
                a = 1;
            }
            ctx.fillStyle = alpha(sign === '-' ? pal.bad : sign === '+' ? GOOD : pal.dim, 0.95);
            ctx.textAlign = 'right';
            ctx.fillText(sign === '+' ? '' : String(hk.at - hk.before.length + i), gx + gut - fs * 1.8, y);
            ctx.textAlign = 'left';
            ctx.fillText(sign, gx + gut - fs * 1.1, y);
            drawCodeLine(ctx, shown, gx + gut, y, pal, a, w - gx - gut - 16);
            if (sign === '+' && ph < 0.66 && Math.floor(f.t * 3) % 2 === 0) {
                const cx = gx + gut + Math.min(ctx.measureText(shown).width, w - gx - gut - 20);
                ctx.fillStyle = GOOD;
                ctx.fillRect(cx + 1, y - lh * 0.32, fs * 0.55, lh * 0.64);
            }
        });
    };
}

const SEVERITY: Record<string, [string, number]> = {
    sqli: ['CRITICAL', 3], rce: ['CRITICAL', 3], secret: ['HIGH', 2], leak: ['HIGH', 2],
    hardening: ['MEDIUM', 1], tls: ['MEDIUM', 1], review: ['LOW', 0], info: ['LOW', 0],
};

// Radar: a varredura gira e revela os achados do código do post, por severidade.
export function radarScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const lines = materialLines(d);
    type Blip = { kind: string; sev: number; sevName: string; text: string; ang: number; rad: number; lit: number; at: number };
    const blips: Blip[] = [];
    const SEV_WORD: Record<string, number> = { CRITICAL: 3, HIGH: 2, MEDIUM: 1, LOW: 0 };
    const add = (kind: string, sevName: string, sev: number, text: string, at: number) =>
        blips.push({ kind, sev, sevName, text, at, ang: rng() * Math.PI * 2, rad: 0.3 + rng() * 0.6, lit: -99 });
    lines.forEach((l, i) => {
        if (blips.length >= 8) return;
        // saída de scanner (trivy, scout, grype…): CVE e severidade reais do post
        const cve = l.t.match(/\b(CVE-\d{4}-\d{3,})\b/i);
        const sevW = l.t.match(/\b(CRITICAL|HIGH|MEDIUM|LOW)\b/);
        if (cve) return void add(cve[1].toUpperCase(), sevW?.[1] ?? 'HIGH', SEV_WORD[sevW?.[1] ?? 'HIGH'], l.t.trim(), i + 1);
        // checagens de benchmark (docker-bench, kube-bench…): [WARN] 5.4 - Ensure …
        const cis = l.t.match(/^\s*\[(FAIL|WARN|NOTE)\]\s+([\d.]+)\s+-\s+(.+)/);
        if (cis) { const sv = cis[1] === 'FAIL' ? 3 : cis[1] === 'WARN' ? 2 : 1; return void add(`CIS ${cis[2]}`, cis[1], sv, cis[3], i + 1); }
        const counts = l.t.match(/(\d+)\s*C\s+(\d+)\s*H\s+(\d+)\s*M/);
        if (counts) return void add(`${counts[1]}C ${counts[2]}H ${counts[3]}M`, +counts[1] ? 'CRITICAL' : 'HIGH', +counts[1] ? 3 : 2, l.t.trim(), i + 1);
        const kind = RISKS.find(([re]) => re.test(l.t))?.[1];
        if (kind) { const [sn, sv] = SEVERITY[kind]; add(kind, sn, sv, l.t.trim(), i + 1); }
    });
    const extra = [...d.headings, ...d.tags];
    while (blips.length < 5) add('info', 'INFO', 0, extra[blips.length % Math.max(1, extra.length)] ?? d.title, 0);
    const log: Blip[] = [];
    let ang = rng() * 6;
    let prev = ang;

    const sevCol = (s: number) => [pal.dim, pal.hi, pal.c[1], pal.bad][s];

    return (f) => {
        const { ctx, w, h, t, dt, p, live } = f;
        backdrop(f, lines, pal, 0.03);
        const wide = w > 520;
        const R = Math.min(h * 0.43, wide ? w * 0.2 : w * 0.38);
        const cx = wide ? w * 0.72 : w * 0.5, cy = h * 0.5;

        if (p.inside && live) {
            const target = Math.atan2(p.y * h - cy, p.x * w - cx);
            let dd = target - ang;
            dd = Math.atan2(Math.sin(dd), Math.cos(dd));
            ang += dd * clamp(dt * 6, 0, 1);
        } else ang += dt * 1.25;

        // anéis e eixos
        ctx.strokeStyle = alpha(pal.c[0], 0.22);
        ctx.lineWidth = 1;
        for (let r = 1; r <= 3; r++) { ctx.beginPath(); ctx.arc(cx, cy, (R * r) / 3, 0, Math.PI * 2); ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();

        // rastro da varredura
        for (let k = 0; k < 14; k++) {
            ctx.fillStyle = alpha(pal.c[0], 0.16 * (1 - k / 14));
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, R, ang - (k + 1) * 0.06, ang - k * 0.06);
            ctx.closePath();
            ctx.fill();
        }
        ctx.strokeStyle = alpha(pal.hi, 0.8);
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R); ctx.stroke();

        const fs = Math.round(clamp(h / 15, 9, 13));
        ctx.font = `600 ${fs}px ${MONO}`;
        ctx.textBaseline = 'middle';
        for (const b of blips) {
            // a varredura passou pelo ângulo do achado neste quadro?
            const a0 = Math.atan2(Math.sin(prev - b.ang), Math.cos(prev - b.ang));
            const a1 = Math.atan2(Math.sin(ang - b.ang), Math.cos(ang - b.ang));
            if (a0 * a1 <= 0 && Math.abs(a0 - a1) < Math.PI) {
                if (!log.includes(b)) log.push(b);
                b.lit = t;
            }
            const since = t - b.lit;
            const glow = Math.exp(-since * 0.55);
            const col = sevCol(b.sev);
            const x = cx + Math.cos(b.ang) * b.rad * R, y = cy + Math.sin(b.ang) * b.rad * R;
            ctx.fillStyle = alpha(col, 0.12 + glow * 0.3);
            ctx.beginPath(); ctx.arc(x, y, 4 + glow * 7, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = alpha(col, 0.35 + glow * 0.65);
            ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
            if (glow > 0.15 && h > 110 && b.kind !== 'info') {
                ctx.fillStyle = alpha(col, glow);
                ctx.textAlign = x > cx ? 'left' : 'right';
                ctx.fillText(b.kind, x + (x > cx ? 9 : -9), y);
                ctx.textAlign = 'left';
            }
        }
        prev = ang;

        // painel de achados
        if (wide) {
            const lh = fs * 1.75;
            const px = 16, maxW = cx - R - px - 24;
            ctx.font = `600 ${fs}px ${MONO}`;
            ctx.fillStyle = alpha(pal.text, 0.9);
            const crit = log.filter((b) => b.sev >= 2).length;
            ctx.fillText(truncate(ctx, `findings ${log.length}  ·  críticos/altos ${crit}`, maxW), px, 18);
            const rows = Math.max(1, Math.floor((h - 40) / lh));
            log.slice(-rows).forEach((b, i) => {
                const y = 18 + (i + 1) * lh;
                ctx.font = `600 ${fs}px ${MONO}`;
                const sw = pill(ctx, b.sevName, px, y, fs * 0.82, alpha(sevCol(b.sev), 0.22), sevCol(b.sev));
                ctx.font = `${fs}px ${MONO}`;
                ctx.fillStyle = alpha(pal.text, 0.7);
                ctx.fillText(truncate(ctx, b.at ? `L${b.at} ${b.text}` : b.text, maxW - sw - 8), px + sw + 8, y);
            });
        }
    };
}

/* ================================================================== pipeline */

function branchNames(d: CoverData) {
    const out: string[] = [];
    for (const l of d.code) {
        const m = l.t.match(/(?:checkout\s+-b|switch\s+-c|branch(?:es)?:\s*-?)\s*["']?([\w./-]{3,})/);
        if (m && !out.includes(m[1])) out.push(m[1]);
    }
    for (const hd of d.headings) {
        const wd = words(hd)[0];
        if (wd) out.push(`feature/${wd.toLowerCase().normalize('NFD').replace(/[^\w-]/g, '')}`);
    }
    return out.length ? out : ['feature/ci', 'fix/cache', 'feature/deploy'];
}

// Git graph: branches saem da main e voltam com merge; tags marcam releases.
export function gitGraphScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const P = 36;
    const names = branchNames(d);
    const versions = Array.from(new Set(d.code.flatMap((l) => l.t.match(/\bv\d+\.\d+(?:\.\d+)?\b/g) ?? [])));
    type Branch = { lane: number; start: number; end: number; name: string; tag: boolean };
    const branches: Branch[] = [];
    let bi = 0;
    for (const lane of [-1, 1]) {
        let s = 1 + Math.floor(rng() * 3);
        while (s < P - 5) {
            const len = 3 + Math.floor(rng() * 4);
            if (s + len >= P - 1) break;
            branches.push({ lane, start: s, end: s + len, name: names[bi++ % names.length], tag: rng() < 0.55 });
            s += len + 1 + Math.floor(rng() * 3);
        }
    }
    const tagsPerCycle = branches.filter((b) => b.tag).length || 1;
    const tagOrder = branches.filter((b) => b.tag).sort((a, b) => a.end - b.end);
    const comments = d.code.map((l) => l.t.match(/^\s*(?:#|\/\/)\s*(.{8,60})/)?.[1]).filter(Boolean) as string[];
    const msgs = [...d.headings, ...comments].length >= 3 ? [...d.headings, ...comments] : [d.title, ...d.headings, ...comments, 'update pipeline', 'bump version'];
    const prefixes = ['feat', 'fix', 'chore', 'ci', 'docs', 'refactor'];
    const seed = d.key;
    const msgFor = (g: number) => `${prefixes[((g % 6) + 6) % 6]}: ${msgs[((g % msgs.length) + msgs.length) % msgs.length]}`;
    const tagFor = (cycle: number, b: Branch) => {
        const n = cycle * tagsPerCycle + tagOrder.indexOf(b);
        if (versions.length) return versions[((n % versions.length) + versions.length) % versions.length];
        return `v1.${Math.max(0, n + 4)}.0`;
    };

    return (f) => {
        const { ctx, w, h, t, p, live } = f;
        backdrop(f, materialLines(d), pal, 0.04);
        const slot = clamp(w / 13, 34, 62);
        const off = t * slot * 0.45;
        const yMain = h * 0.6, dy = h * 0.22;
        const r = clamp(h / 30, 3.5, 6);
        const fs = Math.round(clamp(h / 16, 9, 12));
        const X = (g: number) => g * slot - off;
        const g0 = Math.floor(off / slot) - 2, g1 = Math.ceil((off + w) / slot) + 2;

        ctx.strokeStyle = alpha(pal.c[0], 0.6);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, yMain); ctx.lineTo(w, yMain); ctx.stroke();

        const dots: { x: number; y: number; col: string; g: number }[] = [];
        const labels: (() => void)[] = [];
        const c0 = Math.floor(g0 / P) - 1, c1 = Math.floor(g1 / P) + 1;
        for (let cyc = c0; cyc <= c1; cyc++) {
            branches.forEach((b, i) => {
                const s = cyc * P + b.start, e = cyc * P + b.end;
                if (e < g0 || s > g1) return;
                const y = yMain + b.lane * dy;
                const col = pal.c[1 + (i % 2)];
                ctx.strokeStyle = alpha(col, 0.7);
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(X(s), yMain);
                ctx.bezierCurveTo(X(s) + slot * 0.5, yMain, X(s) + slot * 0.5, y, X(s + 1), y);
                ctx.lineTo(X(e - 1), y);
                ctx.bezierCurveTo(X(e - 1) + slot * 0.5, y, X(e) - slot * 0.5, yMain, X(e), yMain);
                ctx.stroke();
                for (let g = s + 1; g < e; g++) dots.push({ x: X(g), y, col, g: g * 7 + 3 });
                labels.push(() => {
                    ctx.font = `${fs}px ${MONO}`;
                    const maxW = (e - s - 1) * slot;
                    pill(ctx, truncate(ctx, b.name, maxW), X(s + 1) - r, y + fs * 1.35, fs * 0.9, alpha(pal.bg[0], 0.8), alpha(col, 0.95));
                });
                if (b.tag) labels.push(() => {
                    ctx.font = `600 ${fs}px ${MONO}`;
                    pill(ctx, `◆ ${tagFor(cyc, b)}`, X(e) + r + 4, yMain, fs * 0.9, alpha(pal.hi, 0.9), pal.bg[0]);
                });
            });
        }
        for (let g = g0; g <= g1; g++) dots.push({ x: X(g), y: yMain, col: pal.c[0], g });

        // commit mais perto do ponteiro (ou o mais recente)
        let focus = dots[0];
        const fx = p.inside && live ? p.x * w : w * 0.86, fy = p.inside && live ? p.y * h : yMain;
        for (const dt of dots) if (Math.hypot(dt.x - fx, dt.y - fy) < Math.hypot(focus.x - fx, focus.y - fy)) focus = dt;
        for (const dt of dots) {
            const isF = dt === focus;
            ctx.fillStyle = pal.bg[0];
            ctx.strokeStyle = isF ? pal.hi : dt.col;
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(dt.x, dt.y, isF ? r * 1.5 : r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        labels.forEach((fn) => fn());

        // git log --oneline
        ctx.font = `${fs}px ${MONO}`;
        ctx.textBaseline = 'middle';
        const rows = h > 220 ? 4 : 2;
        const lw = Math.min(w * 0.6, 420);
        const lh = fs * 1.45;
        ctx.fillStyle = alpha(pal.bg[0], 0.78);
        ctx.beginPath(); ctx.roundRect(10, 8, lw, rows * lh + 8, 6); ctx.fill();
        for (let i = 0; i < rows; i++) {
            const g = focus.g - i;
            const y = 12 + lh * (i + 0.5);
            const hsh = hex7(`${seed}:${g}`);
            ctx.fillStyle = alpha(i === 0 ? pal.hi : pal.c[1], i === 0 ? 1 : 0.7);
            ctx.fillText(hsh, 18, y);
            ctx.fillStyle = alpha(pal.text, i === 0 ? 0.95 : 0.55);
            ctx.fillText(truncate(ctx, msgFor(g), lw - 26 - ctx.measureText(hsh).width), 18 + ctx.measureText(hsh + ' ').width, y);
        }
    };
}

function jobsByStage(d: CoverData, stages: string[]) {
    const map = new Map<string, string[]>(stages.map((s) => [s, []]));
    let job = '';
    for (const { t: l } of d.code) {
        const top = l.match(/^([A-Za-z.][\w.:-]*):\s*$/);
        if (top) { job = NOT_JOBS.has(top[1].toLowerCase()) || top[1].startsWith('.') ? '' : top[1]; continue; }
        const st = l.match(/^\s+stage:\s*["']?([\w.-]+)/);
        if (st && job && map.has(st[1])) {
            const list = map.get(st[1]) as string[];
            if (!list.includes(job) && list.length < 3) list.push(job);
        }
    }
    const SUF: [RegExp, string[]][] = [
        [/build|image|compile/i, ['image', 'assets']], [/test|unit|qa/i, ['unit', 'lint']],
        [/scan|sec|sast|audit/i, ['sast', 'deps']], [/deploy|release|prod/i, ['staging', 'prod']],
    ];
    return stages.map((s, i) => {
        const jobs = map.get(s) as string[];
        if (jobs.length) return jobs;
        const suf = SUF.find(([re]) => re.test(s))?.[1] ?? ['check', 'report'];
        const slug = (s.split(/\s+/)[0] || s).toLowerCase().normalize('NFD').replace(/[^\w-]/g, '').slice(0, 12);
        return i % 2 === 0 ? [slug, `${slug}:${suf[0]}`] : [`${slug}:${suf[1]}`];
    });
}

// Jobs: a visão de pipeline do GitLab, estágio a estágio; às vezes um job falha e é reexecutado.
export function jobsScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const allStages = pipelineStages(d);
    const allJobs = jobsByStage(d, allStages);
    const lines = materialLines(d);
    type Job = { name: string; start: number; end: number; failAt: number; retryAt: number };
    let sched: Job[][] = [];
    let cycStart = -1, cycEnd = -1, pipeId = 4000 + Math.floor(rng() * 900);
    let nStages = 0;
    const tick = clock(1.8);

    const plan = (start: number, n: number) => {
        let at = start;
        sched = allJobs.slice(0, n).map((jobs) => {
            const row = jobs.map((name) => {
                const s = at + rng() * 0.25, dur = 0.7 + rng() * 1.4;
                const fail = rng() < 0.12;
                return { name, start: s, failAt: fail ? s + dur * 0.7 : -1, retryAt: fail ? s + dur * 0.7 + 1.1 : -1, end: fail ? s + dur * 1.7 + 1.1 : s + dur };
            });
            at = Math.max(...row.map((j) => j.end)) + 0.15;
            return row;
        });
        cycStart = start;
        cycEnd = at + 2.4;
        pipeId++;
    };

    return (f) => {
        const { ctx, w, h } = f;
        const c = tick(f);
        backdrop(f, lines, pal, 0.04);
        const n = Math.min(allStages.length, w < 520 ? 3 : 5);
        if (cycStart < 0 || n !== nStages || c > cycEnd) { nStages = n; plan(cycStart < 0 ? c - 1.5 : c, n); }

        const fs = Math.round(clamp(h / 15, 9, 12));
        const pad = 14;
        const all = sched.flat();
        const failed = all.some((j) => j.failAt > 0 && c >= j.failAt && c < j.retryAt);
        const passed = all.every((j) => c >= j.end);
        const status = failed ? ['failed', pal.bad] : passed ? ['passed', GOOD] : ['running', RUN];
        ctx.textBaseline = 'middle';
        ctx.font = `600 ${fs}px ${MONO}`;
        const pw = pill(ctx, `${status[0] === 'passed' ? '✓' : status[0] === 'failed' ? '✕' : '◌'} ${status[0]}`, pad, 16, fs, alpha(status[1], 0.2), status[1]);
        ctx.font = `${fs}px ${MONO}`;
        ctx.fillStyle = alpha(pal.text, 0.75);
        const secs = Math.max(0, Math.min(c, cycEnd - 2.4) - cycStart);
        ctx.fillText(`pipeline #${pipeId} · ${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(Math.floor(secs % 60)).padStart(2, '0')}`, pad + pw + 10, 16);

        const top = 34;
        const colW = (w - pad * 2) / n;
        const maxJobs = Math.max(...allJobs.slice(0, n).map((j) => j.length));
        const ph = clamp((h - top - 22) / maxJobs - 6, 15, 26);
        const pwid = colW - 26;
        const pos: { x: number; y: number }[][] = [];
        sched.forEach((row, i) => {
            const x = pad + i * colW;
            ctx.font = `600 ${Math.round(fs * 0.85)}px ${MONO}`;
            ctx.fillStyle = alpha(pal.text, 0.55);
            ctx.fillText(truncate(ctx, allStages[i].toUpperCase(), pwid), x, top);
            pos[i] = row.map((_, j) => ({ x, y: top + 12 + j * (ph + 6) + ph / 2 }));
        });
        // ligações entre estágios
        ctx.strokeStyle = alpha(pal.c[0], 0.3);
        ctx.lineWidth = 1.5;
        for (let i = 0; i < sched.length - 1; i++) {
            const a = pos[i][0], b = pos[i + 1][0];
            ctx.beginPath();
            ctx.moveTo(a.x + pwid, a.y);
            ctx.bezierCurveTo(a.x + pwid + 14, a.y, b.x - 14, b.y, b.x, b.y);
            ctx.stroke();
            for (const q of pos[i].slice(1)) { ctx.beginPath(); ctx.moveTo(q.x + pwid, q.y); ctx.lineTo(q.x + pwid + 8, q.y); ctx.lineTo(q.x + pwid + 8, a.y); ctx.stroke(); }
        }
        sched.forEach((row, i) => row.forEach((j, k) => {
            const { x, y } = pos[i][k];
            const st = c < j.start ? 'created' : j.failAt > 0 && c >= j.failAt && c < j.retryAt ? 'failed' : c >= j.end ? 'passed' : 'running';
            const col = st === 'passed' ? GOOD : st === 'failed' ? pal.bad : st === 'running' ? RUN : pal.dim;
            ctx.fillStyle = alpha(pal.bg[0], 0.85);
            ctx.strokeStyle = alpha(col, st === 'created' ? 0.6 : 0.9);
            ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.roundRect(x, y - ph / 2, pwid, ph, ph / 2); ctx.fill(); ctx.stroke();
            const ir = ph * 0.3, ix = x + ph / 2;
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            if (st === 'running') ctx.arc(ix, y, ir, c * 5, c * 5 + 4.4);
            else ctx.arc(ix, y, ir, 0, Math.PI * 2);
            ctx.stroke();
            if (st === 'passed') { ctx.beginPath(); ctx.moveTo(ix - ir * 0.5, y); ctx.lineTo(ix - ir * 0.1, y + ir * 0.4); ctx.lineTo(ix + ir * 0.55, y - ir * 0.4); ctx.stroke(); }
            if (st === 'failed') { ctx.beginPath(); ctx.moveTo(ix - ir * 0.4, y - ir * 0.4); ctx.lineTo(ix + ir * 0.4, y + ir * 0.4); ctx.moveTo(ix + ir * 0.4, y - ir * 0.4); ctx.lineTo(ix - ir * 0.4, y + ir * 0.4); ctx.stroke(); }
            ctx.font = `${fs}px ${MONO}`;
            ctx.fillStyle = alpha(pal.text, st === 'created' ? 0.5 : 0.92);
            ctx.fillText(truncate(ctx, j.name, pwid - ph - 10), x + ph + 2, y);
        }));
    };
}

/* ================================================================== kubernetes */

// Nós: o scheduler distribui pods; sob pressão de memória o kubelet despeja os de menor prioridade.
export function nodesScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const lines = materialLines(d);
    const kinds = d.code.map((l) => l.t.match(/^\s*kind:\s*(\w+)/)?.[1]).filter(Boolean) as string[];
    const kind = kinds.find((k) => /Deployment|StatefulSet|Pod|PriorityClass/.test(k)) ?? 'Deployment';
    const base = (d.code.map((l) => l.t.match(/^\s*name:\s*["']?([\w-]+)/)?.[1]).find(Boolean) ?? d.key).slice(0, 18);
    const prioNames = Array.from(new Set(d.code.map((l) => l.t.match(/priorityClassName:\s*["']?([\w-]+)/)?.[1]).filter(Boolean))) as string[];
    type Pod = { id: string; node: number; slot: number; prio: number; mem: number; leak: number; state: 'fall' | 'run' | 'evict'; t0: number };
    let pods: Pod[] = [];
    let built = '';
    let N = 0, R = 0, C = 0;
    let nextSpawn = 0;
    let seq = 0;
    const events: { text: string; bad: boolean }[] = [];
    const tick = clock(1.6);
    const newPod = (node: number, slot: number, state: Pod['state'], t0: number): Pod => ({
        id: `${base}-${hex7(`${d.key}${seq++}`).slice(0, 5)}`, node, slot, prio: rng() < 0.2 ? 2 : rng() < 0.4 ? 1 : 0,
        mem: 0.07 + rng() * 0.07, leak: rng() < 0.3 ? 0.02 : 0.004, state, t0,
    });

    return (f) => {
        const { ctx, w, h, p, live } = f;
        const c = tick(f);
        backdrop(f, lines, pal, 0.04);
        const wide = w >= 520;
        const sig = `${w}x${h}`;
        if (built !== sig) {
            built = sig;
            N = wide ? 4 : 3; C = 4; R = h > 260 ? 3 : 2;
            pods = [];
            for (let n = 0; n < N; n++) for (let s = 0; s < R * C; s++) if (rng() < 0.55) pods.push(newPod(n, s, 'run', c - 5));
        }
        const x0 = wide ? w * 0.36 : 12, x1 = w - 12, y0 = 12, y1 = h - 12;
        const gap = 10;
        const bw = (x1 - x0 - gap * (N - 1)) / N, bh = y1 - y0;
        const fs = Math.round(clamp(h / 16, 9, 12));
        const hoverNode = p.inside && live && p.x * w >= x0 ? clamp(Math.floor((p.x * w - x0) / (bw + gap)), 0, N - 1) : -1;

        // simulação
        const used = (n: number) => pods.filter((q) => q.node === n && q.state !== 'evict');
        const pressure = (n: number) => used(n).reduce((a, q) => a + q.mem, 0) + (n === hoverNode ? 0.3 : 0);
        for (const q of pods) if (q.state === 'run') q.mem += f.dt * q.leak;
        for (const q of pods) if (q.state === 'fall' && c - q.t0 > 0.55) q.state = 'run';
        for (let n = 0; n < N; n++) {
            if (pressure(n) > 0.95) {
                const victim = used(n).filter((q) => q.state === 'run').sort((a, b) => a.prio - b.prio || b.mem - a.mem)[0];
                if (victim) {
                    victim.state = 'evict'; victim.t0 = c;
                    events.push({ text: `Evicted   pod/${victim.id} (MemoryPressure)`, bad: true });
                }
            }
        }
        pods = pods.filter((q) => !(q.state === 'evict' && c - q.t0 > 1));
        if (c > nextSpawn) {
            nextSpawn = c + 0.5 + rng() * 0.5;
            const cand = Array.from({ length: N }, (_, n) => n).filter((n) => used(n).length < R * C && n !== hoverNode).sort((a, b) => pressure(a) - pressure(b))[0];
            if (cand !== undefined) {
                const taken = new Set(pods.filter((q) => q.node === cand).map((q) => q.slot));
                const slot = Array.from({ length: R * C }, (_, s) => s).find((s) => !taken.has(s)) as number;
                const q = newPod(cand, slot, 'fall', c);
                pods.push(q);
                events.push({ text: `Scheduled pod/${q.id} → node-${cand + 1}`, bad: false });
            }
        }
        while (events.length > 6) events.shift();

        // nós
        ctx.textBaseline = 'middle';
        for (let n = 0; n < N; n++) {
            const x = x0 + n * (bw + gap);
            const pr = clamp(pressure(n), 0, 1);
            ctx.fillStyle = alpha(pal.bg[0], 0.75);
            ctx.strokeStyle = alpha(n === hoverNode ? pal.hi : pal.c[0], n === hoverNode ? 0.8 : 0.35);
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.roundRect(x, y0, bw, bh, 8); ctx.fill(); ctx.stroke();
            ctx.font = `600 ${fs}px ${MONO}`;
            ctx.fillStyle = alpha(pal.text, 0.85);
            ctx.fillText(`node-${n + 1}`, x + 8, y0 + fs);
            ctx.font = `${Math.round(fs * 0.85)}px ${MONO}`;
            ctx.fillStyle = alpha(pr > 0.85 ? pal.bad : pal.text, 0.7);
            ctx.textAlign = 'right';
            ctx.fillText(`${Math.round(pr * 100)}%`, x + bw - 8, y0 + fs);
            ctx.textAlign = 'left';
            ctx.fillStyle = alpha(pal.c[0], 0.18);
            ctx.fillRect(x + 8, y0 + fs * 2, bw - 16, 4);
            ctx.fillStyle = pr > 0.85 ? pal.bad : pr > 0.65 ? pal.hi : pal.c[2];
            ctx.fillRect(x + 8, y0 + fs * 2, (bw - 16) * pr, 4);
        }
        const gy0 = y0 + fs * 2 + 12;
        const s = Math.min((bw - 16 - (C - 1) * 4) / C, (y1 - gy0 - 8 - (R - 1) * 4) / R);
        const gridH = R * s + (R - 1) * 4;
        const gyc = gy0 + (y1 - 8 - gy0 - gridH) / 2;
        for (const q of pods) {
            const bx = x0 + q.node * (bw + gap) + (bw - (C * s + (C - 1) * 4)) / 2;
            let x = bx + (q.slot % C) * (s + 4), y = gyc + Math.floor(q.slot / C) * (s + 4);
            let a = 0.9, size = s;
            let col = q.prio === 2 ? pal.hi : q.prio === 1 ? pal.c[1] : pal.c[0];
            if (q.state === 'fall') { const k = ease((c - q.t0) / 0.55); y = lerp(-s, y, k); a = k; }
            if (q.state === 'evict') { const k = clamp(c - q.t0, 0, 1); col = pal.bad; y -= k * s * 1.4; x += k * s * 0.6; a = 1 - k; size = s * (1 - k * 0.4); }
            ctx.fillStyle = alpha(col, a * 0.85);
            ctx.beginPath(); ctx.roundRect(x + (s - size) / 2, y + (s - size) / 2, size, size, Math.min(5, size * 0.25)); ctx.fill();
            if (q.state === 'run' && s > 14) {
                ctx.fillStyle = alpha(pal.bg[0], 0.45);
                ctx.fillRect(x + 3, y + s - 5, (s - 6) * clamp(q.mem / 0.3, 0, 1), 2);
            }
        }

        // painel
        if (wide) {
            const px = 16, maxW = x0 - px - 14;
            ctx.font = `600 ${fs}px ${MONO}`;
            ctx.fillStyle = alpha(pal.hi, 0.95);
            ctx.fillText(truncate(ctx, `${kind}/${base}`, maxW), px, 20);
            ctx.font = `${fs}px ${MONO}`;
            ctx.fillStyle = alpha(pal.text, 0.75);
            const run = pods.filter((q) => q.state !== 'evict').length;
            ctx.fillText(truncate(ctx, `pods ${run}  nodes ${N}${prioNames.length ? '  ' + prioNames.slice(0, 2).join('/') : ''}`, maxW), px, 20 + fs * 1.5);
            const lh = fs * 1.45;
            const rows = Math.max(1, Math.floor((h - 20 - fs * 3.2) / lh));
            ctx.font = `${Math.round(fs * 0.9)}px ${MONO}`;
            events.slice(-rows).forEach((e, i, arr) => {
                ctx.fillStyle = alpha(e.bad ? pal.bad : pal.text, e.bad ? 0.95 : 0.5);
                ctx.fillText(truncate(ctx, e.text, maxW), px, h - 14 - (arr.length - 1 - i) * lh);
            });
        }
    };
}

/* ================================================================== containers */

function servicesOf(d: CoverData) {
    const out: { name: string; port?: string }[] = [];
    const si = d.code.findIndex((l) => /^\s*services\s*:/.test(l.t));
    if (si >= 0) for (const l of d.code.slice(si + 1)) {
        const m = l.t.match(/^\s{2}([\w.-]+):\s*$/);
        if (m) out.push({ name: m[1] });
        const pm = l.t.match(/["']?(\d{2,5}):(\d{2,5})["']?/);
        if (pm && out.length && !out[out.length - 1].port) out[out.length - 1].port = pm[1];
    }
    if (out.length < 2) for (const l of d.code) {
        const from = l.t.match(/^\s*FROM\s+([\w./-]+)(?::[\w.-]+)?(?:\s+AS\s+(\w+))?/i);
        const run = l.t.match(/docker\s+run\b.*?\s([a-z][\w./-]+)(?::[\w.-]+)?\s*$/);
        const name = from ? (from[2] ?? from[1].split('/').pop()) : run ? run[1].split('/').pop() : null;
        if (name && !out.some((s) => s.name === name)) out.push({ name: name as string });
    }
    const exposes = d.code.map((l) => l.t.match(/EXPOSE\s+(\d+)|-p\s+(\d+):/)).filter(Boolean).map((m) => (m as RegExpMatchArray)[1] ?? (m as RegExpMatchArray)[2]);
    exposes.forEach((port, i) => { if (out[i] && !out[i].port) out[i].port = port; });
    for (const s of ['app', 'db', 'cache', 'proxy', 'worker']) if (out.length < 4 && !out.some((x) => x.name === s)) out.push({ name: s });
    return out.slice(0, 5);
}

// Isométrico: os serviços do post sobem como containers num grid; pacotes circulam pela rede.
export function isoScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const svcs = servicesOf(d);
    const lines = materialLines(d);
    const CELLS: [number, number][] = [[2, 2], [0, 2], [2, 0], [4, 2], [2, 4]];
    const edges: [number, number][] = svcs.slice(1).map((_, i) => [0, i + 1]);
    if (svcs.length > 3) edges.push([1, 2]);
    const packets = Array.from({ length: 6 }, () => ({ e: Math.floor(rng() * edges.length), s: rng(), v: 0.4 + rng() * 0.4, dir: rng() < 0.5 }));
    const tick = clock(1);
    const start = svcs.map((_, i) => 0.3 + i * 0.6);
    const T = start[start.length - 1] + 9;
    let lift = svcs.map(() => 0);

    return (f) => {
        const { ctx, w, h, p, live, dt } = f;
        const c = tick(f) + 3;
        backdrop(f, lines, pal, 0.04);
        const wide = w > 520;
        const tile = Math.min(h / 6.2, w / (wide ? 16 : 11));
        const ox = wide ? w * 0.66 : w * 0.5, oy = h * 0.5 - tile * 1.9;
        const P = (i: number, j: number) => ({ x: ox + (i - j) * tile, y: oy + (i + j) * tile * 0.5 });
        const cyc = c % T;
        const down = clamp((cyc - (T - 0.8)) / 0.8, 0, 1);

        // piso
        ctx.strokeStyle = alpha(pal.c[0], 0.13);
        ctx.lineWidth = 1;
        for (let k = -0.5; k <= 4.5; k += 1) {
            const a = P(k, -0.5), b = P(k, 4.5), c2 = P(-0.5, k), d2 = P(4.5, k);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.moveTo(c2.x, c2.y); ctx.lineTo(d2.x, d2.y); ctx.stroke();
        }
        const rise = svcs.map((_, i) => ease((cyc - start[i]) / 0.5) * (1 - down));
        // rede no piso
        for (const [a, b] of edges) {
            if (rise[a] < 1 || rise[b] < 1) continue;
            const A = P(...CELLS[a]), B = P(...CELLS[b]);
            ctx.strokeStyle = alpha(pal.c[1], 0.35);
            ctx.setLineDash([3, 4]);
            ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
            ctx.setLineDash([]);
        }
        for (const pk of packets) {
            pk.s += dt * pk.v * (p.inside && live ? 2 : 1);
            if (pk.s > 1) { pk.s = 0; pk.e = Math.floor(rng() * edges.length); pk.dir = rng() < 0.5; }
            const [a, b] = edges[pk.e] ?? [0, 0];
            if (rise[a] < 1 || rise[b] < 1) continue;
            const A = P(...CELLS[pk.dir ? a : b]), B = P(...CELLS[pk.dir ? b : a]);
            const x = lerp(A.x, B.x, pk.s), y = lerp(A.y, B.y, pk.s);
            ctx.fillStyle = alpha(pal.hi, 0.25); ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = pal.hi; ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
        }

        // ponteiro levanta o container mais próximo
        let near = -1;
        if (p.inside && live) {
            let best = tile * 2;
            svcs.forEach((_, i) => { const q = P(...CELLS[i]); const dd = Math.hypot(q.x - p.x * w, q.y - tile * 0.5 - p.y * h); if (dd < best) { best = dd; near = i; } });
        }
        lift = lift.map((v, i) => lerp(v, i === near ? 1 : 0, clamp(dt * 8, 0, 1)));

        const order = svcs.map((_, i) => i).sort((a, b) => (CELLS[a][0] + CELLS[a][1]) - (CELLS[b][0] + CELLS[b][1]));
        const fs = Math.round(clamp(h / 16, 9, 12));
        for (const i of order) {
            if (rise[i] <= 0) continue;
            const [ci, cj] = CELLS[i];
            const e = 0.42;
            const hb = tile * 0.95 * rise[i];
            const up = lift[i] * tile * 0.35;
            const col = i === 0 ? pal.hi : pal.c[i % 3];
            const pt = (a: number, b: number, z: number) => { const q = P(ci + a, cj + b); return [q.x, q.y - z - up] as [number, number]; };
            const face = (pts: [number, number][], fill: string) => {
                ctx.fillStyle = fill; ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill();
            };
            face([pt(-e, e, 0), pt(e, e, 0), pt(e, e, hb), pt(-e, e, hb)], alpha(col, 0.3 * rise[i]));
            face([pt(e, -e, 0), pt(e, e, 0), pt(e, e, hb), pt(e, -e, hb)], alpha(col, 0.5 * rise[i]));
            face([pt(-e, -e, hb), pt(e, -e, hb), pt(e, e, hb), pt(-e, e, hb)], alpha(col, 0.85 * rise[i]));
            // "frisos" de container no topo
            ctx.strokeStyle = alpha(pal.bg[0], 0.35 * rise[i]);
            ctx.lineWidth = 1;
            for (let k = -2; k <= 2; k++) { const [ax, ay] = pt(k * e * 0.35, -e, hb); const [bx, by] = pt(k * e * 0.35, e, hb); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
            if (rise[i] > 0.9 && h > 110) {
                const [lx, ly] = pt(0, 0, hb);
                ctx.font = `600 ${fs}px ${MONO}`;
                ctx.textBaseline = 'middle';
                const svc = svcs[i];
                pill(ctx, truncate(ctx, near === i && svc.port ? `${svc.name} :${svc.port}` : svc.name, tile * 3.2), lx, ly - tile * 0.55, fs * 0.9, alpha(pal.bg[0], 0.82), alpha(near === i ? pal.hi : pal.text, 0.95), 'center');
            }
        }

        // docker compose up
        if (wide) {
            const px = 16, lh = fs * 1.55, maxW = w * 0.36;
            ctx.font = `600 ${fs}px ${MONO}`;
            ctx.textBaseline = 'middle';
            const up = rise.filter((v) => v >= 1).length;
            ctx.fillStyle = alpha(pal.text, 0.9 * (1 - down));
            ctx.fillText(`[+] Running ${up}/${svcs.length}`, px, 20);
            ctx.font = `${fs}px ${MONO}`;
            svcs.forEach((s, i) => {
                if (rise[i] <= 0) return;
                const y = 20 + (i + 1) * lh;
                if (y > h - 10) return;
                const ok = rise[i] >= 1;
                ctx.fillStyle = alpha(ok ? GOOD : pal.hi, 0.9 * (1 - down));
                ctx.fillText(ok ? '✔' : '⠿', px, y);
                ctx.fillStyle = alpha(pal.text, 0.7 * (1 - down));
                ctx.fillText(truncate(ctx, `Container ${s.name}`, maxW - fs * 9), px + fs * 1.6, y);
                ctx.fillStyle = alpha(ok ? GOOD : pal.hi, 0.8 * (1 - down));
                ctx.textAlign = 'right';
                ctx.fillText(ok ? 'Started' : 'Starting', px + maxW, y);
                ctx.textAlign = 'left';
            });
        }
    };
}

/* ================================================================== IA */

// Atenção: os tokens do título e os pesos de atenção de uma "cabeça" sobre o token em foco.
export function attentionScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const tokens = d.title.replace(/[“”"«»]/g, '').split(/\s+/).filter(Boolean);
    const lines = materialLines(d);
    const W = tokens.map((_, i) => {
        const raw = tokens.map((t2, j) => (i === j ? 0.2 : rng() * 2 + (t2.length > 6 ? 1.2 : 0)));
        const ex = raw.map((v) => Math.exp(v * 1.6));
        const s = ex.reduce((a, b) => a + b, 0);
        return ex.map((v) => v / s);
    });
    const tick = clock(1);
    let fade = 0, cur = 0, prevF = 0;

    return (f) => {
        const { ctx, w, h, p, live, dt } = f;
        const c = tick(f);
        backdrop(f, lines, pal, 0.04);
        const fs = Math.round(clamp(h / 12, 10, 15));
        ctx.font = `500 ${fs}px ${SANS}`;
        ctx.textBaseline = 'middle';
        const gap = 6, padX = fs * 0.55;
        let toks = tokens.slice();
        const widths = () => toks.map((t2) => ctx.measureText(t2).width + padX * 2);
        while (toks.length > 2 && widths().reduce((a, b) => a + b + gap, -gap) > w - 28) toks = toks.slice(0, -1);
        const ws = widths();
        const total = ws.reduce((a, b) => a + b + gap, -gap);
        let x = (w - total) / 2;
        const cy = h * 0.78, chH = fs * 1.7;
        const chips = ws.map((cw) => { const r = { x, w: cw, cx: x + cw / 2 }; x += cw + gap; return r; });
        const n = chips.length;

        let focus = Math.floor(c / 1.7) % n;
        if (p.inside && live) {
            let best = 0;
            chips.forEach((ch, i) => { if (Math.abs(ch.cx - p.x * w) < Math.abs(chips[best].cx - p.x * w)) best = i; });
            focus = best;
        }
        if (focus !== cur) { prevF = cur; cur = focus; fade = 0; }
        fade = clamp(fade + dt * 3, 0, 1);

        const arcsFor = (q: number, k: number) => {
            if (k <= 0.01) return;
            const row = W[q];
            chips.forEach((ch, j) => {
                if (j === q) return;
                const wt = row[j] / Math.max(...row.slice(0, n));
                const a = chips[q];
                const dist = Math.abs(ch.cx - a.cx);
                const hh = Math.min(cy - chH / 2 - 10, 18 + dist * 0.45);
                const g = ctx.createLinearGradient(a.cx, 0, ch.cx, 0);
                g.addColorStop(0, alpha(pal.c[0], (0.12 + 0.75 * wt) * k));
                g.addColorStop(1, alpha(pal.c[1], (0.12 + 0.75 * wt) * k));
                ctx.strokeStyle = g;
                ctx.lineWidth = 0.6 + wt * 4.5;
                ctx.beginPath();
                ctx.moveTo(a.cx, cy - chH / 2);
                ctx.quadraticCurveTo((a.cx + ch.cx) / 2, cy - chH / 2 - hh * 2, ch.cx, cy - chH / 2);
                ctx.stroke();
                // sinal correndo do token de origem para o foco
                if (wt > 0.45) {
                    const s = (c * (0.6 + wt) + j * 0.37) % 1;
                    const mx = (a.cx + ch.cx) / 2, my = cy - chH / 2 - hh * 2;
                    const bx = (1 - s) * (1 - s) * ch.cx + 2 * (1 - s) * s * mx + s * s * a.cx;
                    const by = (1 - s) * (1 - s) * (cy - chH / 2) + 2 * (1 - s) * s * my + s * s * (cy - chH / 2);
                    ctx.fillStyle = alpha(pal.hi, 0.9 * k);
                    ctx.beginPath(); ctx.arc(bx, by, 2.4, 0, Math.PI * 2); ctx.fill();
                }
            });
        };
        arcsFor(prevF % n, 1 - fade);
        arcsFor(cur % n, fade);

        chips.forEach((ch, i) => {
            const isF = i === cur % n;
            const wt = W[cur % n][i] / Math.max(...W[cur % n].slice(0, n));
            ctx.fillStyle = isF ? alpha(pal.c[0], 0.9) : alpha(pal.bg[0], 0.8);
            ctx.strokeStyle = alpha(isF ? pal.c[0] : pal.c[1], isF ? 1 : 0.2 + wt * 0.7);
            ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.roundRect(ch.x, cy - chH / 2, ch.w, chH, 6); ctx.fill(); ctx.stroke();
            ctx.fillStyle = isF ? pal.bg[0] : alpha(pal.text, 0.55 + wt * 0.45);
            ctx.fillText(toks[i], ch.x + padX, cy + 1);
        });
        ctx.font = `${Math.round(fs * 0.75)}px ${MONO}`;
        ctx.fillStyle = alpha(pal.text, 0.5);
        ctx.fillText(`layer ${(Math.floor(c / 1.7 / n) % 12) + 1} · head ${(Math.floor(c / 1.7) % 8) + 1}`, 14, 14);
    };
}

// Embeddings: pontos se agrupam por k-means; uma consulta busca os vizinhos mais próximos.
export function embeddingScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const src = (d.headings.length >= 3 ? d.headings.map((s) => shortHeading(s)) : [...d.tags, ...d.headings]).filter(Boolean);
    const labels = (src.length ? src : ['dados', 'modelo', 'avaliação']).slice(0, 5);
    while (labels.length < 3) labels.push(['dados', 'modelo', 'avaliação'][labels.length]);
    const K = labels.length;
    const centers: { x: number; y: number }[] = [];
    for (let k = 0; k < K; k++) {
        let best = { x: 0, y: 0 }, bestD = -1;
        for (let tries = 0; tries < 30; tries++) {
            const c = { x: 0.1 + rng() * 0.8, y: 0.2 + rng() * 0.6 };
            const dmin = Math.min(9, ...centers.map((o) => Math.hypot((o.x - c.x) * 2, o.y - c.y)));
            if (dmin > bestD) { bestD = dmin; best = c; }
        }
        centers.push(best);
    }
    const gauss = () => Math.sqrt(-2 * Math.log(rng() + 1e-9)) * Math.cos(2 * Math.PI * rng());
    const pts = Array.from({ length: 130 }, (_, i) => { const k = i % K; return { x: centers[k].x + gauss() * 0.045, y: centers[k].y + gauss() * 0.08, ph: rng() * 6 }; });
    const lines = materialLines(d);
    const tick = clock(1);
    const T = 9;
    const starts = (cyc: number) => { const r = rngFrom(hash(d.key) + cyc); return centers.map(() => ({ x: 0.15 + r() * 0.7, y: 0.2 + r() * 0.6 })); };

    return (f) => {
        const { ctx, w, h, p, live } = f;
        const c = tick(f) + 2.1; // quadro parado já com os grupos convergidos
        backdrop(f, lines, pal, 0.035);
        const cyc = Math.floor(c / T), ph = (c % T) / T;
        const iter = Math.min(8, Math.floor(ph * 12));
        const s0 = starts(cyc);
        const conv = 1 - Math.pow(0.5, iter + clamp((ph * 12) % 1 * 1.5, 0, 1));
        const cent = centers.map((ce, k) => ({ x: lerp(s0[k].x, ce.x, conv) * w, y: lerp(s0[k].y, ce.y, conv) * h }));
        const n = w < 520 ? 80 : pts.length;
        const P = pts.slice(0, n).map((q) => ({ x: q.x * w + Math.sin(c * 0.5 + q.ph) * 2, y: q.y * h + Math.cos(c * 0.4 + q.ph) * 2 }));
        const owner = P.map((q) => { let b = 0; cent.forEach((ce, k) => { if (Math.hypot(ce.x - q.x, ce.y - q.y) < Math.hypot(cent[b].x - q.x, cent[b].y - q.y)) b = k; }); return b; });
        const col = (k: number) => [pal.c[0], pal.c[1], pal.c[2], pal.hi, pal.text][k % 5];

        P.forEach((q, i) => {
            ctx.fillStyle = alpha(col(owner[i]), 0.75);
            ctx.beginPath(); ctx.arc(q.x, q.y, 2.2, 0, Math.PI * 2); ctx.fill();
        });
        // consulta + top-k
        const qx = p.inside && live ? p.x * w : (0.5 + 0.38 * Math.sin(c * 0.35)) * w;
        const qy = p.inside && live ? p.y * h : (0.5 + 0.3 * Math.sin(c * 0.53 + 1)) * h;
        const nn = P.map((q, i) => ({ i, dd: Math.hypot(q.x - qx, q.y - qy) })).sort((a, b) => a.dd - b.dd).slice(0, 5);
        ctx.strokeStyle = alpha(pal.hi, 0.55);
        ctx.lineWidth = 1;
        for (const { i } of nn) { ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(P[i].x, P[i].y); ctx.stroke(); }
        ctx.fillStyle = pal.hi;
        ctx.beginPath(); ctx.moveTo(qx, qy - 6); ctx.lineTo(qx + 6, qy); ctx.lineTo(qx, qy + 6); ctx.lineTo(qx - 6, qy); ctx.closePath(); ctx.fill();
        const fs = Math.round(clamp(h / 16, 9, 12));
        ctx.font = `${fs}px ${MONO}`;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = alpha(pal.hi, 0.9);
        const sim = (1 - nn[0].dd / Math.max(w, h)).toFixed(2);
        ctx.fillText(`top-5 · cos ${sim}`, clamp(qx + 10, 8, w - fs * 9), clamp(qy - 12, 10, h - 10));

        // centróides + rótulos
        ctx.font = `500 ${fs}px ${SANS}`;
        cent.forEach((ce, k) => {
            ctx.strokeStyle = col(k);
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(ce.x - 5, ce.y - 5); ctx.lineTo(ce.x + 5, ce.y + 5); ctx.moveTo(ce.x + 5, ce.y - 5); ctx.lineTo(ce.x - 5, ce.y + 5); ctx.stroke();
            if (conv > 0.8 && h > 110) pill(ctx, truncate(ctx, labels[k], w / K - 20), ce.x, ce.y - 14, fs, alpha(pal.bg[0], 0.75 * conv), alpha(pal.text, conv), 'center');
        });
        ctx.font = `${Math.round(fs * 0.85)}px ${MONO}`;
        ctx.fillStyle = alpha(pal.text, 0.5);
        ctx.fillText(`k-means k=${K} · iter ${iter + 1}`, 14, 14);
    };
}

/* ================================================================== qualidade / observabilidade */

// Cobertura: o código do post sobe com a marcação de cobertura; o quality gate fecha a conta.
export function coverageScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const lines = materialLines(d);
    const cov = lines.map((l) => (/^\s*(#|\/\/|\*|--|$)/.test(l.t) ? 0 : rng() < 0.8 ? 1 : rng() < 0.35 ? 2 : 3)); // 0 neutro 1 coberta 2 parcial 3 descoberta
    const counted = cov.filter((v) => v > 0);
    const raw = counted.length ? (counted.filter((v) => v === 1).length + counted.filter((v) => v === 2).length * 0.5) / counted.length : 0.84;
    const target = clamp(raw, 0.62, 0.94); // nunca 100%: sobra sempre algo descoberto
    const tests = 18 + Math.floor(rng() * 60);
    const tick = clock(2.5);
    const T = 9;

    return (f) => {
        const { ctx, w, h } = f;
        const c = tick(f) + 2.6; // quadro parado (t=4.2) cai em ~75% do ciclo, com o quality gate visível
        const wide = w > 520;
        const ph = (c % T) / T;
        const lh = clamp(h / 10, 13, 22);
        const fs = Math.round(lh * 0.62);
        const codeW = wide ? w * 0.6 : w - h * 0.62 - 20;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, codeW, h); ctx.clip();
        ctx.font = `${fs}px ${MONO}`;
        ctx.textBaseline = 'middle';
        const off = (c * lh * 0.6) % Math.max(1, lines.length * lh);
        const first = Math.floor(off / lh);
        for (let i = 0; i < Math.ceil(h / lh) + 2; i++) {
            const idx = (first + i) % lines.length;
            const y = i * lh - (off % lh) + lh / 2;
            const shown = clamp((h - y) / (h * 0.35), 0, 1); // ganha cor ao subir
            const st = cov[idx];
            const col = st === 1 ? GOOD : st === 2 ? pal.hi : st === 3 ? pal.bad : pal.dim;
            if (st) {
                ctx.fillStyle = alpha(col, 0.1 * shown);
                ctx.fillRect(0, y - lh / 2, codeW, lh);
                ctx.fillStyle = alpha(col, 0.9 * shown);
                ctx.fillRect(fs * 2.6, y - lh / 2 + 1, 3, lh - 2);
                ctx.textAlign = 'right';
                ctx.fillStyle = alpha(col, 0.6 * shown);
                ctx.fillText(st === 3 ? '0' : `${(idx * 7) % 23 + 1}`, fs * 2.1, y);
                ctx.textAlign = 'left';
            }
            drawCodeLine(ctx, lines[idx].t, fs * 3.4, y, pal, 0.35 + 0.45 * shown, codeW - fs * 4);
        }
        ctx.restore();

        // anel de cobertura
        const R = wide ? Math.min(h * 0.32, w * 0.075) : h * 0.28;
        const cx = wide ? w * 0.6 + R + 26 : w - R - 14, cy = h * 0.5;
        const prog = ease(clamp(ph / 0.55, 0, 1));
        const val = target * prog;
        ctx.lineWidth = Math.max(5, R * 0.16);
        ctx.strokeStyle = alpha(pal.c[0], 0.15);
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
        const ok = target >= 0.8;
        ctx.strokeStyle = val >= 0.8 ? GOOD : val >= 0.6 ? pal.hi : pal.bad;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * val); ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.round(R * 0.42)}px ${MONO}`;
        ctx.fillStyle = pal.text;
        ctx.fillText(`${(val * 100).toFixed(1)}%`, cx, cy);
        ctx.font = `${Math.round(R * 0.2)}px ${MONO}`;
        ctx.fillStyle = alpha(pal.text, 0.55);
        if (R > 30) ctx.fillText('coverage', cx, cy + R * 0.38);
        ctx.textAlign = 'left';

        if (wide) {
            const tx = cx + R + 22, mw = w - tx - 12;
            const qfs = Math.round(clamp(h / 15, 9, 13));
            ctx.font = `600 ${qfs}px ${MONO}`;
            ctx.fillStyle = alpha(pal.text, 0.8);
            ctx.fillText(truncate(ctx, 'Quality Gate', mw), tx, cy - qfs * 1.9);
            const gateIn = clamp((ph - 0.58) * 8, 0, 1);
            ctx.globalAlpha = 0.25 + 0.75 * gateIn;
            const g = gateIn > 0 ? (ok ? ['✓ Passed', GOOD] : ['✕ Failed', pal.bad]) : ['… analisando', pal.hi];
            pill(ctx, truncate(ctx, g[0], mw - qfs), tx, cy, qfs, alpha(g[1], 0.2), g[1]);
            ctx.globalAlpha = 1;
            ctx.font = `${qfs}px ${MONO}`;
            ctx.fillStyle = alpha(GOOD, 0.85);
            ctx.fillText(truncate(ctx, `✓ ${Math.round(tests * prog)} tests`, mw), tx, cy + qfs * 1.9);
        }
    };
}

// Métricas: painéis tipo Grafana com séries que andam; o ponteiro vira um crosshair.
export function metricsScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const found = Array.from(new Set(d.code.flatMap((l) => l.t.match(/\b[a-z]+(?:_[a-z]+)*_(?:total|seconds|bytes|count|ratio|percent|ms)\b/g) ?? [])));
    const names = [...found, 'http_requests_total', 'latency_p95_ms', 'error_rate_percent'].slice(0, 3);
    const ph = Array.from({ length: 12 }, () => rng() * 10);
    const fr = Array.from({ length: 12 }, () => 0.3 + rng() * 1.5);
    const noise = (x: number, k: number) => 0.5 + 0.22 * Math.sin(x * fr[k] + ph[k]) + 0.14 * Math.sin(x * fr[k + 1] * 2.3 + ph[k + 1]) + 0.07 * Math.sin(x * 7.1 + ph[k + 2]);
    const lines = materialLines(d);

    return (f) => {
        const { ctx, w, h, t, p, live } = f;
        backdrop(f, lines, pal, 0.03);
        const wide = w > 520;
        const pad = 10, gap = 10;
        const fs = Math.round(clamp(h / 16, 9, 12));
        const panels = wide ? [0.52, 0.24, 0.24] : [0.62, 0.38];
        const avail = w - pad * 2 - gap * (panels.length - 1);
        let x = pad;
        const y = pad, ph2 = h - pad * 2;
        ctx.textBaseline = 'middle';
        panels.forEach((fr2, i) => {
            const pw = avail * fr2;
            ctx.fillStyle = alpha(pal.bg[0], 0.72);
            ctx.strokeStyle = alpha(pal.c[0], 0.18);
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.roundRect(x, y, pw, ph2, 6); ctx.fill(); ctx.stroke();
            const kind = wide ? i : i === 0 ? 0 : 2;
            ctx.font = `${fs}px ${MONO}`;
            ctx.fillStyle = alpha(pal.text, 0.6);
            ctx.fillText(truncate(ctx, names[kind] ?? names[0], pw - 16), x + 8, y + fs);
            const cx0 = x + 8, cx1 = x + pw - 8, cy0 = y + fs * 2.2, cy1 = y + ph2 - 8;
            if (kind === 0) {
                const thr = 0.78;
                const N = 80;
                let firing = false;
                for (const [k, col, lw] of [[0, pal.c[0], 1.6], [3, pal.c[2], 1.2]] as [number, string, number][]) {
                    ctx.strokeStyle = col; ctx.lineWidth = lw;
                    ctx.beginPath();
                    for (let s = 0; s <= N; s++) {
                        const v = clamp(noise(t * 0.6 + s * 0.08, k) * (k ? 0.75 : 1), 0, 1);
                        if (!k && s === N && v > thr) firing = true;
                        const X = lerp(cx0, cx1, s / N), Y = lerp(cy1, cy0, v);
                        s ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
                    }
                    ctx.stroke();
                }
                ctx.setLineDash([4, 4]);
                ctx.strokeStyle = alpha(pal.bad, 0.6);
                const ty = lerp(cy1, cy0, thr);
                ctx.beginPath(); ctx.moveTo(cx0, ty); ctx.lineTo(cx1, ty); ctx.stroke();
                ctx.setLineDash([]);
                if (firing) { ctx.font = `600 ${fs}px ${MONO}`; pill(ctx, '● firing', cx1, y + fs, fs * 0.85, alpha(pal.bad, 0.22), pal.bad, 'right'); }
                if (p.inside && live && p.x * w > cx0 && p.x * w < cx1) {
                    const X = p.x * w, s = ((X - cx0) / (cx1 - cx0)) * N;
                    const v = clamp(noise(t * 0.6 + s * 0.08, 0), 0, 1);
                    ctx.strokeStyle = alpha(pal.hi, 0.6);
                    ctx.beginPath(); ctx.moveTo(X, cy0); ctx.lineTo(X, cy1); ctx.stroke();
                    ctx.font = `600 ${fs}px ${MONO}`;
                    pill(ctx, (v * 480).toFixed(0), X + 6, lerp(cy1, cy0, v), fs * 0.85, alpha(pal.bg[0], 0.9), pal.hi);
                }
            } else if (kind === 1) {
                const B = 12, bw = (cx1 - cx0) / B;
                for (let b = 0; b < B; b++) {
                    const v = clamp(noise(Math.floor(t * 1.2) * 0.4 + b * 0.5, 6), 0.05, 1);
                    ctx.fillStyle = alpha(b === B - 1 ? pal.hi : pal.c[1], 0.75);
                    ctx.fillRect(cx0 + b * bw + 1, lerp(cy1, cy0, v), bw - 3, (cy1 - cy0) * v);
                }
            } else {
                const v = noise(t * 0.6 + 6.4, 0);
                ctx.font = `700 ${Math.round(clamp(ph2 * 0.26, 14, 40))}px ${MONO}`;
                ctx.fillStyle = v > 0.78 ? pal.bad : GOOD;
                ctx.fillText(`${(99.98 - v * 0.4).toFixed(2)}%`, cx0, lerp(cy0, cy1, 0.32));
                ctx.strokeStyle = alpha(pal.c[2], 0.7);
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                for (let s = 0; s <= 30; s++) { const X = lerp(cx0, cx1, s / 30), Y = lerp(cy1, lerp(cy0, cy1, 0.55), noise(t * 0.6 + s * 0.2, 3)); s ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
                ctx.stroke();
            }
            x += pw + gap;
        });
    };
}

/* ================================================================== cloud */

type Res = { id: string; layer: number };

function resourcesOf(d: CoverData): Res[] {
    const out: Res[] = [];
    const layerOf = (s: string) => (/^aws_kms|iam|role|policy|bucket|vpc|subnet|secret|kms|vault|table|dynamo|network/i.test(s) ? 0 : /api|gateway|route|output|dns|cdn|alb|lb|cloudfront/i.test(s) ? 2 : 1);
    d.code.forEach((l, i) => {
        const tf = l.t.match(/^\s*(resource|data)\s+"([\w-]+)"\s+"([\w-]+)"/);
        const mod = l.t.match(/^\s*module\s+"([\w-]+)"/);
        const cfn = l.t.match(/^\s*Type:\s*["']?(AWS::[\w:]+)/);
        let id = '';
        if (tf) id = `${tf[1] === 'data' ? 'data.' : ''}${tf[2]}.${tf[3]}`;
        else if (mod) id = `module.${mod[1]}`;
        else if (cfn) {
            const logical = d.code.slice(0, i).reverse().map((x) => x.t.match(/^\s{2}(\w+):\s*$/)?.[1]).find(Boolean);
            id = `${logical ?? 'Resource'} (${cfn[1].replace(/^AWS::/, '')})`;
        }
        const tfvar = l.t.match(/TF_VAR_(\w+)|^\s*variable\s+"([\w-]+)"/);
        const cli = l.t.match(/^\s*aws\s+([\w-]+)\s+([\w-]+)/);
        if (!id && tfvar) id = `var.${tfvar[1] ?? tfvar[2]}`;
        if (!id && cli) id = cli[1] === 'kms' ? (cli[2] === 'decrypt' ? 'data.aws_kms_secrets.app' : 'aws_kms_ciphertext.app') : `aws_${cli[1].replace(/-/g, '_')}.${cli[2].replace(/-/g, '_')}`;
        if (id && !out.some((r) => r.id === id)) out.push({ id, layer: id.startsWith('var.') ? 0 : id.startsWith('data.') ? 2 : layerOf(id) });
    });
    if (out.length < 3) {
        const fb = ['aws_iam_role.lambda', 'aws_s3_bucket.artifacts', 'aws_lambda_function.api', 'aws_dynamodb_table.items', 'aws_apigatewayv2_api.http'];
        for (const id of fb) if (out.length < (out.length ? 3 : 5) && !out.some((r) => r.id === id)) out.push({ id, layer: layerOf(id) });
    }
    return out.slice(0, 7);
}

// Plan/apply: os recursos do IaC do post são criados em ordem de dependência.
export function planScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const all = resourcesOf(d);
    const lines = materialLines(d);
    const tick = clock(2);
    type Step = { r: Res; start: number; end: number };
    let steps: Step[] = [];
    let cycStart = -1, cycEnd = 0, built = 0;

    return (f) => {
        const { ctx, w, h } = f;
        const c = tick(f);
        backdrop(f, lines, pal, 0.04);
        const wide = w > 520;
        const res = all.slice(0, wide ? 7 : 4);
        if (cycStart < 0 || c > cycEnd || built !== res.length) {
            built = res.length;
            cycStart = cycStart < 0 ? c - 2.6 : c;
            let at = cycStart + 1.2;
            steps = [];
            for (const L of [0, 1, 2]) {
                const group = res.filter((r) => r.layer === L);
                let end = at;
                for (const r of group) { const s = at + rng() * 0.3, e = s + 0.9 + rng() * 1.6; steps.push({ r, start: s, end: e }); end = Math.max(end, e); }
                at = end + 0.1;
            }
            cycEnd = at + 3;
        }
        const layers = [0, 1, 2].filter((L) => res.some((r) => r.layer === L));
        const x0 = wide ? w * 0.4 : 12, x1 = w - 12;
        const colW = (x1 - x0) / layers.length;
        const fs = Math.round(clamp(h / 16, 9, 12));
        const maxRows = Math.max(...layers.map((L) => res.filter((r) => r.layer === L).length));
        const bh = clamp((h - 20) / maxRows - 8, 18, 30);
        const bw = colW - 22;
        const pos = new Map<Res, { x: number; y: number }>();
        layers.forEach((L, li) => {
            const group = res.filter((r) => r.layer === L);
            const totalH = group.length * (bh + 8) - 8;
            group.forEach((r, k) => pos.set(r, { x: x0 + li * colW, y: (h - totalH) / 2 + k * (bh + 8) }));
        });
        ctx.strokeStyle = alpha(pal.c[0], 0.3);
        ctx.lineWidth = 1.2;
        for (const r of res) for (const q of res) if (q.layer === r.layer + 1 || (q.layer === r.layer + 2 && !layers.includes(r.layer + 1))) {
            const a = pos.get(r)!, b = pos.get(q)!;
            ctx.beginPath(); ctx.moveTo(a.x + bw, a.y + bh / 2); ctx.bezierCurveTo(a.x + bw + 16, a.y + bh / 2, b.x - 16, b.y + bh / 2, b.x, b.y + bh / 2); ctx.stroke();
        }
        ctx.textBaseline = 'middle';
        const log: string[] = [];
        for (const s of steps) {
            if (!pos.has(s.r)) continue;
            const { x, y } = pos.get(s.r)!;
            const st = c < s.start ? 'plan' : c < s.end ? 'creating' : 'done';
            const col = st === 'done' ? GOOD : st === 'creating' ? pal.hi : pal.c[2];
            ctx.fillStyle = alpha(pal.bg[0], 0.85);
            ctx.strokeStyle = alpha(col, st === 'plan' ? 0.55 : 0.9);
            ctx.lineWidth = 1.2;
            if (st === 'plan') ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 5); ctx.fill(); ctx.stroke();
            ctx.setLineDash([]);
            if (st === 'creating') { ctx.fillStyle = alpha(col, 0.18); ctx.fillRect(x + 1, y + 1, (bw - 2) * clamp((c - s.start) / (s.end - s.start), 0, 1), bh - 2); }
            ctx.font = `${fs}px ${MONO}`;
            ctx.fillStyle = col;
            ctx.fillText(st === 'done' ? '✓' : '+', x + 7, y + bh / 2);
            ctx.fillStyle = alpha(pal.text, st === 'plan' ? 0.6 : 0.95);
            ctx.fillText(truncate(ctx, s.r.id, bw - fs * 2.2), x + fs * 1.6, y + bh / 2);
            if (c >= s.start) log.push(c < s.end ? `${s.r.id}: Creating... [${Math.floor(c - s.start)}s]` : `${s.r.id}: Creation complete after ${Math.max(1, Math.round(s.end - s.start))}s`);
        }
        if (wide) {
            const px = 16, mw = x0 - px - 16, lh = fs * 1.5;
            ctx.font = `600 ${fs}px ${MONO}`;
            const done = steps.every((s) => c >= s.end);
            ctx.fillStyle = alpha(done ? GOOD : pal.hi, 0.95);
            ctx.fillText(truncate(ctx, done ? `Apply complete! Resources: ${res.length} added, 0 changed, 0 destroyed.` : c < cycStart + 1.2 ? `Plan: ${res.length} to add, 0 to change, 0 to destroy.` : '$ terraform apply -auto-approve', mw), px, 18);
            ctx.font = `${fs}px ${MONO}`;
            const rows = Math.max(1, Math.floor((h - 30) / lh));
            log.slice(-rows).forEach((s, i) => {
                ctx.fillStyle = alpha(/complete/.test(s) ? pal.text : pal.hi, /complete/.test(s) ? 0.55 : 0.9);
                ctx.fillText(truncate(ctx, s, mw), px, 18 + (i + 1) * lh);
            });
        }
    };
}

function serverlessParts(d: CoverData) {
    const fns: string[] = [], events: string[] = [], sinks: string[] = [];
    d.code.forEach((l, i) => {
        if (/Type:\s*AWS::Serverless::Function|aws_lambda_function/.test(l.t)) {
            const name = d.code.slice(0, i + 1).reverse().map((x) => x.t.match(/^\s{2}(\w+):\s*$/)?.[1] ?? x.t.match(/aws_lambda_function"\s+"([\w-]+)"/)?.[1]).find(Boolean);
            if (name && !fns.includes(name)) fns.push(name);
        }
        const path = l.t.match(/Path:\s*["']?(\/[\w/{}-]*)/);
        if (path) {
            const method = d.code.slice(i, i + 3).map((x) => x.t.match(/Method:\s*(\w+)/)?.[1]).find(Boolean) ?? 'get';
            events.push(`${method.toUpperCase()} ${path[1]}`);
        }
        for (const s of ['DynamoDB', 'S3', 'SQS', 'SNS', 'EventBridge', 'CloudWatch']) if (new RegExp(s, 'i').test(l.t) && !sinks.includes(s)) sinks.push(s);
    });
    if (!fns.length) fns.push('HelloWorldFunction');
    if (!events.length) events.push('GET /hello', 'S3 put', 'SQS msg');
    if (!events.some((e) => !/^(GET|POST|PUT|DELETE)/.test(e)) && events.length < 3) events.push('schedule(5m)');
    for (const s of ['DynamoDB', 'CloudWatch']) if (sinks.length < 2 && !sinks.includes(s)) sinks.push(s);
    return { fns: fns.slice(0, 3), events: events.slice(0, 3), sinks: sinks.slice(0, 3) };
}

// Serverless: eventos chegam, a função escala (com cold start) e grava nos destinos.
export function invocationsScene(d: CoverData, pal: Palette, rng: () => number): Scene {
    const { fns, events, sinks } = serverlessParts(d);
    const lines = materialLines(d);
    type Req = { src: number; fn: number; sink: number; t0: number; cold: boolean };
    let reqs: Req[] = [];
    const lastUse = fns.map(() => -99);
    let count = 1200 + Math.floor(rng() * 4000);
    let nextSpawn = 0;
    const tick = clock(1);

    return (f) => {
        const { ctx, w, h, p, live } = f;
        const c = tick(f);
        backdrop(f, lines, pal, 0.04);
        const wide = w > 520;
        const fs = Math.round(clamp(h / 16, 9, 12));
        const colX = wide ? [w * 0.14, w * 0.52, w * 0.86] : [w * 0.17, w * 0.52, w * 0.85];
        const top = 34;
        const yAt = (k: number, n: number) => top + ((h - top - 10) * (k + 0.5)) / n;
        const src = events.map((_, k) => ({ x: colX[0], y: yAt(k, events.length) }));
        const fnP = fns.map((_, k) => ({ x: colX[1], y: yAt(k, fns.length) }));
        const sk = sinks.map((_, k) => ({ x: colX[2], y: yAt(k, sinks.length) }));

        const rate = p.inside && live ? 0.08 + (1 - p.x) * 0.35 : 0.35;
        while (c > nextSpawn) {
            const fn = Math.floor(rng() * fns.length);
            const cold = c - lastUse[fn] > 4;
            lastUse[fn] = c;
            reqs.push({ src: Math.floor(rng() * events.length), fn, sink: Math.floor(rng() * sinks.length), t0: nextSpawn, cold });
            nextSpawn += rate * (0.5 + rng());
            count++;
        }
        const DUR = 2.2;
        reqs = reqs.filter((r) => c - r.t0 < DUR + (r.cold ? 0.7 : 0));

        ctx.strokeStyle = alpha(pal.c[0], 0.14);
        ctx.lineWidth = 1;
        for (const a of src) for (const b of fnP) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.bezierCurveTo((a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y, b.x, b.y); ctx.stroke(); }
        for (const a of fnP) for (const b of sk) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.bezierCurveTo((a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y, b.x, b.y); ctx.stroke(); }

        const bez = (a: { x: number; y: number }, b: { x: number; y: number }, s: number) => {
            const mx = (a.x + b.x) / 2, k = ease(s);
            const u = 1 - k;
            return { x: u * u * u * a.x + 3 * u * u * k * mx + 3 * u * k * k * mx + k * k * k * b.x, y: u * u * u * a.y + 3 * u * u * k * a.y + 3 * u * k * k * b.y + k * k * k * b.y };
        };
        const active = fns.map(() => 0), coldNow = fns.map(() => false);
        for (const r of reqs) {
            const e = c - r.t0;
            const wait = r.cold ? 0.7 : 0;
            let pt: { x: number; y: number };
            if (e < 0.8) pt = bez(src[r.src], fnP[r.fn], e / 0.8);
            else if (e < 1.2 + wait) { pt = fnP[r.fn]; active[r.fn]++; if (r.cold && e < 0.8 + wait) coldNow[r.fn] = true; }
            else pt = bez(fnP[r.fn], sk[r.sink], (e - 1.2 - wait) / 1);
            ctx.fillStyle = alpha(r.cold ? pal.c[2] : pal.hi, 0.25);
            ctx.beginPath(); ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = r.cold ? pal.c[2] : pal.hi;
            ctx.beginPath(); ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2); ctx.fill();
        }

        ctx.textBaseline = 'middle';
        ctx.font = `${fs}px ${MONO}`;
        const colW = wide ? w * 0.22 : w * 0.3;
        events.forEach((e, k) => pill(ctx, truncate(ctx, e, colW), src[k].x, src[k].y, fs, alpha(pal.bg[0], 0.85), alpha(pal.text, 0.9), 'center'));
        sinks.forEach((s, k) => pill(ctx, truncate(ctx, s, colW), sk[k].x, sk[k].y, fs, alpha(pal.bg[0], 0.85), alpha(pal.c[1], 0.95), 'center'));
        fns.forEach((fn, k) => {
            const { x, y } = fnP[k];
            const bh = clamp((h - top - 10) / fns.length - 8, 18, 34);
            ctx.font = `600 ${fs}px ${MONO}`;
            const label = truncate(ctx, `λ ${fn}`, colW + 20);
            const bw = ctx.measureText(label).width + fs * 2 + (active[k] ? fs * 2 : 0);
            ctx.fillStyle = alpha(pal.bg[0], 0.9);
            ctx.strokeStyle = coldNow[k] ? pal.c[2] : alpha(pal.c[0], active[k] ? 1 : 0.6);
            ctx.lineWidth = active[k] ? 2 : 1.2;
            ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 6); ctx.fill(); ctx.stroke();
            ctx.fillStyle = pal.c[0];
            ctx.fillText(label, x - bw / 2 + fs, y);
            if (active[k]) { ctx.fillStyle = alpha(pal.hi, 0.9); ctx.textAlign = 'right'; ctx.fillText(`×${active[k]}`, x + bw / 2 - fs * 0.7, y); ctx.textAlign = 'left'; }
            if (coldNow[k]) { ctx.font = `${Math.round(fs * 0.85)}px ${MONO}`; ctx.fillStyle = pal.c[2]; ctx.textAlign = 'center'; ctx.fillText('cold start', x, y - bh / 2 - fs * 0.7); ctx.textAlign = 'left'; }
        });
        ctx.font = `${fs}px ${MONO}`;
        ctx.fillStyle = alpha(pal.text, 0.7);
        const conc = active.reduce((a, b) => a + b, 0);
        ctx.fillText(truncate(ctx, `invocations ${(count / 1000).toFixed(1)}k · concurrency ${conc} · p99 ${80 + Math.round(conc * 9)}ms`, w - 28), 14, 16);
    };
}
