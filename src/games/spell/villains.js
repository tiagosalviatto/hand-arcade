// The villains of the spell duel, in stage order. Rules data only (no drawing): CONTRACTS.md "v6".
// `tuning` is merged over TUNING (src/games/spell.js) for the fight against that villain: { ...TUNING, ...tuning }.
// `weights` inside `tuning` replaces the whole weights table.
export const VILLAINS = [
  {
    id: 'printer',
    name: 'IMPRESSORA',
    title: 'Impressora Possuída',
    intro: 'A impressora foi possuída!',
    word: 'POSSUÍDA',
    win: { title: 'Você exorcizou a impressora!', lines: ['Feitiços bem lançados.', 'Mas algo piscou no monitor…'] },
    lose: { title: 'A impressora venceu…', lines: ['Você foi vencido pelo toner.', 'Tente de novo!'] },
    tuning: {},
  },
  {
    id: 'monitor',
    name: 'MONITOR',
    title: 'Monitor Amaldiçoado',
    intro: 'O monitor ganhou vida!',
    word: 'TELA AZUL',
    win: { title: 'Você desligou o monitor!', lines: ['A tela apagou de vez.', 'Um zumbido vem da sala do servidor…'] },
    lose: { title: 'O monitor venceu…', lines: ['Você travou na tela azul.', 'Tente de novo!'] },
    // Stage 2: more HP, shorter gaps and tells, and the Rajada (burst). Numbers tuned with tools/spell-bots.mjs --stage=2.
    tuning: {
      printerHp: 34,
      moodAngryHp: 16,
      moodFuriousHp: 8,
      idleGap: { calm: 1.15, angry: 0.85, furious: 0.55 },
      printerSparkWindup: 0.9,
      printerBlastWindup: 1.3,
      printerFlight: 0.8,       // shots arrive sooner: a slow sign switch (gather -> ward is 1.5x) no longer fits in tell + flight
      burstWindup: 1.0,
      burstGap: 0.6,
      burstCount: 2,
      weights: {
        calm: { gather: 40, spark: 30, ward: 25, blast: 50, burst: 20, blastMinCharge: 2 },
        angry: { gather: 35, spark: 40, ward: 20, blast: 60, burst: 25, blastMinCharge: 1 },
        furious: { gather: 25, spark: 45, ward: 20, blast: 80, burst: 30, blastMinCharge: 1 },
      },
    },
  },
  {
    id: 'server',
    name: 'SERVIDOR',
    title: 'Servidor Sombrio',
    intro: 'O servidor despertou!',
    word: 'ROOT',
    win: { title: 'Você salvou o escritório!', lines: ['O servidor foi reiniciado.', 'Todos os vilões foram vencidos!'] },
    lose: { title: 'O servidor venceu…', lines: ['Conexão encerrada à força.', 'Tente de novo!'] },
    // Stage 3: the most HP, reads the player more often, Rajada and Reparo. Numbers tuned with tools/spell-bots.mjs --stage=3.
    tuning: {
      printerHp: 38,
      moodAngryHp: 20,
      moodFuriousHp: 10,
      idleGap: { calm: 1.0, angry: 0.72, furious: 0.5 },
      printerFlight: 0.85,
      printerSparkWindup: 0.85,
      printerBlastWindup: 1.2,
      burstWindup: 0.95,
      burstGap: 0.55,
      burstCount: 2,
      repairTime: 2.4,
      repairHeal: 4,
      repairMax: 3,
      readChance: { calm: 0.6, angry: 0.75, furious: 0.9 },
      releaseChance: { calm: 0.4, angry: 0.55, furious: 0.7 },
      weights: {
        calm: { gather: 35, spark: 30, ward: 25, blast: 50, burst: 25, repair: 30, blastMinCharge: 2 },
        angry: { gather: 30, spark: 40, ward: 20, blast: 60, burst: 30, repair: 40, blastMinCharge: 1 },
        furious: { gather: 20, spark: 45, ward: 20, blast: 80, burst: 35, repair: 50, blastMinCharge: 1 },
      },
    },
  },
];

export function villainAt(stage) {
  return VILLAINS[Math.max(0, Math.min(VILLAINS.length - 1, stage | 0))];
}
