/**
 * Capas vivas.
 *
 * Cada <canvas class="live-cover"> recebe em data-cover o material do próprio post
 * (código, seções, tags) e vira uma cena animada montada a partir desse conteúdo.
 * Cada tema tem várias cenas; a escolha é feita para que posts vizinhos do mesmo
 * tema não repitam a cena (ver assignScenes). `coverScene` no front matter força uma.
 *
 * Nos cards a cena fica parada e anima no hover (ou quando visível, em telas sem hover).
 * Na página do post anima enquanto está na tela. prefers-reduced-motion → quadro parado.
 */
import { CoverData, Palette, Pointer, Scene, classify, clamp, hash, norm, rngFrom } from './core';
import { securityScene, pipelineScene, orchestrationScene, containersScene, graphScene } from './scenes';
import {
    patchScene, radarScene, gitGraphScene, jobsScene, nodesScene, isoScene,
    attentionScene, embeddingScene, coverageScene, metricsScene, planScene, invocationsScene,
} from './extra';

type Make = (d: CoverData, pal: Palette, rng: () => number) => Scene;

/**
 * Cenas por id.
 *   key   casa com a pasta do post → a cena é a escolha óbvia (vale sempre)
 *   hint  casa com título/tags      → preferência, desde que não repita a do post anterior
 */
const SCENES: Record<string, { make: Make; key?: RegExp; hint?: RegExp }> = {
    scanner: { make: securityScene, key: /sast|semgrep|\benv\b/, hint: /\.env\b|sast|semgrep/ },
    patch: { make: patchScene, key: /reparo|patch|\bfix|remedia/, hint: /corrig|patch|remedia/ },
    radar: { make: radarScene, key: /vuln|scout|trivy|bench/, hint: /vulnerab|\bscan\b/ },
    stages: { make: pipelineScene },
    gitgraph: { make: gitGraphScene, key: /\btags?\b|branch|merge|gitops/, hint: /\btags?\b|branch|merge|gitops/ },
    jobs: { make: jobsScene, key: /pipeline|artifact|cache/, hint: /gitlab ci|artifacts|cache/ },
    pods: { make: orchestrationScene, key: /\bhpa\b|autoscal/, hint: /\bhpa\b|autoscal/ },
    nodes: { make: nodesScene, key: /evict|priorid|priority|runtime|kubelet|scheduler/, hint: /evict|priorid|priority|kubelet|scheduler/ },
    layers: { make: containersScene, key: /dockerfile/, hint: /dockerfile|receita/ },
    iso: { make: isoScene, key: /compose/, hint: /compose/ },
    network: { make: graphScene },
    attention: { make: attentionScene, key: /\bllm|review/, hint: /\bllm|code review|revisor/ },
    embedding: { make: embeddingScene, key: /\bpln\b|\bnlp\b|\bml\b|regress|previs/, hint: /regress|machine learning|\bpln\b|previs/ },
    coverage: { make: coverageScene, key: /coverage|sonar/, hint: /coverage|cobertura|sonar/ },
    metrics: { make: metricsScene, key: /observab|metric|monitor/, hint: /observab|metric|monitor|prometheus|grafana/ },
    plan: { make: planScene, key: /terraform|\biac\b/, hint: /terraform|\biac\b/ },
    invocations: { make: invocationsScene, key: /lambda|\bsam\b|serverless/, hint: /lambda|\bsam\b|serverless/ },
};

/** pool: rodízio automático do tema · extra: só entram quando o post casa (key/hint). */
const BY_FAMILY: Record<string, { pool: string[]; extra?: string[] }> = {
    security: { pool: ['scanner', 'patch', 'radar'], extra: ['attention'] },
    pipeline: { pool: ['stages', 'gitgraph', 'jobs'] },
    orchestration: { pool: ['pods', 'nodes'] },
    containers: { pool: ['layers', 'iso'], extra: ['radar'] },
    graph: { pool: ['network', 'attention', 'embedding'] },
    observability: { pool: ['coverage', 'metrics', 'network'] },
    cloud: { pool: ['plan', 'invocations', 'network'] },
};

type IndexEntry = { key: string; title: string; tags: string[]; categories: string[]; scene?: string };

/**
 * Percorre todos os posts em ordem cronológica (o índice vem do Hugo) e escolhe,
 * por tema: a cena forçada no front matter; senão a que "encaixa" no assunto
 * (pela pasta, sempre; pelo título/tags, se não repetir a anterior);
 * senão a menos usada até ali, evitando repetir a do post anterior do mesmo tema.
 * Olha só dois posts adiante (para não ocupar a cena óbvia deles), então um post
 * novo pode mudar no máximo a capa automática dos dois anteriores do mesmo tema.
 */
