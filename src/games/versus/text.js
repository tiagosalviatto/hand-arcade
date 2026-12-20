// Portuguese strings of the online duel. The four signs are taught ONLY by the "?" help screen (SIGNS, shared
// with the spell duel); nothing written on the fight screen names a sign or describes a hand shape, so the
// words "Escudo" and "Café" are not used by any fight text below (the outcomes say "Defesa", "vida").
export { SIGNS, SIGN_ORDER } from '../spell/text.js';

const errors = {
  offline: 'O modo online está indisponível.',
  busy: 'Não foi possível criar a sala. Tente de novo.',
  full: 'Esta sala já está cheia.',
  version: 'O adversário usa outra versão do jogo.',
  noRoom: 'Sala não encontrada. Confira o código.',
  lost: 'A conexão com o adversário foi perdida.',
  peerLeft: 'O adversário saiu da partida.',
};

export const TEXT = {
  title: 'Duelo Online',
  create: 'Criar sala',
  join: 'Entrar na sala',
  help: '?',
  back: 'Voltar',
  exit: 'Sair',
  again: 'Revanche',
  offline: errors.offline,
  creating: 'Criando a sala…',
  waitingTitle: 'Sala criada!',
  waitingHint: 'Passe este código ao adversário',
  waitingWait: 'Aguardando o adversário…',
  joinTitle: 'Digite o código da sala',
  joinHint: 'Toque nos números com a pinça',
  del: 'Apagar',
  joining: 'Entrando na sala…',
  ready: 'Prepare-se!',
  go: 'Duelo!',
  you: 'VOCÊ',
  rival: 'ADVERSÁRIO',
  win: 'Vitória!',
  lose: 'Derrota…',
  draw: 'Empate!',
  againWaiting: 'Aguardando o adversário…',
  againPeer: 'O adversário quer revanche!',
  toMenu: 'Voltar ao menu',
  helpTitle: 'Os 4 sinais',
  helpResume: 'Faça o gesto de pinça para voltar',
  showHand: 'Mostre a mão',
  latency: 'Ping',
  wardBroken: 'Defesa quebrada',
  outcomes: {
    blocked: 'Bloqueado!',
    perfect: 'Defesa perfeita!',
    wardBroken: 'Defesa quebrada!',
    interrupted: 'Interrompido!',
    charge: '+1 carga',
    coffee: '+1 vida',
  },
  lock: { windup: 'Conjurando…', recover: 'Recuperando…', stun: 'Atordoado!' },
  errors,
};
