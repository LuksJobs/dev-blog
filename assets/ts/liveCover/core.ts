/** Base comum das capas vivas: tipos, utilidades, famílias e material do post. */

export type CodeLine = { t: string; l: string };
export type CoverData = {
    key: string;
    title: string;
    tags: string[];
    categories: string[];
    code: CodeLine[];
    headings: string[];
    scene?: string;
};
export type Palette = { bg: [string, string]; c: [string, string, string]; hi: string; text: string; dim: string; bad: string };
export type Pointer = { x: number; y: number; inside: boolean };
export type Frame = { ctx: CanvasRenderingContext2D; w: number; h: number; t: number; dt: number; p: Pointer; live: boolean };
export type Scene = (f: Frame) => void;

/* ------------------------------------------------------------------ utilidades */

export function hash(str: string) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    // finalizador (murmur3) para espalhar bem chaves parecidas
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
}

export function rngFrom(seed: number) {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
export const SANS = '"Inter", system-ui, sans-serif';

export function alpha(hex: string, a: number) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function truncate(ctx: CanvasRenderingContext2D, text: string, max: number) {
    if (ctx.measureText(text).width <= max) return text;
    let s = text;
    while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1);
    return s + '…';
}

export const norm = (s: string) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/* ------------------------------------------------------------------ famílias */

export const FAMILIES: { id: string; kw: string[]; pal: Palette }[] = [
    {
        id: 'security',
        kw: ['seguranca', 'security', 'devsecops', 'sast', 'dast', 'sca', 'semgrep', 'vulnerabilidade', 'vulnerabilidades', 'vuln', 'cve', 'secrets', 'secret', 'segredos', 'vault', 'owasp', 'trivy', 'scout', 'env'],
        pal: { bg: ['#0f0609', '#1f0a12'], c: ['#ff4d6d', '#ff8a5b', '#f4a3b4'], hi: '#ffd166', text: '#e9c6cf', dim: '#6b3a47', bad: '#ff3355' },
    },
    {
        id: 'graph',
        kw: ['ia', 'ai', 'llm', 'llms', 'agentes', 'agente', 'pln', 'nlp', 'machine learning', 'ml', 'previsao', 'modelo', 'modelos', 'code-review'],
        pal: { bg: ['#0b0716', '#1a0f33'], c: ['#a78bfa', '#f472b6', '#60a5fa'], hi: '#fde68a', text: '#ddd6fe', dim: '#4c3d73', bad: '#f472b6' },
    },
    {
        id: 'orchestration',
        kw: ['kubernetes', 'k8s', 'hpa', 'pod', 'pods', 'cluster', 'kubelet', 'evicted', 'runtime', 'cri', 'autoscaling', 'helm', 'scheduler'],
        pal: { bg: ['#050a18', '#0c1a3a'], c: ['#3b82f6', '#6366f1', '#22d3ee'], hi: '#e0f2fe', text: '#bfdbfe', dim: '#22345e', bad: '#f87171' },
    },
    {
        id: 'containers',
        kw: ['docker', 'container', 'containers', 'dockerfile', 'compose', 'docker-compose', 'imagem', 'imagens', 'podman'],
        pal: { bg: ['#031114', '#07242a'], c: ['#14b8a6', '#06b6d4', '#0ea5e9'], hi: '#fef08a', text: '#ccfbf1', dim: '#1d4a50', bad: '#fb7185' },
    },
    {
        id: 'pipeline',
        kw: ['pipeline', 'pipelines', 'cicd', 'ci', 'cd', 'gitlab', 'github', 'azure devops', 'azure', 'devops', 'gitops', 'harness', 'deploy', 'artifacts', 'cache', 'git', 'commit', 'runner'],
        pal: { bg: ['#04110a', '#0a2617'], c: ['#34d399', '#a3e635', '#2dd4bf'], hi: '#fef9c3', text: '#d1fae5', dim: '#1f4a35', bad: '#fb7185' },
    },
    {
        id: 'observability',
        kw: ['observabilidade', 'observability', 'metricas', 'metrics', 'monitoramento', 'monitoring', 'sonar', 'sonarqube', 'coverage', 'testes', 'qualidade', 'prometheus', 'grafana', 'logs'],
        pal: { bg: ['#0f0e05', '#221f0a'], c: ['#facc15', '#2dd4bf', '#fb923c'], hi: '#fffbeb', text: '#fef3c7', dim: '#4a4318', bad: '#f87171' },
    },
    {
        id: 'cloud',
        kw: ['aws', 'aws sam', 'sam', 'serverless', 'lambda', 'cloud', 'cloud native', 'cloud-native', 'cloudnative', 'terraform', 'iac'],
        pal: { bg: ['#120b04', '#271705'], c: ['#ff9900', '#f59e0b', '#38bdf8'], hi: '#fff1d6', text: '#fde7c2', dim: '#55391a', bad: '#f87171' },
    },
];

export function termMatches(term: string, kw: string) {
    if (term === kw) return true;
    if (kw.includes(' ')) return term.includes(kw);
    return term.split(/[^a-z0-9-]+/).includes(kw) || term.split(/[^a-z0-9]+/).includes(kw);
}

