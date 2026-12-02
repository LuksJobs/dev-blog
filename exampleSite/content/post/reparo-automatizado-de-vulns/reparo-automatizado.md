---
image: "/covers/reparo-automatizado-de-vulns.jpg"
title: "Agentes de IA corrigindo vulnerabilidades: dá para confiar no patch?"
description: "A detecção de vulnerabilidades ficou automática, mas a correção não acompanhou. Agentes baseados em LLM prometem fechar essa lacuna. O problema é saber quando o patch que eles geram resolve de verdade, e como validar isso dentro do pipeline DevSecOps."
date: 2026-12-01
draft: false
tags:
  - devsecops
  - ia
  - agentes de ia
  - llm
  - sast
  - semgrep
  - seguranca
  - testes
categories:
  - devsecops
  - seguranca
slug: "reparo-automatizado-de-vulnerabilidades-agentes-llm"
author: "Lucas Oliveira"
toc: true
---

O pipeline aponta a vulnerabilidade em segundos. A correção leva meses. Agentes de IA prometem acabar com essa diferença, mas um patch que passa nos testes e continua explorável é pior do que patch nenhum: ele dá a sensação de que o problema foi resolvido. Este texto é sobre essa tensão e sobre como eu acho que deveríamos validar correções geradas por IA antes de aceitar qualquer uma delas.

<!--more-->

## Detectar ficou fácil. Corrigir, não

