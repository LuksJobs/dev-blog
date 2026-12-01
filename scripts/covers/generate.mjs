#!/usr/bin/env node
// Gera capas procedurais para os posts em exampleSite/content/post.
//
//   node generate.mjs                  gera capas para posts sem imagem
//   node generate.mjs --only a,b       gera só para as pastas a e b (mesmo se já tiverem imagem)
//   node generate.mjs --force          regera capas que já existem em disco
//   node generate.mjs --apply          grava `image: /covers/<pasta>.jpg` no front matter
//                                      dos posts que ainda não têm imagem
//   node generate.mjs --apply --replace  idem, trocando também imagens externas (imgur etc.)
//   node generate.mjs --out <pasta>    grava as capas em outra pasta (útil para pré-visualizar)
//   node generate.mjs --svg           grava também o .svg ao lado do .jpg
//   node generate.mjs --explain        só mostra a família visual escolhida para cada post
//
// Posts que já usam uma imagem externa (ex.: imgur) nunca têm o front matter alterado.

import { readFile, writeFile, mkdir, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import YAML from 'yaml';
import { parse as parseToml } from 'smol-toml';
import { renderSvg, classify } from './art.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const postsDir = path.join(root, 'exampleSite/content/post');
const COVER_PREFIX = '/covers/';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const outDir = path.resolve(opt('out') ?? path.join(root, 'exampleSite/static/covers'));
const only = opt('only')?.split(',').map((s) => s.trim()).filter(Boolean);

const FM_RE = /^﻿?(---|\+\+\+)\r?\n([\s\S]*?)\r?\n\1[ \t]*(?:\r?\n|$)/;

function parseFrontMatter(text, file) {
  const m = text.match(FM_RE);
  if (!m) return null;
  try {
    const data = m[1] === '---' ? YAML.parse(m[2]) : parseToml(m[2]);
    return { format: m[1], data: data ?? {} };
  } catch (err) {
    console.warn(`! front matter inválido em ${path.relative(root, file)}: ${err.message}`);
    return null;
  }
}

const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String);
const exists = (f) => access(f).then(() => true, () => false);

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else if (e.name.endsWith('.md')) out.push(full);
  }
  return out;
}

// Agrupa por pasta: traduções (*.en.md) compartilham a capa do post original.
async function loadPosts() {
  const groups = new Map();
  for (const file of await walk(postsDir)) {
    const text = await readFile(file, 'utf8');
    const fm = parseFrontMatter(text, file);
    if (!fm) continue;
    const key = path.basename(path.dirname(file));
    const isTranslation = /\.[a-z]{2}\.md$/.test(file);
    const g = groups.get(key) ?? { key, files: [] };
    g.files.push({ file, text, fm });
    if (!isTranslation || !g.meta) {
      g.meta = {
        key,
        title: String(fm.data.title ?? key),
        tags: asList(fm.data.tags),
        categories: asList(fm.data.categories),
      };
    }
    groups.set(key, g);
  }
  return [...groups.values()];
}

function insertImage(text, format, url) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const line = format === '---' ? `image: "${url}"` : `image = "${url}"`;
  // logo após o delimitador de abertura: no TOML, chaves soltas precisam vir antes de qualquer tabela
  return text.replace(/^(﻿?(?:---|\+\+\+))\r?\n/, `$1${eol}${line}${eol}`);
}

// Troca a linha `image` existente, mexendo só dentro do bloco de front matter.
function replaceImage(text, format, url) {
  const line = format === '---' ? `image: "${url}"` : `image = "${url}"`;
  return text.replace(FM_RE, (block) => block.replace(/^image[ \t]*[:=].*?(?=\r?$)/m, line));
}

const posts = (await loadPosts())
  .filter((g) => !only || only.includes(g.key))
  .sort((a, b) => a.key.localeCompare(b.key));

if (only) {
  const missing = only.filter((k) => !posts.some((g) => g.key === k));
  if (missing.length) console.warn(`! pastas não encontradas: ${missing.join(', ')}`);
}

await mkdir(outDir, { recursive: true });
let generated = 0, skipped = 0, applied = 0;

for (const g of posts) {
  const url = `${COVER_PREFIX}${g.key}.jpg`;
  const images = g.files.map((f) => f.fm.data.image).filter(Boolean);
  const external = images.find((img) => !String(img).startsWith(COVER_PREFIX));

  if (flag('explain')) {
    const c = classify(g.meta);
    console.log(`${g.key.padEnd(34)} ${c.primary.id.padEnd(14)} ${(c.secondary?.id ?? '-').padEnd(14)} ${JSON.stringify(c.scores)}`);
    continue;
  }

  // Sem --only ou --replace, posts com imagem externa ficam de fora
  const replace = flag('replace');
  if (external && !only && !replace) { skipped++; continue; }

  const jpg = path.join(outDir, `${g.key}.jpg`);
  if (flag('force') || !(await exists(jpg))) {
    const svg = renderSvg(g.meta);
    await sharp(Buffer.from(svg)).jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(jpg);
    if (flag('svg')) await writeFile(jpg.replace(/\.jpg$/, '.svg'), svg);
    generated++;
    console.log(`+ ${path.relative(root, jpg)}`);
  }

  if (flag('apply') && (!external || replace)) {
    for (const f of g.files) {
      const current = f.fm.data.image;
      if (current === url) continue;
      if (current && !replace) continue;
      const next = current ? replaceImage(f.text, f.fm.format, url) : insertImage(f.text, f.fm.format, url);
      if (next === f.text) { console.warn(`! não consegui trocar a imagem em ${path.relative(root, f.file)}`); continue; }
      await writeFile(f.file, next);
      applied++;
      console.log(`~ ${path.relative(root, f.file)} → image: ${url}`);
    }
  }
}

console.log(`\n${generated} capa(s) gerada(s), ${skipped} post(s) com imagem externa ignorado(s)` +
  (flag('apply') ? `, ${applied} front matter atualizado(s)` : ''));
