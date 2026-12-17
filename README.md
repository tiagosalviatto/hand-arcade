# Sala de Jogos (hand-arcade)

Três jogos de escritório retrô controlados só com a mão, pela webcam, direto no navegador.

- **Pedra, Papel, Tesoura** — melhor de três contra o computador.
- **Duelo com a Impressora** — bloqueie, contra-ataque e sobreviva ao toner.
- **Corte de Custos** — corte o hardware velho; três advertências do gerente e acabou.

## Como jogar

Abra a página, libere a câmera e mostre a mão. Aponte para um ícone e junte polegar e indicador (pinça) para abrir.
Sem câmera? Aperte `M` ou abra com `?input=mouse` para jogar com o mouse.

O vídeo da câmera é processado no seu navegador e não é enviado para lugar nenhum.

## Rodar localmente

```
python -m http.server 8765
```

e abra `http://localhost:8765`. Não há etapa de build nem dependências; o rastreamento de mão (MediaPipe) é baixado de CDN.

## Testes

```
node --test "tests/*.test.mjs"
```

## Estrutura

- `src/core` — rastreamento de mão (MediaPipe → estado da mão suavizado)
- `src/ui` — desktop, cursor, contorno da mão, ciclo de vida dos jogos
- `src/fx` — partículas, tremor de tela, hit-stop
- `src/games` — os três jogos
- `src/art` — sprites e sons, todos gerados em código
- `CONTRACTS.md`, `SPEC.md` — contratos entre módulos e regras dos jogos
- `proposta/` — protótipos e proposta visual do revamp
