// Portuguese strings of the slicing game (code stays English). The tutorial teaches the gesture,
// so the play screen keeps only the unarmed-swipe reminder (see hud.js).

export const TEXT = {
  tutorialTitle: 'Como jogar',
  skip: 'Pular',
  steps: [
    {
      head: 'Estique o indicador (ou indicador + médio) e feche o resto',
      lines: ['Só a ponta do dedo estendido corta.', 'Mão aberta ou punho fechado não cortam.'],
      hint: 'Faça o sinal e segure.',
    },
    {
      head: 'Corte com a ponta dos dedos',
      lines: ['Passe a ponta do dedo rápido', 'pelo objeto para cortá-lo.'],
      hint: 'Corte o objeto.',
    },
    {
      head: 'Não corte os comunicados!',
      lines: ['Comunicado da gerência = advertência.', 'Deixe o papel passar.'],
      hint: 'Deixe o comunicado passar.',
    },
  ],
  armed: 'Lâmina armada',
  unarmed: 'Lâmina desarmada',
  stepDone: 'Muito bem!',
  memoCut: 'Era um comunicado!',
  memoCutNote: 'Sem advertência no treino!',
  memoPassed: 'Isso! Deixe passar.',
  ready: 'Tudo pronto. Bom trabalho!',
  unarmedTitle: 'Feche a mão e aponte o indicador',
  unarmedLine: 'Só a ponta do dedo estendido corta.',
  over: { title: 'Você foi demitido!' },
};
