// Portuguese strings of the spell duel. The four signs are taught ONLY by the tutorial and the "?" help
// overlay (both use SIGNS); the fight screen never names a sign to use next.

export const SIGN_ORDER = ['gather', 'cast', 'ward', 'mend'];

// pose: the ghost.poseHand name that draws the sign. fingers: fingers to highlight on the demo outline.
export const SIGNS = {
  gather: {
    name: 'Concentrar', hand: 'Punho fechado', pose: 'fist', fingers: [], color: '#ffb040',
    lines: ['Acumula carga:', '1 nível por segundo', '(até 3).'],
  },
  cast: {
    name: 'Lançar', hand: 'Dedo apontando', pose: 'point', fingers: ['index'], color: '#7ad8f8',
    lines: ['Sem carga: faísca rápida.', 'Com carga: feitiço forte,', 'mas demora a sair.'],
  },
  ward: {
    name: 'Escudo', hand: 'Mão aberta', pose: 'palm', fingers: [], color: '#6aa8ff',
    lines: ['Bloqueia ataques e gasta', 'fôlego. Erguido na hora', 'certa, devolve o golpe.'],
  },
  mend: {
    name: 'Café', hand: 'Joinha', pose: 'thumb_up', fingers: ['thumb'], color: '#7dffa0',
    lines: ['Segure para recuperar', '1 vida. Você tem', '2 cafés.'],
  },
};

export const TEXT = {
  you: 'VOCÊ',
  printer: 'IMPRESSORA',
  help: '?',
  skip: 'Pular',
  intro: 'A impressora foi possuída!',
  go: 'Duelo!',
  showHand: 'Mostre a mão',
  noHand: 'Nenhuma mão',
  tutorialTitle: 'Aprenda os 4 sinais',
  tutorialHint: 'Faça o sinal e segure.',
  tutorialDone: 'Pronto!',
  helpTitle: 'Os 4 sinais',
  helpResume: 'Faça o gesto de pinça para voltar ao duelo',
  outcomes: {
    blocked: 'Bloqueado!',
    absorbed: 'Absorvido!',
    perfect: 'Escudo perfeito!',
    wardBroken: 'Escudo quebrado!',
    interrupted: 'Interrompido!',
    charge: '+1 carga',
    coffee: '+1 vida',
    repaired: 'Reparado!',
    repairStopped: 'Reparo interrompido!',
  },
  stage: 'Fase',                       // "Fase 2 de 3"
  stageOf: 'de',
  selectTitle: 'Escolha o adversário',
  selectHint: 'Faça a pinça sobre um adversário',
  locked: 'Bloqueado',
  lockedHint: 'Vença a fase anterior',
  unlocked: 'Nova fase liberada!',
  next: 'Próxima fase',
  retry: 'Tentar de novo',
  again: 'Jogar de novo',
  lock: { windup: 'Conjurando…', recover: 'Recuperando…', stun: 'Atordoado!' },
  wardBroken: 'Escudo quebrado',
  coffees: 'Cafés',
  win: { title: 'Você exorcizou a impressora!', lines: ['Feitiços bem lançados.', 'O escritório está salvo!'] },
  lose: { title: 'A impressora venceu…', lines: ['Você foi vencido pelo toner.', 'Tente de novo!'] },
};