O volume de vulnerabilidades não para de crescer. Em 2024 foram publicadas **40.009 CVEs**, um aumento de 38,8% em relação a 2023, segundo o [levantamento do Jerry Gamblin](https://jerrygamblin.com/2025/01/05/2024-cve-data-review/). Em 2025 o recorde caiu de novo: foram **48.185 CVEs**, alta de 20,6%, de acordo com a [revisão de 2025](https://jerrygamblin.com/2026/01/01/2025-cve-data-review/) do mesmo autor. Quase 40% delas (18.987) receberam severidade crítica ou alta.

A resposta da cultura DevSecOps foi colocar segurança dentro do pipeline: SAST para o código, SCA para as dependências, DAST para a aplicação rodando. Já escrevi aqui sobre [SAST com Semgrep no GitLab]({{< relref "post/sast-scan-semgrep/semgrep-sast-gitlab.md" >}}) e sobre [vulnerabilidades em containers]({{< relref "post/container-vulnerabilities/container-vuln.md" >}}). Hoje, qualquer time com um pouco de maturidade tem um scanner rodando a cada merge request.

Só que **detectar** e **corrigir** andam em velocidades muito diferentes. O [State of Software Security 2025 da Veracode](https://www.veracode.com/wp-content/uploads/2025/02/State-of-Software-Security-2025.pdf) mostra que o tempo médio para corrigir uma falha de segurança chegou a **252 dias**, contra 171 dias cinco anos antes. E metade das organizações carrega o que o relatório chama de *dívida de segurança crítica*: falhas graves abertas há mais de um ano.

Quem trabalha com DevSecOps conhece bem esse cenário. O dashboard do scanner vira um backlog que só cresce, o time de desenvolvimento passa a ignorar os alertas e a segurança vira uma lista de pendências que ninguém prioriza.

## Por que corrigir vulnerabilidade é difícil

É tentador achar que corrigir vulnerabilidade é só trabalho braçal, e que bastaria ter mais gente (ou mais IA) para dar conta. Não é. Reparar uma falha de segurança é difícil por natureza, e envolve pelo menos quatro coisas:

1. **Entender a falha.** É preciso rastrear o caminho de um dado não confiável desde a origem (um parâmetro HTTP, um arquivo, uma mensagem de fila) até o ponto onde ele causa estrago. Esse caminho muitas vezes atravessa vários arquivos e camadas.
2. **Escolher a estratégia certa.** Cada classe de falha (cada [CWE](https://cwe.mitre.org/)) pede um tipo de correção: sanitizar a entrada, parametrizar a consulta, adicionar uma checagem de autorização. Uma estratégia errada pode deixar o sistema exatamente tão explorável quanto antes.
3. **Não quebrar nada.** A correção precisa preservar o comportamento esperado, sem introduzir regressão.
4. **Provar que funcionou.** Esse é o ponto mais negligenciado. Os projetos quase nunca têm um teste que demonstre a vulnerabilidade (*proof of vulnerability*, ou PoV). Rodar o scanner de novo não prova nada, porque uma mudança superficial pode fazer o alerta sumir. E parte dos alertas são falsos positivos, que consomem tempo sem reduzir risco nenhum.

## O velho problema do patch plausível

A área de reparo automático de programas (*Automated Program Repair*, APR) tenta automatizar correções há mais de uma década. A receita clássica, bem documentada por [Monperrus (2018)](https://arxiv.org/abs/1807.00515), é gerar candidatos a patch e validá-los com a suíte de testes do projeto.

Um dos resultados mais conhecidos dessa área é o dos **patches plausíveis, porém incorretos**. [Qi et al. (2015)](https://dspace.mit.edu/handle/1721.1/101586) mostraram que muitas correções geradas automaticamente passavam em todos os testes sem resolver o defeito. Os testes simplesmente não eram fortes o suficiente para perceber a diferença.

Em segurança, esse problema fica bem mais grave. Um patch que passa nos testes funcionais mas continua explorável:

- transmite uma **falsa sensação de proteção**;
- fecha o alerta no dashboard;
- e pode ser **aprovado automaticamente** por um pipeline convencional, que só olha se o build e os testes estão verdes.

Ou seja: o pipeline que deveria proteger passa a carimbar a vulnerabilidade como resolvida.

## O que já corrige vulnerabilidade sem LLM

Antes de falar de agentes, vale olhar o que já existe e não depende de modelo de linguagem. Boa parte das correções que chegam em produção hoje vem dessas ferramentas, e elas ajudam a entender onde a IA realmente acrescenta alguma coisa.

| Abordagem | Exemplos | O que corrige | Como o patch é validado | Onde para |
|---|---|---|---|---|
| **Atualização de dependência** | [Dependabot](https://docs.github.com/en/code-security/dependabot/dependabot-security-updates/about-dependabot-security-updates), [Renovate](https://docs.renovatebot.com/configuration-options/#vulnerabilityalerts), `npm audit fix`, [OpenRewrite](https://docs.openrewrite.org/recipes/java/dependencies/dependencyvulnerabilitycheck) | CVE em biblioteca de terceiros: sobe para a primeira versão corrigida | Base de advisories + CI do projeto | Só corrige o que já tem versão corrigida, e um salto de versão maior pode quebrar a aplicação |
| **Patch de imagem** | [Copacetic](https://project-copacetic.github.io/copacetic/website) | Pacotes do sistema operacional dentro da imagem, sem rebuild completo | Relatório do Trivy/Grype antes e depois | Não mexe nas dependências da aplicação nem no código |
| **Reescrita por regra** | [Semgrep autofix](https://semgrep.dev/docs/writing-rules/autofix), [receitas de segurança do OpenRewrite](https://docs.openrewrite.org/recipes/java/security), [Coccinelle](https://coccinelle.gitlabpages.inria.fr/website/), Error Prone | Padrões locais e bem conhecidos: parser XML com XXE, Zip Slip, `Random` no lugar de `SecureRandom` | A correção foi escrita e revisada uma vez, por quem escreveu a regra | Fluxos que atravessam funções e arquivos, e qualquer coisa que exija entender a intenção do código |
| **Padrões aprendidos do histórico** | [Getafix](https://arxiv.org/abs/1902.06111) (Meta) | Classes recorrentes de alerta de análise estática, imitando correções humanas anteriores | Roda o analisador de novo no código corrigido | Só reproduz tipos de correção que já viu. No artigo, o top-5 de sugestões trouxe uma correção para 526 de 1.268 bugs |
| **APR clássica** | GenProg, [VulnFix](https://yuntongzhang.github.io/assets/pdf/vulnfix.pdf) | Defeitos com um teste ou crash que os reproduz; o VulnFix ataca overflow e *null dereference* em C/C++ | Suíte de testes (GenProg) ou invariantes inferidas com fuzzing do estado do programa (VulnFix) | Sobreajuste aos testes, o patch plausível da seção anterior. São protótipos de pesquisa |
| **Patch virtual** | WAF com [OWASP CRS](https://coreruleset.org/) | Bloqueia o padrão do exploit na borda | Teste do exploit contra a borda | Não corrige nada: compra tempo até o patch de verdade |

O padrão que aparece na tabela é que as ferramentas determinísticas são **confiáveis justamente porque são estreitas**. Subir uma versão de biblioteca ou trocar `Random` por `SecureRandom` é uma transformação conhecida, que alguém validou uma vez e que se aplica igual em mil repositórios. O risco de patch plausível ali é baixo. O que costuma dar errado é a compatibilidade, não a segurança.

O problema é o que fica de fora. A SQL injection do exemplo mais abaixo depende de seguir o dado do `request` até o `execute()`, e a correção certa (parametrizar a consulta) muda a assinatura da chamada. Uma regra de autofix até consegue cobrir o caso mais simples, mas qualquer variação, como a query montada em outra função, já escapa. É exatamente nessa faixa, das falhas que dependem de contexto, que os agentes com LLM prometem ajudar.

Um detalhe: várias dessas plataformas já oferecem correção com LLM em paralelo, como o Copilot Autofix do GitHub e o AI CodeFix da Sonar. Elas ficaram fora da tabela de propósito, porque entram na mesma discussão dos agentes.

## O que os agentes de IA mudam

Nos últimos dois anos apareceram os **agentes de engenharia de software**: sistemas em que um LLM usa ferramentas para navegar no repositório, editar arquivos, compilar e rodar testes em um loop, como o [SWE-agent](https://arxiv.org/abs/2405.15793) e o [OpenHands](https://arxiv.org/abs/2407.16741). Diferente de um autocomplete, o agente consegue investigar o problema, tentar uma correção, ver o que quebrou e tentar de novo.

Os resultados mais vistosos vêm de ambientes controlados. No [AI Cyber Challenge (AIxCC) da DARPA](https://darpa.mil/news/2025/aixcc-results), sistemas autônomos corrigiram 68% das vulnerabilidades sintéticas que conseguiram identificar. É um número impressionante.

Quando o assunto é vulnerabilidade **real**, porém, o cenário muda bastante:

- No benchmark [PatchEval](https://arxiv.org/abs/2511.11019), a melhor combinação de agente e modelo corrigiu apenas **23% de 230 CVEs** reais.
- Em outro estudo, [Al-Maamari (2026)](https://arxiv.org/abs/2603.10072) encontrou **10,3% de patches gerados por LLM** que passavam em todos os testes funcionais **e continuavam exploráveis**.

Esse segundo número é o que mais me preocupa. Um em cada dez patches "aprovados" pelos testes ainda deixa a porta aberta. Se a gente colocar um agente desses no pipeline com aprovação automática baseada em testes verdes, vai estar fabricando falsos negativos em escala.

A pergunta honesta, então, não é "a IA consegue corrigir vulnerabilidades?". É: **em que medida, em quais classes de falha e sob quais condições ela corrige de forma correta, e como a gente valida isso de um jeito confiável?**

## Um exemplo concreto

Vamos imaginar uma API em Flask com uma SQL injection bem clássica:

```python
import sqlite3

from flask import Flask, jsonify, request

app = Flask(__name__)
db = sqlite3.connect("app.db", check_same_thread=False)
db.row_factory = sqlite3.Row


@app.get("/users")
def list_users():
    name = request.args.get("name", "")
    query = f"SELECT id, name FROM users WHERE name = '{name}'"
    rows = db.execute(query).fetchall()
    return jsonify([dict(r) for r in rows])
```

O Semgrep pega isso sem esforço. Esta é a saída real do `semgrep scan --config p/python app.py` (Semgrep 1.187.0), com as mensagens encurtadas:

```text
┌─────────────────┐
│ 2 Code Findings │
└─────────────────┘

    app.py
    ❯❱ python.django.security.injection.sql.sql-injection-using-db-cursor-execute.sql-injection-db-cursor-execute
          ❰❰ Blocking ❱❱
          User-controlled data from a request is passed to 'execute()'. This could lead to a SQL injection and
          therefore protected information could be leaked. [...]
          Details: https://sg.run/qx7y

           12┆ name = request.args.get("name", "")
           13┆ query = f"SELECT id, name FROM users WHERE name = '{name}'"
           14┆ rows = db.execute(query).fetchall()

   ❯❯❱ python.flask.security.injection.tainted-sql-string.tainted-sql-string
          ❰❰ Blocking ❱❱
          Detected user input used to manually construct a SQL string. This is usually bad practice because
          manual construction could accidentally result in a SQL injection. [...]
          Details: https://sg.run/JxZj

           13┆ query = f"SELECT id, name FROM users WHERE name = '{name}'"
```

Duas regras disparam: uma acompanha o dado do `request` até o `execute()`, a outra pega a string SQL montada com input do usuário.

Agora veja três "correções" que um agente poderia propor.

**Correção 1: filtro de caracteres.**

```python
name = request.args.get("name", "").replace("'", "")
query = f"SELECT id, name FROM users WHERE name = '{name}'"
```

Os testes funcionais passam. Rodando o Semgrep de novo, o resultado já é curioso: o `tainted-sql-string` continua lá, mas o `sql-injection-db-cursor-execute` **some**. Para essa regra, o `.replace()` conta como sanitização. Ainda sobra um alerta, mas existem variações dessa ideia (blocklist de palavras, escape feito na mão) que podem derrubar o resto sem resolver o problema de fundo. É o patch plausível clássico.

**Correção 2: mover a montagem da query para outro lugar.**

```python
def build_query(name):
    return "SELECT id, name FROM users WHERE name = '" + name + "'"


@app.get("/users")
def list_users():
    name = request.args.get("name", "")
    rows = db.execute(build_query(name)).fetchall()
    return jsonify([dict(r) for r in rows])
```

Aqui não precisa de hipótese, é o que acontece de fato:

```text
✅ Scan completed successfully.
 • Findings: 0 (0 blocking)
 • Rules run: 151
```

O Semgrep Community Edition faz a análise de taint dentro de cada função (acompanhar o dado entre funções é recurso da versão Pro), então os dois alertas desaparecem. A vulnerabilidade continua lá, só ficou escondida.

**Correção 3: consulta parametrizada.**

```python
name = request.args.get("name", "")
rows = db.execute(
    "SELECT id, name FROM users WHERE name = ?", (name,)
).fetchall()
```

Essa é a correção certa para CWE-89, e o Semgrep também retorna `Findings: 0`. Ou seja: olhando só para "testes verdes + alerta fechado", **a correção 2 e a correção 3 são indistinguíveis**, e a correção 1 está a uma variação de também ser. É exatamente esse o problema.

## Validação em camadas: como eu acho que deveria ser

A minha aposta é que o reparo automatizado só fica confiável quando duas coisas acontecem juntas: o agente é **guiado por evidências**, e a correção dele só é aceita depois de uma **validação independente**, em várias camadas. Nenhuma camada sozinha resolve; cada uma pega um tipo diferente de patch ruim.

```mermaid
flowchart TD
    A[Alerta do SAST] --> B[Contexto estruturado<br/>fluxo de dados + CWE + padrões de correção]
    B --> C[Agente gera teste PoV]
    C --> D{PoV falha na<br/>versão vulnerável?}
    D -- não --> X[Provável falso positivo<br/>descartar ou revisar]
    D -- sim --> E[Agente propõe o patch]
    E --> F[C1: build + reanálise estática]
    F --> G[C2: PoV agora passa]
    G --> H[C3: regressão funcional]
    H --> I[C4: robustez do teste de segurança<br/>testes de mutação]
    F -. falhou .-> E
    G -. falhou .-> E
    H -. falhou .-> E
    I -. falhou .-> E
    I --> J[Pull request com as evidências<br/>de cada camada]
    J --> K[Revisão humana]
```

### 1. Contexto estruturado antes de qualquer edição

Em vez de jogar para o modelo "corrija a vulnerabilidade neste arquivo", o agente recebe o que a ferramenta de análise já sabe: a **fatia do fluxo de dados** apontada pelo SAST (de onde vem o dado e onde ele chega), a **descrição da CWE** e **padrões de correção** daquela classe de falha, recuperados por RAG. Isso reduz a chance de o agente "corrigir" o sintoma no lugar errado.

### 2. Teste de exploração antes do patch

Antes de mexer no código, o agente escreve um teste PoV que **precisa falhar** na versão vulnerável. No exemplo da SQL injection, algo assim:

```python
def test_pov_sql_injection(client):
    resp = client.get("/users", query_string={"name": "' OR '1'='1"})
    # A entrada maliciosa não pode retornar todos os usuários
    assert resp.get_json() == []
```

Esse passo faz duas coisas ao mesmo tempo:

- **Confirma o alerta.** Se o agente não consegue escrever um teste que explore a falha, há uma boa chance de o alerta ser falso positivo. Isso já filtra ruído do backlog.
- **Cria o oráculo de segurança.** A partir daqui existe um critério executável para dizer se a correção funcionou, e ele não depende de o scanner ficar quieto.

É a mesma lógica do TDD, aplicada a segurança: primeiro o teste vermelho que demonstra o problema, depois a correção.

### 3. Reparo iterativo com o retorno das ferramentas

O agente propõe a correção e itera com o que as ferramentas devolvem: saída do scanner, do build, dos testes e da execução em sandbox. Faz sentido expor essas ferramentas por meio do [Model Context Protocol (MCP)](https://modelcontextprotocol.io), porque assim a mesma infraestrutura de validação serve para qualquer modelo. Trocar o LLM vira uma questão de configuração, e não de reescrever a integração.

Um detalhe importante: a validação não serve só para aceitar ou rejeitar. Quando uma camada falha, o motivo volta como contexto para o agente tentar de novo.

### 4. As quatro camadas de validação

| Camada | O que verifica | Que patch ruim ela pega |
|---|---|---|
| **C1** – Build e reanálise estática | O código compila, o alerta original sumiu e **nenhum alerta novo** apareceu | Patch que não compila; patch que troca uma vulnerabilidade por outra |
| **C2** – Teste PoV | O teste de exploração, que falhava antes, agora passa | Correção 1 e Correção 2 do exemplo: o alerta pode até sumir, mas o exploit continua funcionando |
| **C3** – Regressão funcional | A suíte de testes do projeto continua verde | "Correções" que resolvem a falha quebrando a funcionalidade (por exemplo, rejeitando qualquer nome com apóstrofo, inclusive `D'Ávila`) |
| **C4** – Robustez do teste de segurança | Testes de mutação: se a correção for desfeita ou enfraquecida, o PoV precisa voltar a falhar | Teste PoV fraco, escrito para passar, que não detecta a vulnerabilidade de verdade |

A camada C4 merece um comentário. Se o mesmo agente escreve o teste e a correção, existe o risco de ele escrever um teste que confirma o que o código faz, e não o que deveria fazer. [Testes de mutação](https://discovery.ucl.ac.uk/id/eprint/10056704/) atacam isso: introduzem pequenas alterações no código corrigido (voltar para a concatenação, remover a parametrização) e verificam se o teste de segurança percebe. Se o mutante sobrevive, o oráculo não é confiável, e o patch também não deveria ser.

### 5. O humano continua decidindo

No fim, a correção chega como **pull request**, com as evidências de cada camada anexadas: o alerta original, o teste PoV falhando antes e passando depois, o resultado da regressão e o *mutation score*. O desenvolvedor revisa com muito mais informação do que um "fixed vulnerability" na descrição do commit, e a decisão final continua sendo de uma pessoa.

Não acho que a gente deva tirar o humano do loop. A ideia é que a revisão humana seja o último filtro, e não o único.

## O que eu quero medir

Ainda tem muita pergunta em aberto nessa área, e eu pretendo explorar várias delas por aqui nos próximos posts, com experimentos de verdade:

- **Efetividade real.** Quanto os agentes acertam quando avaliados por oráculos de segurança executáveis, e não só por testes funcionais? Em quais classes de CWE e níveis de complexidade eles falham?
- **Valor de cada camada.** Quanto a validação em camadas reduz a aceitação de patches plausíveis, mas inseguros, em comparação com validar só por testes funcionais? E o retorno dessas camadas melhora o reparo?
- **Valor do contexto.** Dar ao agente o fluxo de dados extraído pelo SAST aumenta a taxa de correção certa?
- **Modelo aberto ou comercial.** Como se comparam modelos de pesos abertos rodando localmente e modelos comerciais em acerto, custo e tempo? Isso pesa muito para empresas que não podem mandar código para fora.

A forma mais justa de responder isso é comparar configurações lado a lado, num estudo de ablação:

| Configuração | Descrição |
|---|---|
| **A** | LLM com um único prompt, sem ferramentas |
| **B** | Agente com ferramentas, sem validação |
| **C** | Agente validado apenas por testes funcionais |
| **D** | Abordagem completa: contexto, PoV e as quatro camadas |

Os benchmarks públicos já ajudam bastante, porque trazem CVEs reais preparadas em containers: o subconjunto executável do [PatchEval](https://arxiv.org/abs/2511.11019) e o [CVE-Bench](https://aclanthology.org/2025.naacl-long.212/). As métricas que fazem sentido são a taxa de reparo correto, a taxa de patches "plausíveis, mas inseguros", o *Security Repair Score* proposto por Al-Maamari (2026), o custo em tokens e tempo, e a quantidade de falsos positivos filtrados pelo PoV, tudo separado por classe de CWE.

Dois cuidados que não podem faltar em qualquer avaliação desse tipo:

- **Contaminação de dados.** Se a CVE e o patch oficial estavam na internet antes da data de corte do modelo, ele pode simplesmente ter "decorado" a resposta. Dar prioridade a CVEs publicadas depois do corte é obrigatório.
- **Não determinismo.** O mesmo agente, com o mesmo prompt, pode dar resultados diferentes. Cada configuração precisa rodar várias vezes, com a variação reportada. Um número único de "taxa de acerto" esconde muita coisa.

Para começar, faz sentido manter o escopo pequeno: projetos em **Python e JavaScript**, **Semgrep** como SAST e, sempre que possível, agentes e ferramentas open-source que já existem, como o OpenHands. Não falta agente no mercado. O que falta é avaliar com rigor o que eles realmente entregam.

## Conclusão

Agentes de IA vão corrigir vulnerabilidades no nosso pipeline, isso é questão de tempo. A pergunta é se a gente vai saber **quando confiar** nessas correções.

O que eu defendo aqui é simples: correção de segurança gerada por IA precisa ser tratada como qualquer código não confiável. Precisa de um teste que prove que a falha existia, de uma prova de que ela deixou de existir, de garantia de que nada quebrou e de um teste de segurança forte o bastante para perceber se alguém desfizer a correção. Sem isso, "testes verdes" e "alerta fechado" querem dizer muito pouco.

Se der certo, o ganho é grande: menos dívida de segurança, menos tempo de exposição e decisões baseadas em evidência, e não na confiança cega na IA nem na desconfiança automática. Nos próximos posts quero colocar isso em prática, com o ambiente de experimentação, os primeiros testes PoV gerados por agentes e os números que aparecerem, inclusive os que não forem bonitos.

## Referências

- AL-MAAMARI, A. *Why LLMs fail: a failure analysis and partial success measurement for automated security patch generation*. arXiv:2603.10072, 2026. <https://arxiv.org/abs/2603.10072>
- ANTHROPIC. *Model Context Protocol specification*. 2024. <https://modelcontextprotocol.io>
- BADER, J. et al. *Getafix: learning to fix bugs automatically*. OOPSLA, 2019. <https://arxiv.org/abs/1902.06111>
- DARPA. *AI Cyber Challenge (AIxCC) results*. 2025. <https://darpa.mil/news/2025/aixcc-results>
- GAMBLIN, J. *2024 CVE data review*. 2025. <https://jerrygamblin.com/2025/01/05/2024-cve-data-review/>
- GAMBLIN, J. *2025 CVE data review*. 2026. <https://jerrygamblin.com/2026/01/01/2025-cve-data-review/>
- JIA, Y.; HARMAN, M. *An analysis and survey of the development of mutation testing*. IEEE TSE, v. 37, n. 5, 2011. <https://discovery.ucl.ac.uk/id/eprint/10056704/>
- LE GOUES, C. et al. *GenProg: a generic method for automatic software repair*. IEEE TSE, v. 38, n. 1, 2012. <https://doi.org/10.1109/TSE.2011.104>
- MONPERRUS, M. *Automatic software repair: a bibliography*. ACM Computing Surveys, v. 51, n. 1, 2018. <https://arxiv.org/abs/1807.00515>
- QI, Z. et al. *An analysis of patch plausibility and correctness for generate-and-validate patch generation systems*. ISSTA, 2015. <https://dspace.mit.edu/handle/1721.1/101586>
- VERACODE. *State of Software Security 2025*. <https://www.veracode.com/wp-content/uploads/2025/02/State-of-Software-Security-2025.pdf>
- WANG, P.; LIU, X.; XIAO, C. *CVE-Bench: benchmarking LLM-based software engineering agent's ability to repair real-world CVE vulnerabilities*. NAACL, 2025. <https://aclanthology.org/2025.naacl-long.212/>
- WANG, X. et al. *OpenHands: an open platform for AI software developers as generalist agents*. ICLR, 2025. <https://arxiv.org/abs/2407.16741>
- WEI, Z. et al. *PatchEval: a new benchmark for evaluating LLMs on patching real-world vulnerabilities*. arXiv:2511.11019, 2025. <https://arxiv.org/abs/2511.11019>
- YANG, J. et al. *SWE-agent: agent-computer interfaces enable automated software engineering*. NeurIPS, 2024. <https://arxiv.org/abs/2405.15793>
- ZHANG, Y. et al. *Program vulnerability repair via inductive inference*. ISSTA, 2022. <https://doi.org/10.1145/3533767.3534387>
