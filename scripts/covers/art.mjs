// Arte generativa para as capas dos posts.
//
// Tudo é determinístico: a mesma chave (nome da pasta do post) gera sempre a
// mesma imagem. As tags, categorias e o título escolhem a "família" visual
// (paleta + motivo); a semente decide a composição dentro dela.

export const W = 1200;
export const H = 630;

// ---------------------------------------------------------------- utilidades

export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (const ch of str) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // finalizador (murmur3): sem ele, chaves parecidas ("kubernetes-hpa" e
  // "kubernetes-evicted") geravam sementes próximas e capas quase iguais
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const between = (rng, lo, hi) => lo + rng() * (hi - lo);
const int = (rng, lo, hi) => Math.floor(between(rng, lo, hi + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    clamp(Math.round(c * factor), 0, 255),
  );
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

// Mistura duas cores hex (t = 0 → a, t = 1 → b).
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = [16, 8, 0].map((sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

// Campo suave em ~[-1, 1], usado para dar "massa" orgânica aos motivos.
function makeField(rng, fmin = 0.003, fmax = 0.011) {
  const waves = Array.from({ length: 3 }, () => ({
    fx: between(rng, fmin, fmax),
    fy: between(rng, fmin, fmax),
    px: rng() * Math.PI * 2,
    py: rng() * Math.PI * 2,
  }));
  return (x, y) =>
    clamp(
      waves.reduce((s, w) => s + Math.sin(x * w.fx + w.px) * Math.sin(y * w.fy + w.py), 0) / 1.6,
      -1,
      1,
    );
}

// ------------------------------------------------------------------ motivos

// Orquestração: grade hexagonal, células "ativas" como pods num cluster.
function hexgrid(rng, p) {
  const r = between(rng, 30, 46);
  const w = Math.sqrt(3) * r;
  const h = 1.5 * r;
  const field = makeField(rng);
  const threshold = between(rng, 0.15, 0.35);
  const pts = (cx, cy, rr) =>
    Array.from({ length: 6 }, (_, k) => {
      const a = ((-90 + 60 * k) * Math.PI) / 180;
      return `${r1(cx + rr * Math.cos(a))},${r1(cy + rr * Math.sin(a))}`;
    }).join(' ');

  let out = '';
  for (let row = -1; row * h < H + r; row++) {
    for (let col = -1; col * w < W + w; col++) {
      const cx = col * w + (Math.abs(row) % 2 ? w / 2 : 0);
      const cy = row * h;
      const v = field(cx, cy);
      if (v > threshold) {
        const t = (v - threshold) / (1 - threshold);
        const c = p.colors[Math.min(p.colors.length - 1, Math.floor(t * p.colors.length))];
        out += `<polygon points="${pts(cx, cy, r * 0.88)}" fill="${c}" fill-opacity="${r2(0.12 + t * 0.7)}"/>`;
      } else {
        out += `<polygon points="${pts(cx, cy, r * 0.88)}" fill="none" stroke="${p.colors[0]}" stroke-opacity="${r2(0.06 + (v + 1) * 0.06)}" stroke-width="1.5"/>`;
      }
      if (v > threshold && rng() < 0.05) {
        out += `<polygon points="${pts(cx, cy, r * 0.5)}" fill="${p.hi}" fill-opacity="0.95"/>`;
        out += `<polygon points="${pts(cx, cy, r * 1.25)}" fill="none" stroke="${p.hi}" stroke-opacity="0.5" stroke-width="2"/>`;
      }
    }
  }
  return out;
}

// Containers: pilhas isométricas de camadas, como as camadas de uma imagem.
function layers(rng, p) {
  const s = between(rng, 24, 30);
  const g = int(rng, 3, 4);
  const cx = W * between(rng, 0.52, 0.68);
  const cy = H * 0.6;
  const iso = (x, y, z) => [cx + (x - y) * 0.866 * s, cy + (x + y) * 0.5 * s - z * s];
  const poly = (ptsArr, fill, extra = '') =>
    `<polygon points="${ptsArr.map((q) => iso(...q).map(r1).join(',')).join(' ')}" fill="${fill}" ${extra}/>`;

  let out = '';
  // grade do "chão"
  for (let i = -8; i <= 8; i++) {
    const a = iso(i * 1.5, -12, 0), b = iso(i * 1.5, 12, 0);
    const c = iso(-12, i * 1.5, 0), d = iso(12, i * 1.5, 0);
    out += `<path d="M${r1(a[0])},${r1(a[1])}L${r1(b[0])},${r1(b[1])}M${r1(c[0])},${r1(c[1])}L${r1(d[0])},${r1(d[1])}" stroke="${p.colors[0]}" stroke-opacity="0.07" stroke-width="1"/>`;
  }

  const boxes = [];
  const off = (g * 3) / 2;
  for (let i = 0; i < g; i++) {
    for (let j = 0; j < g; j++) {
      if (rng() < 0.2) continue;
      const levels = int(rng, 1, 6);
      for (let k = 0; k < levels; k++) {
        boxes.push({ x: i * 3 - off, y: j * 3 - off, z: k * 0.85, top: k === levels - 1, k });
      }
    }
  }
  boxes.sort((a, b) => a.x + a.y - (b.x + b.y) || a.z - b.z);
  const hiIndex = Math.floor(rng() * boxes.length);
  boxes.forEach((b, idx) => {
    const { x, y, z } = b;
    const wd = 2.4, hh = 0.6;
    const base = idx === hiIndex ? p.hi : p.colors[(b.k + int(rng, 0, 1)) % p.colors.length];
    out += poly([[x + wd, y, z], [x + wd, y + wd, z], [x + wd, y + wd, z + hh], [x + wd, y, z + hh]], shade(base, 0.55));
    out += poly([[x, y + wd, z], [x + wd, y + wd, z], [x + wd, y + wd, z + hh], [x, y + wd, z + hh]], shade(base, 0.38));
    out += poly([[x, y, z + hh], [x + wd, y, z + hh], [x + wd, y + wd, z + hh], [x, y + wd, z + hh]], shade(base, b.top ? 1 : 0.8),
      b.top ? `stroke="${shade(base, 1.3)}" stroke-width="1"` : '');
  });
  return out;
}

// Pipelines: feixes de fluxo atravessando estágios (nós) da esquerda para a direita.
function flow(rng, p) {
  const stages = int(rng, 4, 6);
  const xs = Array.from({ length: stages }, (_, i) => -30 + ((W + 60) * i) / (stages - 1));
  const nodes = xs.map((x, i) => {
    const n = i === 0 || i === stages - 1 ? int(rng, 3, 5) : int(rng, 1, 3);
    return Array.from({ length: n }, () => ({ x: x + (i && i < stages - 1 ? between(rng, -40, 40) : 0), y: between(rng, H * 0.14, H * 0.86) }));
  });

  let out = '';
  const curves = int(rng, 45, 75);
  for (let c = 0; c < curves; c++) {
    let prev = pick(rng, nodes[0]);
    let d = `M${r1(prev.x)},${r1(prev.y + between(rng, -14, 14))}`;
    for (let i = 1; i < stages; i++) {
      const next = pick(rng, nodes[i]);
      const jy = between(rng, -10, 10);
      const dx = (next.x - prev.x) / 2;
      d += `C${r1(prev.x + dx)},${r1(prev.y + jy)} ${r1(next.x - dx)},${r1(next.y + jy)} ${r1(next.x)},${r1(next.y + jy)}`;
      prev = next;
    }
    out += `<path d="${d}" fill="none" stroke="${pick(rng, p.colors)}" stroke-opacity="${r2(between(rng, 0.12, 0.45))}" stroke-width="${r1(between(rng, 1, 2.6))}"/>`;
  }
  const inner = nodes.slice(1, -1).flat();
  const hot = pick(rng, inner);
  for (const n of inner) {
    const isHot = n === hot;
    const col = isHot ? p.hi : p.colors[0];
    out += `<circle cx="${r1(n.x)}" cy="${r1(n.y)}" r="${isHot ? 34 : 22}" fill="${col}" fill-opacity="0.08"/>`;
    out += `<circle cx="${r1(n.x)}" cy="${r1(n.y)}" r="11" fill="${p.bg[0]}" stroke="${col}" stroke-width="3"/>`;
    out += `<circle cx="${r1(n.x)}" cy="${r1(n.y)}" r="4.5" fill="${col}"/>`;
  }
  return out;
}

// Segurança: blocos abstratos de código varridos por um scanner, com linhas sinalizadas.
function scan(rng, p) {
  const lh = 24;
  const rows = Math.ceil(H / lh) + 1;
  const columns = [between(rng, 50, 110), between(rng, 640, 700)];
  const colW = 470;
  const scanY = between(rng, H * 0.25, H * 0.75);
  let out = '';
  let flagged = [];

  for (const x0 of columns) {
    let indent = 0;
    for (let row = 0; row < rows; row++) {
      const y = row * lh + 8;
      if (rng() < 0.14) { indent = Math.max(0, indent - 1); continue; }
      indent = clamp(indent + pick(rng, [-1, 0, 0, 0, 1]), 0, 4);
      const isFlag = rng() < 0.045;
      let x = x0 + indent * 30;
      const tokens = int(rng, 1, 3);
      for (let t = 0; t < tokens && x < x0 + colW; t++) {
        const len = Math.min(between(rng, 30, 170), x0 + colW - x);
        const near = 1 - clamp(Math.abs(y - scanY) / 160, 0, 1);
        const op = isFlag ? 0.95 : 0.14 + near * 0.35 + (t === 0 ? 0.06 : 0);
        const fill = isFlag ? p.colors[0] : t === 0 ? p.muted : pick(rng, p.colors);
        out += `<rect x="${r1(x)}" y="${y}" width="${r1(len)}" height="9" rx="4.5" fill="${fill}" fill-opacity="${r2(op)}"/>`;
        x += len + 12;
      }
      if (isFlag) flagged.push({ x0, y, x1: x });
    }
  }
  let marks = '';
  for (const f of flagged) {
    marks += `<rect x="${r1(f.x0 - 24)}" y="${f.y - 8}" width="${r1(f.x1 - f.x0 + 36)}" height="25" rx="6" fill="${p.colors[0]}" fill-opacity="0.13"/>`;
    marks += `<circle cx="${r1(f.x0 - 12)}" cy="${f.y + 4.5}" r="5" fill="${p.hi}"/>`;
    marks += `<circle cx="${r1(f.x0 - 12)}" cy="${f.y + 4.5}" r="12" fill="none" stroke="${p.hi}" stroke-opacity="0.45" stroke-width="2"/>`;
  }
  const band = `<rect x="0" y="${r1(scanY - 90)}" width="${W}" height="180" fill="url(#scanband)"/>` +
    `<rect x="0" y="${r1(scanY - 1)}" width="${W}" height="2" fill="${p.hi}" fill-opacity="0.8"/>`;
  return band + marks + out;
}

// IA: constelação de nós conectados, com um caminho de "raciocínio" em destaque.
function network(rng, p) {
  const pts = [];
  const target = int(rng, 70, 105);
  let guard = 0;
  while (pts.length < target && guard++ < 6000) {
    const q = { x: between(rng, -20, W + 20), y: between(rng, -20, H + 20) };
    if (pts.every((o) => (o.x - q.x) ** 2 + (o.y - q.y) ** 2 > 48 ** 2)) pts.push(q);
  }
  const edges = new Map();
  pts.forEach((a, i) => {
    const near = pts
      .map((b, j) => ({ j, d: (a.x - b.x) ** 2 + (a.y - b.y) ** 2 }))
      .filter((e) => e.j !== i)
      .sort((u, v) => u.d - v.d)
      .slice(0, int(rng, 2, 3));
    for (const e of near) edges.set([Math.min(i, e.j), Math.max(i, e.j)].join('-'), Math.sqrt(e.d));
  });
  const adj = pts.map(() => []);
  for (const k of edges.keys()) {
    const [a, b] = k.split('-').map(Number);
    adj[a].push(b);
    adj[b].push(a);
  }
  let out = '';
  for (const [k, d] of edges) {
    const [a, b] = k.split('-').map(Number);
    out += `<line x1="${r1(pts[a].x)}" y1="${r1(pts[a].y)}" x2="${r1(pts[b].x)}" y2="${r1(pts[b].y)}" stroke="${p.colors[(a + b) % p.colors.length]}" stroke-opacity="${r2(clamp(0.5 - d / 400, 0.08, 0.4))}" stroke-width="1.3"/>`;
  }
  // caminho em destaque: menor caminho (BFS) entre um nó central e um nó distante alcançável
  const inside = (q, m) => q.x > W * m && q.x < W * (1 - m) && q.y > H * m && q.y < H * (1 - m);
  const central = pts.map((q, i) => i).filter((i) => inside(pts[i], 0.3));
  const start = central.length ? pick(rng, central) : Math.floor(rng() * pts.length);
  const prev = new Map([[start, -1]]);
  const queue = [start];
  while (queue.length) {
    const u = queue.shift();
    for (const v of adj[u]) if (!prev.has(v)) { prev.set(v, u); queue.push(v); }
  }
  const dist = (i) => Math.hypot(pts[i].x - pts[start].x, pts[i].y - pts[start].y);
  const reachable = [...prev.keys()].filter((i) => inside(pts[i], 0.08));
  const far = reachable.filter((i) => dist(i) > 320 && dist(i) < 650);
  const end = far.length ? pick(rng, far) : reachable.sort((a, b) => dist(b) - dist(a))[0] ?? start;
  const path = [];
  for (let v = end; v !== -1; v = prev.get(v)) path.unshift(v);
  const seen = new Set(path);
  const d = path.map((i, k) => `${k ? 'L' : 'M'}${r1(pts[i].x)},${r1(pts[i].y)}`).join('');
  out += `<path d="${d}" fill="none" stroke="${p.hi}" stroke-width="3" stroke-opacity="0.9" stroke-linejoin="round"/>`;
  pts.forEach((q, i) => {
    const onPath = seen.has(i);
    const hub = !onPath && rng() < 0.07;
    const rr = onPath ? 6 : hub ? between(rng, 7, 10) : between(rng, 2, 4);
    const col = onPath ? p.hi : p.colors[i % p.colors.length];
    if (hub || onPath) out += `<circle cx="${r1(q.x)}" cy="${r1(q.y)}" r="${r1(rr * 3.2)}" fill="${col}" fill-opacity="0.1"/>`;
    out += `<circle cx="${r1(q.x)}" cy="${r1(q.y)}" r="${r1(rr)}" fill="${col}" fill-opacity="${onPath || hub ? 1 : 0.75}"/>`;
  });
  return out;
}

// Cloud / serverless / arquitetura: camadas de relevo, como curvas de nível.
function waves(rng, p) {
  const n = int(rng, 9, 13);
  const sun = { x: between(rng, W * 0.55, W * 0.85), y: between(rng, H * 0.15, H * 0.35), r: between(rng, 70, 120) };
  let out = `<circle cx="${r1(sun.x)}" cy="${r1(sun.y)}" r="${r1(sun.r * 2.4)}" fill="${p.hi}" fill-opacity="0.07"/>` +
    `<circle cx="${r1(sun.x)}" cy="${r1(sun.y)}" r="${r1(sun.r)}" fill="${p.hi}" fill-opacity="0.85"/>`;
  for (let i = 0; i < n; i++) {
    const base = H * 0.3 + (i / (n - 1)) * H * 0.78;
    const a1 = between(rng, 14, 46), f1 = between(rng, 0.003, 0.008), ph1 = rng() * 7;
    const a2 = between(rng, 4, 16), f2 = between(rng, 0.012, 0.025), ph2 = rng() * 7;
    let d = `M-10,${H + 10}`;
    for (let x = -10; x <= W + 10; x += 15) {
      d += `L${x},${r1(base + a1 * Math.sin(x * f1 + ph1) + a2 * Math.sin(x * f2 + ph2))}`;
    }
    d += `L${W + 10},${H + 10}Z`;
    // camadas opacas: as do fundo puxam para a cor, as da frente escurecem (perspectiva atmosférica)
    const col = i % 4 === 3 ? p.colors[2] : p.colors[i % 2];
    const fill = mix(mix(p.bg[1], col, 0.28 - (i / n) * 0.18), '#000000', (i / n) * 0.45);
    out += `<path d="${d}" fill="${fill}" stroke="${col}" stroke-opacity="${r2(0.85 - (i / n) * 0.45)}" stroke-width="1.6"/>`;
  }
  return out;
}

// Observabilidade / qualidade: arcos de medição concêntricos e barras de métrica.
function gauges(rng, p) {
  const cx = W * between(rng, 0.6, 0.75);
  const cy = H * between(rng, 0.42, 0.58);
  const n = int(rng, 6, 9);
  let out = '';
  for (let i = 0; i < n; i++) {
    const r = 70 + i * between(rng, 26, 34);
    const sw = between(rng, 5, 14);
    const start = rng() * 360;
    const sweep = between(rng, 40, 300);
    const a0 = (start * Math.PI) / 180, a1 = ((start + sweep) * Math.PI) / 180;
    const col = i === n - 2 ? p.hi : p.colors[i % p.colors.length];
    out += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="none" stroke="${p.colors[0]}" stroke-opacity="0.08" stroke-width="${r1(sw)}"/>`;
    out += `<path d="M${r1(cx + r * Math.cos(a0))},${r1(cy + r * Math.sin(a0))}A${r1(r)},${r1(r)} 0 ${sweep > 180 ? 1 : 0} 1 ${r1(cx + r * Math.cos(a1))},${r1(cy + r * Math.sin(a1))}" fill="none" stroke="${col}" stroke-opacity="0.85" stroke-width="${r1(sw)}" stroke-linecap="round"/>`;
  }
  const outer = 70 + n * 34 + 20;
  const field = makeField(rng, 0.5, 1.5);
  for (let k = 0; k < 90; k++) {
    const a = (k / 90) * Math.PI * 2;
    const len = 6 + (field(k, k * 0.7) + 1) * 14;
    out += `<line x1="${r1(cx + outer * Math.cos(a))}" y1="${r1(cy + outer * Math.sin(a))}" x2="${r1(cx + (outer + len) * Math.cos(a))}" y2="${r1(cy + (outer + len) * Math.sin(a))}" stroke="${p.colors[1 % p.colors.length]}" stroke-opacity="0.4" stroke-width="2"/>`;
  }
  // barras de métrica no canto
  const bars = 26;
  const bf = makeField(rng, 0.1, 0.3);
  for (let b = 0; b < bars; b++) {
    const hgt = 20 + (bf(b * 10, 5) + 1) * 60;
    out += `<rect x="${60 + b * 16}" y="${r1(H - 60 - hgt)}" width="9" height="${r1(hgt)}" rx="2" fill="${p.colors[b % p.colors.length]}" fill-opacity="0.35"/>`;
  }
  return out;
}

// ------------------------------------------------------------------ famílias
// A ordem decide desempates. Palavras-chave já normalizadas (minúsculas, sem acento).

export const FAMILIES = [
  {
    id: 'security',
    motif: scan,
    keywords: ['seguranca', 'security', 'devsecops', 'sast', 'dast', 'sca', 'semgrep', 'vulnerabilidade', 'vulnerabilidades', 'vuln', 'cve', 'cves', 'secrets', 'secret', 'vault', 'owasp', 'trivy', 'scout', 'env', 'segredos'],
    palette: { bg: ['#12070b', '#2a0c18'], colors: ['#ff4d6d', '#ff8a5b', '#c9184a'], hi: '#ffd166', muted: '#f4a3b4' },
  },
  {
    id: 'ai',
    motif: network,
    keywords: ['ia', 'ai', 'llm', 'llms', 'agentes', 'agente', 'pln', 'nlp', 'machine learning', 'ml', 'previsao', 'modelo', 'modelos', 'code-review'],
    palette: { bg: ['#0d0718', '#1d0f36'], colors: ['#a78bfa', '#f472b6', '#60a5fa'], hi: '#fde68a', muted: '#c4b5fd' },
  },
  {
    id: 'orchestration',
    motif: hexgrid,
    keywords: ['kubernetes', 'k8s', 'hpa', 'pod', 'pods', 'cluster', 'kubelet', 'evicted', 'runtime', 'cri', 'autoscaling', 'helm', 'scheduler'],
    palette: { bg: ['#060b1a', '#0d1b3d'], colors: ['#3b82f6', '#6366f1', '#22d3ee'], hi: '#e0f2fe', muted: '#93c5fd' },
  },
  {
    id: 'containers',
    motif: layers,
    keywords: ['docker', 'container', 'containers', 'dockerfile', 'compose', 'docker-compose', 'imagem', 'imagens', 'podman'],
    palette: { bg: ['#041316', '#08262c'], colors: ['#14b8a6', '#06b6d4', '#0ea5e9'], hi: '#fef08a', muted: '#99f6e4' },
  },
  {
    id: 'pipeline',
    motif: flow,
    keywords: ['pipeline', 'pipelines', 'cicd', 'ci', 'cd', 'gitlab', 'github', 'azure devops', 'azure', 'devops', 'gitops', 'harness', 'deploy', 'artifacts', 'cache', 'git', 'commit', 'runner'],
    palette: { bg: ['#05130c', '#0b2a1b'], colors: ['#34d399', '#a3e635', '#2dd4bf'], hi: '#fef9c3', muted: '#86efac' },
  },
  {
    id: 'observability',
    motif: gauges,
    keywords: ['observabilidade', 'observability', 'metricas', 'metrics', 'monitoramento', 'monitoring', 'sonar', 'sonarqube', 'coverage', 'code coverage', 'testes', 'qualidade', 'prometheus', 'grafana', 'logs'],
    palette: { bg: ['#111006', '#26230c'], colors: ['#facc15', '#2dd4bf', '#fb923c'], hi: '#fffbeb', muted: '#fde68a' },
  },
  {
    id: 'cloud',
    motif: waves,
    keywords: ['aws', 'aws sam', 'sam', 'serverless', 'lambda', 'cloud', 'cloud native', 'cloud-native', 'cloudnative', 'terraform', 'iac'],
    palette: { bg: ['#140c04', '#2b1906'], colors: ['#ff9900', '#f59e0b', '#38bdf8'], hi: '#fff1d6', muted: '#fcd34d' },
  },
];

const DEFAULT_FAMILY = {
  id: 'default',
  motif: flow,
  keywords: [],
  palette: { bg: ['#0b0f17', '#1a2130'], colors: ['#94a3b8', '#818cf8', '#38bdf8'], hi: '#f8fafc', muted: '#cbd5e1' },
};

export const normalize = (s) =>
  String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

function termMatches(term, kw) {
  if (term === kw) return true;
  if (kw.includes(' ')) return term.includes(kw);
  return term.split(/[^a-z0-9-]+/).includes(kw) || term.split(/[^a-z0-9]+/).includes(kw);
}

export function classify({ title = '', tags = [], categories = [] }) {
  const terms = [
    ...categories.map((t) => [normalize(t), 3]),
    ...tags.map((t) => [normalize(t), 2]),
    [normalize(title), 1],
  ];
  const scored = FAMILIES.map((fam) => ({
    fam,
    score: terms.reduce((s, [term, w]) => s + (fam.keywords.some((kw) => termMatches(term, kw)) ? w : 0), 0),
  }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return {
    primary: scored[0]?.fam ?? DEFAULT_FAMILY,
    secondary: scored[1]?.fam ?? null,
    scores: Object.fromEntries(scored.map((x) => [x.fam.id, x.score])),
  };
}

// ------------------------------------------------------------------- render

export function renderSvg(meta) {
  const seed = fnv1a(meta.key);
  const rng = mulberry32(seed);
  const { primary, secondary } = classify(meta);
  const p = primary.palette;

  const ang = rng() * Math.PI * 2;
  const gx = 0.5 + Math.cos(ang) / 2, gy = 0.5 + Math.sin(ang) / 2;
  const glow = { x: between(rng, 0.1, 0.9) * W, y: between(rng, 0.1, 0.9) * H };

  const primaryArt = primary.motif(mulberry32(seed ^ 0x1b873593), p);
  const secondaryArt = secondary ? secondary.motif(mulberry32(seed ^ 0x9e3779b9), p) : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="bg" x1="${r2(1 - gx)}" y1="${r2(1 - gy)}" x2="${r2(gx)}" y2="${r2(gy)}">
    <stop offset="0" stop-color="${p.bg[0]}"/><stop offset="1" stop-color="${p.bg[1]}"/>
  </linearGradient>
  <radialGradient id="glow" cx="${r1(glow.x)}" cy="${r1(glow.y)}" r="520" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="${p.colors[0]}" stop-opacity="0.35"/><stop offset="1" stop-color="${p.colors[0]}" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="scanband" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${p.hi}" stop-opacity="0"/><stop offset="0.5" stop-color="${p.hi}" stop-opacity="0.16"/><stop offset="1" stop-color="${p.hi}" stop-opacity="0"/>
  </linearGradient>
  <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75">
    <stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.6"/>
  </radialGradient>
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="${seed % 1000}" stitchTiles="stitch"/>
    <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.055 0"/>
  </filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<rect width="${W}" height="${H}" fill="url(#glow)"/>
${secondaryArt ? `<g opacity="0.2">${secondaryArt}</g>` : ''}
<g>${primaryArt}</g>
<rect width="${W}" height="${H}" fill="url(#vignette)"/>
<rect width="${W}" height="${H}" filter="url(#grain)"/>
</svg>`;
}
