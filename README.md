<div align="center">

<img src="docs/img/logo.svg" alt="Sala de Jogos (hand-arcade)" height="120">

### Uma sala de jogos retrô de escritório, jogada só com a mão, pela webcam, direto no navegador.

[![Jogar agora](https://img.shields.io/badge/jogar-agora-008080?style=for-the-badge)](https://tiagosalviatto.github.io/hand-arcade/)

![sem build](https://img.shields.io/badge/build-nenhum-000080)
![JavaScript puro](https://img.shields.io/badge/JavaScript-ES_modules-f7df1e?logo=javascript&logoColor=black)
![MediaPipe](https://img.shields.io/badge/MediaPipe-Gesture_Recognizer-0097a7)
![testes](https://img.shields.io/badge/testes-node_test-3c873a)
![Canvas 2D](https://img.shields.io/badge/Canvas-2D_1280x720-555555)
[![licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)](LICENSE)

[Jogar](#jogar-agora) · [Os jogos](#os-jogos) · [Controles](#controles-gerais) · [Como funciona](#como-funciona) · [Rodar localmente](#rodar-localmente) · [Estrutura](#estrutura-do-projeto)

<img src="docs/img/hero.png" alt="Os quatro cantos da Sala de Jogos: o desktop, Pedra Papel Tesoura, o duelo de feitiços e o corte de custos" width="880">

</div>

> **English, in short:** *Sala de Jogos* ("Game Room") is a browser arcade with a 90s office theme that you play with your bare hand in front of a webcam: no controller, no mouse. It runs Google MediaPipe's Gesture Recognizer in the page, has three games (rock-paper-scissors, a free-form spell duel against a possessed printer, and a fingertip slicing game), and ships with no build step and no asset files. The UI and the game text are in Brazilian Portuguese. Open the link above, allow the camera, and point.

## Jogar agora

**https://tiagosalviatto.github.io/hand-arcade/**

Você precisa de:

- uma **webcam** e um **navegador de desktop** (a calibração dos sinais foi feita no Chrome; os outros navegadores modernos não foram verificados);
- **boa luz** e a mão inteira à vista da câmera;
- **internet** na primeira carga: o modelo de rastreamento (MediaPipe) é baixado de CDN.

Abra a página, libere a câmera e mostre a mão. Aponte para um ícone e **junte polegar e indicador (pinça)** para abrir o jogo.

**Privacidade:** o vídeo é processado no seu navegador e não é enviado para lugar nenhum. O jogo só faz pedidos de rede para baixar a biblioteca e o modelo do MediaPipe (jsDelivr e Google Storage); não há envio de imagem, análise de uso nem armazenamento local.

**Sem câmera?** Aperte `M` ou abra com [`?input=mouse`](https://tiagosalviatto.github.io/hand-arcade/?input=mouse): o mouse vira a mão, o botão esquerdo vira a pinça e as teclas `1` a `5` escolhem o sinal.

## Os jogos

### Pedra, Papel, Tesoura

![Pedra, Papel, Tesoura: a mão do jogador à esquerda, o computador à direita e o resultado da rodada](docs/img/rps.png)

Melhor de três contra o computador. No "JO… KEN… PÔ!", abra a mão no PÔ: o jogo lê o seu sinal logo depois dele, em qualquer ângulo (de pé, deitado ou apontado para a câmera). Se não entender, a rodada repete sem custo; se empatar, também. Na primeira vez há um tutorial curto que pede cada sinal.

| Sinal | Mão | Jogada |
|---|---|---|
| Punho fechado | `fist` | Pedra |
| Mão aberta | `palm` | Papel |
| Indicador e médio em V | `victory` | Tesoura |

### Duelo de Feitiços

![Duelo de Feitiços: a mão do jogador com o anel do escudo, um feitiço em voo e a impressora furiosa](docs/img/spell.png)

Um duelo livre contra uma impressora possuída. Ninguém diz o que fazer: você escolhe, a qualquer momento, entre **concentrar**, **lançar**, **proteger-se** e **tomar café**. A impressora joga com os mesmos verbos e avisa o que vem com o corpo (animação e som), nunca com texto. Os quatro sinais são ensinados no tutorial inicial e ficam no botão `?` (o duelo congela enquanto a ajuda está aberta).

| Sinal | Mão | O que faz |
|---|---|---|
| Concentrar | punho | Acumula 1 nível de carga a cada 1,2 s, até 3. |
| Lançar | indicador apontando | Sem carga, uma faísca rápida (1 de dano). Com carga, um feitiço mais forte (2, 4 ou 9 de dano conforme o nível), que demora a sair. |
| Escudo | mão aberta | Bloqueia ataques e gasta fôlego; se acabar, o escudo quebra e fica indisponível por um tempo. Erguido na hora certa (não cedo demais), é um escudo perfeito: devolve 1 de dano e dá +1 de carga. |
| Café | joinha | Segure por 1,5 s para recuperar 1 vida. São 2 cafés por duelo. |

O triângulo do duelo: a faísca interrompe a concentração, o escudo bloqueia a faísca, o feitiço carregado quebra o escudo. Tomar um golpe zera a sua carga. Você começa com 5 vidas; a impressora tem 26 pontos e fica mais agressiva conforme perde vida.

São três fases, cada vilão com um golpe novo para aprender. Vencer uma fase libera a próxima (o progresso fica salvo no navegador) e o jogo passa a abrir numa tela de escolha de adversário.

| Fase | Vilão | Vida | O que muda |
|---|---|---|---|
| 1 | Impressora Possuída | 26 | o duelo básico |
| 2 | Monitor Amaldiçoado | 34 | mais rápido; **Rajada**: duas faíscas seguidas num só aviso |
| 3 | Servidor Sombrio | 38 | Rajada e **Reparo**: recupera vida se não for interrompido por um ataque |

![Ajuda do duelo com os quatro sinais: concentrar, lançar, escudo e café](docs/img/spell-tutorial.png)

> **Protótipo.** As regras e os números deste jogo ainda estão sendo ajustados. O equilíbrio foi calibrado com bots que imitam o tempo de reação humano e com uma rodada de calibração em câmera real (veja [Ferramentas](#ferramentas)); ainda falta jogo de verdade com mais gente.


### Duelo Online (protótipo)

O duelo de feitiços entre duas pessoas, cada uma na sua câmera. Um jogador cria a sala e recebe um **código de 4 dígitos**; o outro digita o código num teclado na tela (por pinça) e entra. Os mesmos quatro sinais valem para os dois lados, e a mão do adversário aparece espelhada à direita: ler o sinal dele é a única dica do que vem.

- Só os sinais trafegam pela rede; o vídeo nunca sai da máquina.
- Quem cria a sala simula a partida e aplica o próprio sinal com um pequeno atraso, para compensar a latência do convidado.
- A conexão usa o Supabase Realtime (canal de broadcast, sem servidor próprio). As credenciais públicas ficam em `src/config.js`.
- 14 de vida para cada um, partida de até 2 minutos. Um escudo erguido em reação bloqueia; erguido no último instante devolve o golpe; feitiço de nível 2 ou 3 quebra o escudo.

### Corte de Custos

![Corte de Custos: o rastro da lâmina atravessa as peças, com pedaços voando, e o gerente espia no canto](docs/img/slice.png)

Corte o hardware velho que voa pela tela. Os objetos entram **por baixo e por cima**, devagar no começo, e o ritmo sobe com o tempo. Cortar um **comunicado da gerência** é uma advertência; deixar uma peça de hardware cair pela borda de baixo também. **Três advertências e você está demitido.** Cortar três ou mais peças em 0,3 s dá pontos de bônus. A melhor pontuação vale só para a sessão (nada é gravado).

| Sinal | Mão | O que faz |
|---|---|---|
| Lâmina armada | indicador esticado (ou indicador + médio) com o resto da mão fechado | A **ponta do dedo** vira a lâmina: passe-a rápido pelo objeto para cortar. |
| Lâmina desarmada | mão aberta ou punho | Não corta, por mais rápido que se mova. |

![Tutorial do Corte de Custos: passo 2 de 3, com a lâmina armada e um disquete para cortar](docs/img/slice-tutorial.png)

### Chamada Oral

Conta de cabeça contra o relógio: o chefe escreve no quadro e você responde de 0 a 10 com os dedos das duas mãos. Errar não custa vida; deixar o tempo acabar, sim.

### Office Quizz

![Office Quizz: a pergunta no telão, os dois jogadores nas bancadas e o apresentador apontando para quem apertou o botão](docs/img/quiz.png)

Programa de auditório para **duas pessoas na mesma câmera**, lado a lado, cada uma com uma mão. As duas esperam de mão fechada: a pergunta aparece sozinha, depois as quatro opções, e só então o botão vale. Abrir antes queima a largada e trava o seu botão por 1,5 s.

| Sinal | Mão | O que faz |
|---|---|---|
| Esperar | punho | Libera a pergunta (as duas mãos precisam estar fechadas). |
| Apertar o botão | mão aberta | Quem abrir antes ganha a vez de responder. |
| Responder | 1 a 4 dedos | Segure por 0,6 s para travar a opção. |
| Usar as cartas | joinha | Na sua vez de responder, uma vez por partida: tira duas opções erradas e devolve 3 s. |
| Revanche | joinha | Na tela final, de qualquer um dos dois. |
| Sair do jogo | polegar para baixo | Segure por 1,6 s, em qualquer tela, qualquer um dos dois. |

As perguntas são de conhecimentos gerais: filmes, séries, desenhos, música, esportes, games, comida, bichos, ditados, história, Brasil e mundo. O banco tem mais de 230 e nunca repete o assunto em seguida.

**Toda pergunta vale 1 ponto**, da primeira à última: acertou, +1; apertou e errou, −1 (nunca abaixo de zero); roubou a do rival, +1. O que cresce é a dificuldade. Vence quem chegar a **10 com 2 de vantagem**; no 9 a 9, o jogo segue até alguém abrir dois. Na 40ª pergunta, quem estiver na frente vence.

A música de fundo muda com o momento (vinheta, pergunta aberta, vez de responder) e é sintetizada no navegador. A tecla `N` liga e desliga.

O jogador da esquerda da tela é sempre o 1. Sem câmera, os botões são as teclas `A` e `L`, as respostas `1` a `4` e as cartas `J`. As perguntas ficam em `src/games/quiz/questions.js`.

## Controles gerais

| Ação | Como |
|---|---|
| Mover o cursor | Mova a mão; o cursor segue o ponto médio entre o polegar e o indicador e se fecha conforme eles se aproximam. |
| Clicar | **Pinça**: junte polegar e indicador (no mouse: botão esquerdo). |
| Passar os jogos | Descanse a mão à esquerda ou à direita da tela: os jogos passam um a um, devagar (mais perto da borda, um pouco mais rápido). |
| Abrir um jogo | Pinça no jogo do meio, o maior. Pinça num jogo do lado traz ele para o meio. |
| Fechar o jogo | Pinça no botão **X** do canto superior direito, ou `Esc`. |
| Pular um tutorial | Pinça em **Pular**. Os tutoriais só aparecem na primeira partida de cada jogo; "Jogar de novo" não os repete. |
| `M` | Troca para o modo mouse. |
| `C` | Mostra ou esconde a janela da câmera (também há o botão **Câmera** na barra de tarefas). |
| `F` | Entra ou sai da tela cheia. |
| `Esc` | Volta ao desktop quando há um jogo aberto (em tela cheia, o primeiro `Esc` só sai da tela cheia). |

No modo mouse, as teclas `1` punho, `2` mão aberta, `3` V, `4` joinha, `5` indicador e `0` nada escolhem o sinal.

Parâmetros de URL:

| Parâmetro | Efeito |
|---|---|
| `?input=mouse` | Começa já no modo mouse, sem pedir a câmera. |
| `?game=` com `rps`, `spell`, `versus`, `slice`, `oral` ou `quiz` | Abre direto o jogo. |
| `?rodada=3` | O Office Quizz começa no bloco indicado (1 a 3). |
| `?motion=reduced` | Força o modo de movimento reduzido (o navegador já pede isso com `prefers-reduced-motion`). |

![O desktop da Sala de Jogos: três ícones, o cursor sobre um deles, a janela da câmera com o esqueleto da mão e a bandeja mostrando "Mão detectada"](docs/img/desktop.png)

## Recursos

- **Contorno da mão** sobre o jogo, desenhado a partir dos 21 pontos do MediaPipe, para você ver exatamente o que o computador está lendo.
- **Pausa automática**: se a mão some por mais de 1 s, o jogo congela e pede para você mostrar a mão de novo; ele só continua depois de 0,6 s de mão estável.
- **Janela da câmera** com a imagem espelhada, o esqueleto da mão (ossos e pontas dos dedos), o sinal lido e os quadros por segundo. A imagem só é desenhada na tela, nunca enviada nem gravada. Durante um jogo ela abre sozinha quando algo falha (mão perdida ou reconectada, sinal não reconhecido, câmera travada ou lenta, conexão fraca no duelo online) e diz qual é o problema.
- **Tutoriais interativos** nos três jogos: você faz o sinal pedido, com o contorno de exemplo na tela, e nada pode ser perdido durante o treino.
- **Motor de efeitos** próprio: partículas, anéis, tremor de tela, hit-stop, flashes e textos flutuantes, com teto de partículas.
- **Nenhum arquivo de imagem ou de som no jogo**: os sprites em pixel art são desenhados com chamadas de Canvas e os 26 sons são sintetizados com WebAudio.
- **Movimento reduzido**: sem tremor nem hit-stop, metade das partículas e flashes limitados.
- **Falhas tratadas**: câmera negada, em uso ou ausente, ou falha ao baixar o MediaPipe, mostram uma explicação em português e um botão para continuar com o mouse.

## Como funciona

```mermaid
flowchart LR
    cam[Webcam] --> mp[MediaPipe<br/>Gesture Recognizer]
    mouse[Mouse<br/>modo sem câmera] --> tr
    mp --> tr[Tracker<br/>suavização, histerese da pinça,<br/>debounce de pose, lâmina do dedo]
    tr --> hs[HandState]
    hs --> shell[Shell<br/>desktop, ciclo de vida, fx,<br/>contorno, pausa, câmera]
    shell --> g1[Pedra, Papel, Tesoura]
    shell --> g2[Duelo de Feitiços]
    shell --> g3[Corte de Custos]
```

1. **Fonte**: a câmera (MediaPipe Gesture Recognizer, até 2 mãos, GPU com recuo para CPU) ou o mouse entregam quadros brutos: 21 pontos da mão e o nome do gesto.
2. **Tracker** (`src/core/tracker.js`, lógica pura): suaviza a posição com um filtro One Euro, aplica histerese na pinça, faz debounce da pose e calcula a **lâmina do dedo** (a ponta do indicador, ou o ponto médio entre indicador e médio, quando os outros dedos estão fechados). A saída é sempre um `HandState`.
3. **Shell** (`src/main.js`, `src/ui/`): desktop, cursor, abrir e fechar jogos, pausa automática, contorno da mão, janela da câmera e o motor de efeitos.
4. **Jogos** (`src/games/`): cada um recebe `update(dt, hand)` e `draw(g)` e não sabe nada sobre câmera.

**Contrato primeiro.** [`CONTRACTS.md`](CONTRACTS.md) define como os módulos conversam (o `HandState`, a interface de jogo, o kit de UI, o motor de efeitos) e [`SPEC.md`](SPEC.md) define as regras dos jogos. O código foi escrito contra esses dois arquivos.

**Lógica determinística.** Os jogos nunca leem o relógio nem `Math.random`: o tempo vem do `dt` e o acaso de um `rng` injetado. Por isso a suíte, com mais de 400 testes, roda em Node, sem navegador, usando um canvas falso, mãos sintéticas e um `rng` com semente. Os bots de equilíbrio do duelo usam o mesmo mecanismo.

## Rodar localmente

Não há build nem dependências (o MediaPipe é baixado de CDN em tempo de execução). Qualquer servidor estático serve:

```bash
python -m http.server 8765
```

e abra `http://localhost:8765`. A câmera só funciona em `localhost` ou em HTTPS.

## Testes

Precisa de Node 24:

```bash
node --test "tests/*.test.mjs"
```

Em 17/12/2026 a suíte tinha 405 testes, todos passando.

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| [`tools/calibra.html`](https://tiagosalviatto.github.io/hand-arcade/tools/calibra.html) | Calibração dos sinais de mão com a sua câmera, em cerca de 2 minutos. Mede, para os quatro sinais do duelo, a taxa de acerto, o tempo de confirmação, o tempo de troca entre sinais e os falsos disparos com a mão em repouso, e dá um veredito por sinal. Nada sai do navegador; o relatório só vai a algum lugar se você copiá-lo. |
| [`tools/gallery.html`](https://tiagosalviatto.github.io/hand-arcade/tools/gallery.html) | Galeria de todos os sprites (e das metades de corte) e botões para ouvir cada som. |
| `node tools/spell-bots.mjs` | Bots que lutam o duelo de feitiços com um modelo humano de tempo de reação, para medir o equilíbrio. Aceita `--seeds=100` e `--rows='regex'`; `TUNE='{"printerHp":18}'` sobrescreve valores do `TUNING`. |

## Estrutura do projeto

```text
index.html            página única: um <canvas> 1280x720
css/desktop.css       ajuste do canvas à janela
src/
  main.js             entrada do navegador: laço, pausa automática, atalhos
  core/               rastreamento: tracker puro, HandState, fontes (camera, mouse, replay)
  ui/                 desktop, cursor, contorno da mão, câmera, ciclo de vida, kit Win95
  fx/                 partículas, tremor, hit-stop, easings
  art/                sprites (Canvas) e sons (WebAudio), tudo gerado em código
  games/
    rps.js  spell.js  slice.js    as regras de cada jogo e o seu TUNING
    rps/  spell/  slice/          visual, HUD e tutorial de cada um
    index.js                      registro dos jogos
tests/                suíte do node:test (12 arquivos de teste + helpers)
tools/                calibra.html, gallery.html, spell-bots.mjs
proposta/             pesquisa, protótipos animados e página de validação do revamp
CONTRACTS.md          contratos entre módulos
SPEC.md               regras dos jogos
```

## Estado e próximos passos

**Sólido:** o rastreamento e o desktop, o Pedra, Papel, Tesoura e o Corte de Custos, todos com tutorial e cobertos por testes. A lógica dos três jogos é testada sem navegador.

**Protótipo:** o Duelo de Feitiços. O equilíbrio saiu de bots e de uma rodada de calibração; naquela rodada, a troca entre sinais levou cerca de 1,1 s da dica à confirmação e o joinha foi lido como mão aberta em 21% dos quadros, então os tempos do duelo são generosos de propósito. Há um ponto fraco conhecido no `SPEC.md` (seção 4): com tempo de reação lento, jogar só de faíscas com defesa supera ligeiramente jogar carregado.

**Limites conhecidos:**

- os sons são sintetizados e servem de rascunho; não há trilha;
- só navegadores de desktop; celular e touch não são suportados;
- a melhor pontuação do Corte de Custos vale apenas para a sessão;
- o reconhecimento depende de luz e do enquadramento da mão; o contorno e a janela da câmera existem para ajudar a ajustar isso.

**Próximos passos naturais:** testar o duelo com mais gente e ajustar o `TUNING`; melhorar a leitura do joinha.

## Créditos

- Rastreamento de mão: [MediaPipe Tasks Vision](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer) (Google), Gesture Recognizer.
- Feito com o [Claude Code](https://claude.com/claude-code); os commits trazem o co-autor.
- A [pesquisa que orientou o revamp de experiência](https://tiagosalviatto.github.io/hand-arcade/proposta/) (diretrizes de interface do Kinect, Fruit Ninja Kinect, Dance Central, diretrizes de hand tracking e game feel) está em `proposta/`.

## Licença

[MIT](LICENSE). Use, modifique e redistribua à vontade, mantendo o aviso de copyright.

O MediaPipe, baixado de CDN em tempo de execução, tem licença própria (Apache 2.0) e não faz parte deste repositório.