let assigned: Map<string, string> | null = null;
function assignScenes() {
    if (assigned) return assigned;
    assigned = new Map();
    let index: IndexEntry[] = [];
    try {
        index = JSON.parse(document.getElementById('live-cover-index')?.textContent || '[]');
    } catch { /* sem índice: cai no hash */ }
    const fams = index.map((e) => classify({ ...e, tags: e.tags ?? [], categories: e.categories ?? [], code: [], headings: [] } as CoverData).id);
    const keyOf = (i: number) => norm(index[i].key.replace(/[-_]/g, ' '));
    const famOpts = (fam: string) => BY_FAMILY[fam] ?? BY_FAMILY.graph;
    const strong = (i: number) => {
        const { pool, extra = [] } = famOpts(fams[i]);
        const e = index[i];
        if (e.scene && SCENES[e.scene]) return e.scene;
        return [...pool, ...extra].find((s) => SCENES[s].key?.test(keyOf(i)));
    };
    const used: Record<string, Record<string, number>> = {};
    const prev: Record<string, string> = {};
    index.forEach((e, i) => {
        const fam = fams[i];
        const { pool, extra = [] } = famOpts(fam);
        const u = (used[fam] ??= {});
        const text = norm(`${e.title} ${(e.tags ?? []).join(' ')}`);
        // cenas que os próximos dois posts do tema vão ocupar com certeza
        const ahead = new Set<string>();
        for (let j = i + 1; j < index.length && ahead.size < 2; j++) if (fams[j] === fam) { const s = strong(j); ahead.add(s ?? '·' + j); }
        let pick = strong(i) ?? [...pool, ...extra].find((s) => SCENES[s].hint?.test(text) && s !== prev[fam] && !ahead.has(s));
        if (!pick) {
            const free = pool.filter((s) => s !== prev[fam] && !ahead.has(s));
            const cand = free.length ? free : pool.filter((s) => s !== prev[fam]).length ? pool.filter((s) => s !== prev[fam]) : pool;
            pick = cand.slice().sort((a, b) => (u[a] ?? 0) - (u[b] ?? 0))[0];
        }
        u[pick] = (u[pick] ?? 0) + 1;
        prev[fam] = pick;
        assigned!.set(e.key, pick);
    });
    return assigned;
}

function sceneFor(d: CoverData, famId: string) {
    if (d.scene && SCENES[d.scene]) return d.scene;
    const fromIndex = assignScenes().get(d.key);
    if (fromIndex) return fromIndex;
    const { pool } = BY_FAMILY[famId] ?? BY_FAMILY.graph;
    return pool[hash(d.key || d.title) % pool.length];
}

/* ------------------------------------------------------------------ motor */

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const canHover = window.matchMedia('(hover: hover)');
const STILL_T = 4.2; // instante usado no quadro parado

class LiveCover {
    private ctx: CanvasRenderingContext2D;
    private scene: Scene;
    private pal: Palette;
    private w = 0;
    private h = 0;
    private t = STILL_T;
    private last = 0;
    private raf = 0;
    private visible = false;
    private hovered = false;
    private p: Pointer = { x: 0.5, y: 0.5, inside: false };
    private readonly article: boolean;

    constructor(private canvas: HTMLCanvasElement, data: CoverData) {
        this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
        const fam = classify(data);
        this.pal = fam.pal;
        const id = sceneFor(data, fam.id);
        const rng = rngFrom(hash(data.key || data.title));
        this.scene = SCENES[id].make(data, this.pal, rng);
        this.article = !!canvas.closest('.main-article');
        canvas.dataset.family = fam.id;
        canvas.dataset.scene = id;

        const host = canvas.parentElement as HTMLElement;
        new ResizeObserver(() => this.resize()).observe(host);
        new IntersectionObserver(([e]) => {
            this.visible = e.isIntersecting && e.intersectionRatio >= (this.article || canHover.matches ? 0.01 : 0.6);
            this.update();
        }, { threshold: [0, 0.01, 0.6] }).observe(canvas);

        host.addEventListener('pointerenter', () => { this.hovered = true; this.p.inside = true; this.update(); });
        host.addEventListener('pointerleave', () => { this.hovered = false; this.p.inside = false; this.update(); });
        host.addEventListener('pointermove', (e) => {
            const r = canvas.getBoundingClientRect();
            this.p.x = clamp((e.clientX - r.left) / r.width, 0, 1);
            this.p.y = clamp((e.clientY - r.top) / r.height, 0, 1);
        });
        document.addEventListener('visibilitychange', () => this.update());
        reduceMotion.addEventListener?.('change', () => this.update());
        canvas.classList.add('is-ready');
    }

    private shouldRun() {
        if (reduceMotion.matches || document.hidden || !this.visible) return false;
        if (this.article) return true;
        return canHover.matches ? this.hovered : true;
    }

    private update() {
        const run = this.shouldRun();
        if (run && !this.raf) {
            this.last = performance.now();
            this.raf = requestAnimationFrame(this.loop);
        } else if (!run && this.raf) {
            cancelAnimationFrame(this.raf);
            this.raf = 0;
            this.draw(0, false);
        }
    }

    private loop = (now: number) => {
        const dt = Math.min((now - this.last) / 1000, 0.05);
        this.last = now;
        this.t += dt;
        this.draw(dt, true);
        this.raf = this.shouldRun() ? requestAnimationFrame(this.loop) : 0;
    };

    private resize() {
        const r = this.canvas.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.w = r.width;
        this.h = r.height;
        this.canvas.width = Math.round(r.width * dpr);
        this.canvas.height = Math.round(r.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!this.raf) {
            // aquece a cena até o instante do quadro parado, para ele já ter "vida"
            if (this.t === STILL_T) for (let tt = 0.1; tt < STILL_T; tt += 0.1) this.frame(tt, 0.1, false);
            this.draw(0, false);
        }
    }

    private frame(t: number, dt: number, live: boolean) {
        const { ctx, w, h, pal } = this;
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, pal.bg[0]);
        bg.addColorStop(1, pal.bg[1]);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        ctx.save();
        this.scene({ ctx, w, h, t, dt, p: this.p, live });
        ctx.restore();
        const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(0,0,0,0.45)');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, w, h);
    }

    private draw(dt: number, live: boolean) {
        if (!this.w) return;
        this.frame(this.t, dt, live);
    }
}

export default function setupLiveCovers() {
    document.querySelectorAll<HTMLCanvasElement>('canvas.live-cover:not(.is-ready)').forEach((canvas) => {
        try {
            const data = JSON.parse(canvas.dataset.cover || '{}') as CoverData;
            data.code ??= [];
            data.headings ??= [];
            data.tags ??= [];
            data.categories ??= [];
            new LiveCover(canvas, data);
        } catch (err) {
            console.warn('live-cover:', err);
        }
    });
}