export function classify(d: CoverData) {
    const terms: [string, number][] = [
        ...d.categories.map((t) => [norm(t), 3] as [string, number]),
        ...d.tags.map((t) => [norm(t), 2] as [string, number]),
        [norm(d.title), 1],
    ];
    const scored = FAMILIES.map((f) => ({
        f,
        s: terms.reduce((acc, [term, w]) => acc + (f.kw.some((k) => termMatches(term, k)) ? w : 0), 0),
    }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s);
    return scored[0]?.f ?? FAMILIES[1];
}

/* ------------------------------------------------------------------ código com cor */

export const DOCKER_INSTR = /^\s*(FROM|RUN|COPY|ADD|WORKDIR|ENV|EXPOSE|CMD|ENTRYPOINT|ARG|USER|HEALTHCHECK|VOLUME|LABEL)\b/i;

export function drawCodeLine(ctx: CanvasRenderingContext2D, line: string, x: number, y: number, pal: Palette, a: number, maxW: number) {
    if (/^\s*(#|\/\/|--)/.test(line) && !DOCKER_INSTR.test(line)) {
        ctx.fillStyle = alpha(pal.dim, a * 1.6);
        ctx.fillText(truncate(ctx, line, maxW), x, y);
        return;
    }
    const segs: [string, string][] = [];
    let rest = line;
    const instr = rest.match(DOCKER_INSTR);
    const key = rest.match(/^(\s*-?\s*)([\w.\-\/"']+)(:)(?=\s|$)/);
    if (instr) {
        segs.push([instr[0], pal.hi]);
        rest = rest.slice(instr[0].length);
    } else if (key) {
        segs.push([key[1], pal.text], [key[2], pal.c[0]], [key[3], pal.text]);
        rest = rest.slice(key[0].length);
    }
    for (const part of rest.split(/("[^"]*"|'[^']*'|\$\{?\w+\}?)/)) {
        if (!part) continue;
        segs.push([part, /^["'$]/.test(part) ? pal.c[1] : pal.text]);
    }
    let cx = x;
    for (const [s, col] of segs) {
        if (cx - x > maxW) break;
        ctx.fillStyle = alpha(col, a);
        ctx.fillText(s, cx, y);
        cx += ctx.measureText(s).width;
    }
}

/** Linhas do post para usar como textura/cena; posts sem código usam as seções. */
export function materialLines(d: CoverData): CodeLine[] {
    if (d.code.length >= 4) return d.code;
    const extra = d.headings.map((h) => ({ t: `## ${h}`, l: 'md' }));
    const fromTitle = [{ t: `# ${d.title}`, l: 'md' }];
    return [...fromTitle, ...extra, ...d.code];
}

export function backdrop(f: Frame, lines: CodeLine[], pal: Palette, a = 0.07) {
    const { ctx, w, h, t } = f;
    if (!lines.length) return;
    const lh = clamp(h / 12, 12, 18);
    ctx.font = `${Math.round(lh * 0.7)}px ${MONO}`;
    ctx.textBaseline = 'middle';
    const off = (t * lh * 0.35) % (lines.length * lh);
    const n = Math.ceil(h / lh) + 2;
    const first = Math.floor(off / lh);
    for (let i = 0; i < n; i++) {
        const line = lines[(first + i) % lines.length];
        drawCodeLine(ctx, line.t, 14, i * lh - (off % lh), pal, a, w - 28);
    }
}

// Segurança: o código do post com um scanner; linhas de risco reais são sinalizadas.
export const RISKS: [RegExp, string][] = [
    [/(select|insert|update|delete)\b.*(\{|\+\s*\w|%s|\$\{)/i, 'sqli'],
    [/(password|passwd|pwd|secret|token|api[_-]?key|private[_-]?key|aws_secret|client_secret)\s*[:=]/i, 'secret'],
    [/\b(eval|exec|system|popen)\s*\(|child_process|shell\s*=\s*true/i, 'rce'],
    [/curl[^|]*\|\s*(ba)?sh|chmod\s+777|--privileged|user:\s*root|USER\s+root/i, 'hardening'],
    [/\.env\b|BEGIN (RSA|OPENSSH) PRIVATE/i, 'leak'],
    [/http:\/\//i, 'tls'],
];

// Pipeline: estágios do CI do próprio post; commits atravessam e às vezes falham.
export const NOT_JOBS = new Set(['variables', 'default', 'stages', 'include', 'workflow', 'image', 'services', 'before_script', 'after_script', 'cache', 'on', 'jobs', 'steps', 'trigger', 'pool', 'name', 'env', 'permissions', 'spec', 'pipeline', 'properties']);

export function pipelineStages(d: CoverData) {
    const out: string[] = [];
    const lines = d.code.map((l) => l.t);
    const si = lines.findIndex((l) => /^\s*stages\s*:\s*$/.test(l));
    if (si >= 0) {
        for (let i = si + 1; i < lines.length; i++) {
            const m = lines[i].match(/^\s*-\s*["']?([\w.-]+)/);
            if (!m) break;
            out.push(m[1]);
        }
    }
    if (out.length < 3) {
        for (const l of lines) {
            const m = l.match(/^(?:\s{0,2})([a-zA-Z][\w.-]*)\s*:\s*$/) ?? l.match(/^\s*-\s*(?:stage|job|name)\s*:\s*["']?([\w .-]+)/);
            if (m && !NOT_JOBS.has(m[1].toLowerCase()) && !out.includes(m[1])) out.push(m[1].trim());
        }
    }
    if (out.length < 3) {
        // seções viram estágios curtos: as duas primeiras palavras com conteúdo ("Variáveis de Ambiente" → "Variáveis Ambiente")
        const short = d.headings.map((h) => h.split(/[:—–?]/)[0].split(/\s+/).filter((w) => w.length > 3).slice(0, 2).join(' '));
        out.push(...short.filter((h) => h && !out.includes(h)));
    }
    const fallback = ['build', 'test', 'scan', 'deploy'];
    for (const s of fallback) if (out.length < 3) out.push(s);
    return out.slice(0, 6);
}
