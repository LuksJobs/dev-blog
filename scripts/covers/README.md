# Capas procedurais

Gera uma capa abstrata (1200×630, JPEG) para cada post a partir das **tags**,
**categorias** e **título**. A arte é determinística: o mesmo post sempre gera
a mesma imagem (a semente é o nome da pasta do post).

| Família        | Motivo                                     | Exemplos de tags                 |
|----------------|--------------------------------------------|----------------------------------|
| security       | código sendo varrido, linhas sinalizadas   | seguranca, sast, semgrep, vault  |
| ai             | constelação de nós com um caminho em destaque | ia, llm, agentes, pln         |
| orchestration  | grade hexagonal com células ativas         | kubernetes, hpa, pod             |
| containers     | pilhas isométricas de camadas              | docker, dockerfile, compose      |
| pipeline       | feixes de fluxo passando por estágios      | gitlab, cicd, devops, gitops     |
| observability  | arcos de medição e barras de métrica       | observabilidade, sonar, testes   |
| cloud          | camadas de relevo                          | aws, serverless, terraform       |

A família com maior pontuação (categoria = 3, tag = 2, título = 1) define a
paleta e o motivo principal; a segunda aparece ao fundo, bem suave.

## Uso

```bash
cd scripts/covers
npm install

node generate.mjs --explain      # mostra a família de cada post, sem gerar nada
node generate.mjs                # gera capas para os posts sem `image`
node generate.mjs --apply        # idem + grava `image: "/covers/<pasta>.jpg"` no front matter
node generate.mjs --only kubernetes-hpa --out /tmp/preview   # pré-visualizar um post
node generate.mjs --force        # regera as capas existentes (ex.: depois de mudar a arte)
```

As capas vão para `exampleSite/static/covers/`. Posts com imagem externa
(imgur etc.) nunca têm o front matter alterado; para trocar, apague a linha
`image` do post e rode `--apply`.

Para ajustar palavras-chave, paletas ou motivos, edite `FAMILIES` em `art.mjs`.

## Capas vivas (no navegador)

O JPEG acima é a reserva (sem JS) e a imagem de prévia em redes sociais. No site,
a capa que aparece é um `<canvas>` animado, montado em `assets/ts/liveCover/`
com o material do próprio post (blocos de código, seções `##`/`###`, tags).

Cada tema tem várias cenas:

| Tema           | Cenas                                                            |
|----------------|------------------------------------------------------------------|
| security       | `scanner` (código + scanner), `patch` (diff da correção), `radar` (achados por severidade); extra: `attention` |
| pipeline       | `stages` (commits pelos estágios), `gitgraph` (branches, merges e tags), `jobs` (visão de pipeline do GitLab) |
| orchestration  | `pods` (HPA, o mouse controla a carga), `nodes` (scheduler e evictions) |
| containers     | `layers` (build do Dockerfile), `iso` (compose up isométrico); extra: `radar` |
| IA / demais    | `network` (seções em rede), `attention` (atenção sobre o título), `embedding` (k-means + busca vetorial) |
| observability  | `coverage` (cobertura + quality gate), `metrics` (painéis), `network` |
| cloud          | `plan` (terraform apply), `invocations` (serverless), `network`  |

A escolha é automática: o script percorre os posts em ordem cronológica
(índice gerado em `layouts/partials/article/components/live-cover-index.html`)
e usa a cena que casa com o assunto do post ou, se nenhuma casar, a menos usada
do tema, sem repetir a do post anterior. Para forçar uma cena, use no front matter:

```yaml
coverScene: gitgraph
```
