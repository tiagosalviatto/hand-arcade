# Hand Arcade — Game specs

Intent: have fun while experimenting with hand tracking. Light MVP. Theme: 90s/2000s office.
All numbers below are defaults and must live in each game's exported `TUNING`.

Every game: `state.phase` ends at `'over'`; the end screen offers "Jogar de novo" / "Sair" (see CONTRACTS.md).

---

## 1. Pedra, Papel, Tesoura (`rps`) — best of 3 against the computer

Poses: `fist` = pedra, `palm` = papel, `victory` = tesoura.

Phases:

1. `intro` — 1.5 s, "Mostre a mão para a câmera".
2. `countdown` — "JO…", "KEN…" (0.8 s each, `countdown` sound each).
3. `capture` — "PÔ!" (`go` sound). Players keep the fist closed until the PÔ, so the hand is read AFTER it, for 0.9 s
   (`captureTime`), with a short build-up on screen. Every frame votes for a sign and recent frames weigh more; the window
   stretches up to 1.4 s (`captureMax`) while the hand is still changing or unclear.
   The sign comes from the fingers (`src/games/rps/sign.js`: how straight each finger is and how far its tip reaches, on
   the 3D points `hand.world`), so a hand held sideways or pointed at the camera is read like an upright one. MediaPipe's label
   only weighs in as a second opinion; without landmarks (mouse) `hand.pose` is used. The computer's move is `floor(rng() * 3)`
   mapped to `['fist','palm','victory']`, drawn when the window closes.
   - Unreadable sign or no hand -> phase `retry` for 1.2 s ("Não entendi. De novo!"), then back to `countdown`.
     No score change, round number unchanged.
4. `reveal` — 2.0 s showing both moves and the round result (`win`/`lose`/`draw` sound).
   Draw: no score change, same round replays. Otherwise the winner's score +1.
5. First to **2** wins -> `over` with `winner: 'player' | 'cpu'`.

`state`: `{ phase, round, playerScore, cpuScore, playerMove, cpuMove, lastResult, winner }`
(`lastResult`: `'win' | 'lose' | 'draw' | null` from the player's point of view.)

Required tests (`tests/rps.test.mjs`): player wins 2-0; cpu wins 2-0; a draw does not change the score;
an unreadable pose goes to `retry` and does not change score or round; end-screen `'again'` resets to round 1,
0-0; end-screen `'exit'` calls `ctx.exit()`.

---

## 2. Duelo com a Impressora (`duel`) — RETIRED (replaced by section 4, `spell`; kept here for history)

Player HP 5. Printer HP 12. The printer loops: `idle` gap -> `telegraph` -> `resolve`.

| Attack id | Telegraph shows | Counter | If countered | If not |
|---|---|---|---|---|
| `jam` (40%) | Paper barrage warming up, hint "PUNHO = Firewall" | `fist` with `poseHeld >= 0.3` at the instant the telegraph ends | Blocked, no damage (`block`) | Player -1 HP (`hurt`) |
| `toner` (35%) | Charging toner blast, hint "MÃO ABERTA = Interromper" | `palm` with `poseHeld >= 0.5` at any time during the telegraph | Attack cancelled immediately, printer -2 HP (`blast`) | Player -1 HP at the end (`hurt`) |
| `tray` (25%) | Tray open = weak spot, hint "V = Tiro duplo" | `victory` with `poseHeld >= 0.5` at any time during the telegraph | Printer -3 HP immediately (`hit`) | Nothing; opportunity missed |

- Attack choice uses `ctx.rng()` with the weights above; `tray` never happens twice in a row.
- Timings by printer HP: HP > 6: telegraph 1.5 s, gap 1.2 s. HP <= 6: 1.2 s / 0.8 s. HP <= 3: 1.0 s / 0.6 s.
- `resolve` lasts 0.6 s and shows the outcome; then `idle`.
- Heal: `thumb_up` with `poseHeld >= 1.0` during `idle` or `telegraph` -> player +1 HP (max 5), `heal` sound,
  then a 6 s cooldown. It does not cancel or counter the current attack.
- `intro` lasts 2.0 s ("A impressora foi possuída!"). Printer HP <= 0 -> `over`, `winner: 'player'`.
  Player HP <= 0 -> `over`, `winner: 'printer'`.

`state`: `{ phase, playerHp, printerHp, attack, winner, lastOutcome, healCooldown }`
(`attack`: `'jam' | 'toner' | 'tray' | null`; `lastOutcome`: `'blocked' | 'interrupted' | 'crit' | 'hurt' | 'missed' | null`.)

Required tests (`tests/duel.test.mjs`): a scripted perfect player wins; an idle player (no hand) loses;
each attack's counter works and each un-countered outcome is correct; `tray` never repeats back to back
(run 200 attacks with a seeded rng); heal respects max HP and the cooldown; timings change at HP 6 and 3;
end-screen actions work.

---

## 3. Corte de Custos (`slice`) — endless slicing game

Office hardware is thrown up from the bottom of the screen; cut it with a fast hand swipe.

- Items: `floppy`, `crt`, `mouse`, `pager`, `stapler`, `cdrom`, `keyboard`, `mug`. Hazard: `memo`
  ("Comunicado da Gerência").
- Physics: spawn just below the bottom edge at a random x in the middle 70% of the screen, with upward
  velocity that peaks between 25% and 60% of the screen height, small sideways drift, constant gravity,
  slow rotation.
- Draw size 110 px; **hit radius 64 px** (deliberately generous).
- Slicing: for every tracked hand (`hand.hands`), when its `speed >= 1.2` (normalized units/s), test the
  **segment** from its previous position to its current position against each item's circle
  (segment-circle intersection — do not test only the current point; at 30 fps fast swipes skip over items).
  A slow hand never cuts.
- Cutting hardware: +1 point, `slice` sound, the item splits into two halves that fall away
  (`art.draw(..., { half })`). Three or more items cut within 0.3 s: bonus points equal to the count, `combo` sound.
- Cutting a `memo`: +1 advertência (`memo` + `strike` sounds), the memo disappears.
- Hardware that falls back below the bottom edge uncut: +1 advertência (`miss` sound).
  Controlled by `TUNING.missCountsAsStrike = true`. A `memo` that falls uncut costs nothing.
- Difficulty ramps with elapsed play time: spawn interval 1.2 s -> 0.45 s over 90 s; memo probability
  12% -> 25% over 90 s; after 30 s spawns may come in groups of 2, after 60 s groups of up to 3.
- **3 advertências -> `over`.** End screen shows score and the best score of this session.
- HUD: score (top-left), three `warning` markers (top-right, filled as strikes accumulate), drawn with the kit.
- A short blade trail follows each fast-moving hand.

`state`: `{ phase, score, strikes, best, time, items }`
(`phase`: `'play' | 'over'`; `items`: array of `{ kind, x, y, cut }` for the live items.)

Required tests (`tests/slice.test.mjs`): a fast swipe through an item cuts it and scores; a slow hand over
an item does not cut; a fast swipe whose two sample points straddle an item (neither point inside the
circle) still cuts it; cutting a memo adds a strike and no score; an uncut item falling out adds a strike;
an uncut memo falling out does not; 3 strikes -> `over`; combo bonus; difficulty values at t=0, 45, 90, 120 s;
end-screen actions; a 2-minute simulation at 60 updates/s with draw calls finishes in under 3 s in Node.

---

## 4. Duelo de Feitiços (`spell`) — PROTOTYPE of the free-form duel (mechanics first)

Same opponent as section 2 (the possessed printer), new combat: nobody tells the player what to do. The player
is free at any moment to concentrate, cast, shield or heal with four hand signs. The printer plays with the
same verbs and announces them with its BODY (animation and sound), never with text naming the counter.
Section 2 (`duel`) stays in the room unchanged so both can be compared.

### Signs (`readSign(hand) -> 'gather' | 'cast' | 'ward' | 'mend' | 'none'`, exported, pure)

| Sign | Hand | Read as |
|---|---|---|
| `gather` Concentrar | fist | `hand.pose === 'fist'` |
| `ward` Escudo | open palm | `hand.pose === 'palm'` |
| `mend` Café | thumb up | `hand.pose === 'thumb_up'` |
| `cast` Lançar | index pointing | with landmarks: `hand.point.active` and pose not `fist`/`palm`/`thumb_up`; without landmarks (mouse): `hand.pose === 'point'` |

No hand -> `none`. A sign is **committed** once it has been read continuously for `signHold` (0.2 s). All rules
below use the committed sign. (The game keeps its own timer; do not rely on `poseHeld`, `cast` is not a pose.)

### Player (HP 5, charge 0..3, ward stamina, 2 coffees)

- **Concentrar**: while `gather` is committed and the player is free, every `gatherTime` (1.0 s) adds 1 charge (max 3).
  Partial progress is kept only while the sign is held.
- **Lançar**: fires on the moment `cast` becomes committed (an edge: to fire again the sign must drop and return).
  - charge 0 -> **faísca**: projectile launched at once, flight `flightTime` (0.35 s), 1 damage, then `sparkRecover` (0.5 s) locked.
  - charge 1/2/3 -> **feitiço**: wind-up `castWindup` (0.6 s), then projectile, damage 2 / 4 / 7, charge returns to 0,
    then `spellRecover` (0.7 s) locked. Taking damage during the wind-up cancels it and the charge is lost.
- **Escudo**: while `ward` is committed, the player is free and the ward is not broken, the ward is up and stamina
  drains 1 per second from `wardStamina` (1.5 s). Not warding: regenerates `wardRegen` (0.5 per second). At 0 the ward
  **breaks**: unusable for `wardBreakCooldown` (2.0 s), then stamina restarts full.
  - A hit arriving on a ward: blocked, no damage.
  - **Perfect ward**: the ward went up at most `perfectWindow` (0.35 s) before the impact -> blocked, the printer takes 1 damage (reflect), player +1 charge.
  - A printer blast of level >= 2 **breaks** a non-perfect ward and deals its damage minus 1 (minimum 1).
- **Café**: `mend` committed and held for `mendTime` (1.5 s) while free, HP < 5 and coffees left -> +1 HP, one coffee used.
  Releasing the sign or being hit resets the progress.
- **Being hit**: HP down, ALL charge lost, wind-up / coffee cancelled, `hitStun` (0.3 s) during which nothing can start.
- While locked (wind-up, recover, stun) no other action starts; a ward cannot be raised during a wind-up.

### Printer (HP 12, charge 0..3) — states `idle | gather | spark | blast | ward | stun`

- `gather`: visible concentration, +1 charge per `printerGatherTime` (1.1 s).
- `spark`: wind-up `printerSparkWindup` (0.5 s), then a projectile, flight `printerFlight` (0.45 s), 1 damage.
- `blast` (needs charge >= 1): wind-up `printerBlastWindup` (0.9 s), projectile, damage = charge level (1 / 2 / 3), charge back to 0.
- `ward`: tray shield up for `printerWardTime` (1.2 s), then unusable for `printerWardCooldown` (2.5 s). It blocks a faísca
  and a level-1 feitiço. A feitiço of level >= 2 breaks it and deals full damage.
- Hit while in `gather` or in a `blast` wind-up: interrupted, charge lost, `stun` `printerStun` (0.4 s).
- Damage it takes otherwise: HP down, no interruption of a `spark` already winding up.

The triangle: faísca interrupts concentration; a ward blocks faísca; a charged spell breaks a ward.

### Printer AI (all randomness from `ctx.rng()`, one decision at the end of each action)

- Three moods by printer HP: `calm` (HP > 8), `angry` (HP 5..8), `furious` (HP <= 4). Idle gap between actions
  `1.0 / 0.7 / 0.45 s`.
- Base weights (gather / spark / ward / blast when charged): calm `40/35/25` (+blast 50 when charge >= 2),
  angry `35/45/20` (+blast 60 when charge >= 1), furious `25/55/20` (+blast 80 when charge >= 1). `ward` weight is 0 during its cooldown.
- Partial reading of the player, checked at decision time, each with probability `readChance` `0.5 / 0.65 / 0.8` by mood:
  player is concentrating or has been idle >= 2 s -> choose `spark`; player has held the ward for the last 1 s -> choose
  `gather` (or `blast` if charged level >= 2).
- While in `gather`, at each completed charge it re-decides: release (`blast`) with probability `0.3 / 0.45 / 0.6`
  (always at charge 3), else keep gathering.
- It never reacts faster than `aiReaction` (0.5 s) to a change in what the player does.

### Phases, help and `state`

- `tutorial` (only the first `start()` of a game instance; "Jogar de novo" skips it): four steps, each asks for one
  sign held `tutorialHold` (0.6 s) and shows what it does; a "Pular" button (pinch) skips. Then `intro` (1.5 s) -> `fight` -> `over`.
- A "?" help button (top-left, pinch): toggles phase `help`, which freezes the fight and shows the four signs. Pinch again resumes.
- `state`: `{ phase, playerHp, printerHp, charge, wardStamina, wardBroken, wardUp, coffees, playerAction, sign,
  printerState, printerCharge, mood, winner }` (`playerAction`: `'free' | 'windup' | 'recover' | 'stun'`; `winner`: `'player' | 'printer' | null`).
- End: printer HP <= 0 -> `over`, winner `player`; player HP <= 0 -> `over`, winner `printer`. End screen and end guard as in every game.

### On-screen feedback (mechanics need it to be playable; polish comes later)

The player's live hand outline with: a ring showing the sign being read and the commit progress, charge pips, the ward
stamina arc, the coffee count. The printer's intent is shown by the rig (existing `src/games/duel/printer.js` expressions:
`charging` while gathering, `angry` for a spark wind-up, `enraged` for a blast wind-up, `open` for its ward, `hurt`/`dizzy`
when interrupted) plus a growing glow per charge level. Projectiles are visible in flight so a perfect ward can be timed.

Required tests (`tests/spell.test.mjs`): `readSign` table incl. mouse fallback and commit time; gather gives 1 charge per
second up to 3; faísca does 1 damage and needs a fresh sign edge to repeat; spell damage 2/4/7 after the wind-up and charge
resets; being hit loses charge and cancels a wind-up; ward blocks, drains, breaks, cools down and regenerates; perfect ward
reflects 1 and gives a charge; a level >= 2 blast breaks a normal ward (damage - 1) but not a perfect one; coffee heals after
1.5 s, max 2, cancelled by a hit; printer ward blocks faísca and level 1, breaks to level >= 2; interrupting the printer's
gather / blast wind-up removes its charge; mood thresholds and idle gaps; AI weights with a fixed rng; ward weight 0 on
cooldown; tutorial flow and skip; help freezes the fight; an idle player loses; a scripted sensible player wins; `update(0)`
changes nothing; draw never throws in any phase with `fakeG()`; no clock / Math.random; end-screen actions.

### Section 4 — rebalance after bot runs (these values override the ones above)

Bot runs (`node tools/spell-bots.mjs`, 50 seeds) showed the first numbers were broken: spamming faíscas won 86% of fights and
concentrating never paid. Shipped values and rules now:

- `printerHp` 16; `sparkRecover` 1.2; `spellDamage` 2 / 3 / 6; `printerFlight` 0.6; `perfectWindow` 0.55; `printerWardCooldown` 1.5.
- **Absorvido**: a player faísca that lands on the printer's ward gives the printer +1 charge (a level-1 feitiço is only blocked).
- AI reading: >= 2 faíscas from the player in the last 3 s -> the printer chooses `ward` (same `readChance`, skipped on cooldown).
- **Perfect ward** = the ward went up after the printer's projectile left it; a ward already held from the wind-up is a normal block.
- **Gather grace**: partial concentration survives up to 1.0 s of `ward` / `none`, so concentrate -> block -> concentrate continues.
- Result (bots, not humans): spark spam 22%, charging without defence 0%, a reactive player with 0.30 s lag who concentrates to 3
  wins ~100% in ~23 s, the same player with 0.45 s lag 22%; pure turtle and idle 0%.
  The outcome is very sensitive to `printerFlight` versus the player's real reaction + recognition delay: tune it with real play.

### Section 4 — retune to measured human timings (overrides everything above; `TUNING` in `src/games/spell.js` is authoritative)

A calibration run with a real camera (tools/calibra.html) measured about 1.1 s from a cue to a new committed sign
(fist -> palm 1.7 s median), thumb-up read as palm in 21% of frames, 9% dropout frames on `cast`. The game was retuned
with bots that switch signs at 0.8 / 1.1 / 1.4 s (`node tools/spell-bots.mjs`):

- Tells and flights: spark tell 1.0 s, blast tell 1.4 s, printer projectile flight 1.0 s; player flight 0.5 s, `castWindup` 0.9, `spellRecover` 1.0.
- `perfectWindow` 0.9: perfect ward = "not raised too early" (raise it when you see the tell, not before); a ward held from before the tell is a normal block.
- `printerHp` 26 (angry from 13, furious from 6), `spellDamage` 2 / 4 / 9, `gatherTime` 1.2, `gatherGrace` 2.5, `wardStamina` 3.0,
  `wardBreakCooldown` 3.0, `hitStun` 0.5, idle gaps 1.2 / 0.9 / 0.6, `aiReaction` 1.0.
- `mendGrace` 0.6: coffee progress pauses instead of resetting when the sign flickers; a `ward` read during the grace does not raise the ward.
- `signDropGrace` 0.15: a committed sign survives short `none` dropouts; the `cast` edge does not re-fire from them.
- A sign read for under 0.3 s shows no label or effect.
- Bots (100 seeds): anticipating player 85% / 71% / 34% wins at 0.8 / 1.1 / 1.4 s, median fight ~49 s at 1.1 s; reacting only to the
  projectile launch 12% / 0% / 0%; spark spam <= 3%; charging undefended <= 1%; turtle and idle 0%.
  Known gap: at 1.4 s spark-only-with-defence (40%) edges out charged play (34%).

---

## 5. Tutorials (RPS and Slicing) and Slicing v3

### 5.1 Tutorial phase (both games; same pattern as `spell`)

- The first `start()` of a game instance enters `phase: 'tutorial'`; "Jogar de novo" (and any later `start()`) skips it.
- The game object gains `skipTutorial()` (additive): jumps straight to the normal first phase. A "Pular" button (pinch) calls it.
- Steps are interactive: the player DOES the thing once, with the hand outline of the required sign shown
  (`ctx.ghost.poseHand` + `placeHand` + `draw`), a short Portuguese line, and a hold-progress bar. Nothing can be lost in the tutorial.
- `state` gains `tutorialStep` (0-based, `-1` outside the tutorial).

**RPS** steps: (0) Pedra: hold `fist` `tutorialHold` (0.6 s); (1) Papel: hold `palm`; (2) Tesoura: hold `victory`;
(3) "Mostre o sinal no PÔ! — melhor de 3": an animated JO-KEN-PÔ demo beat, continues on its own after 3 s. Then `intro` as today.

**Slicing** steps: (0) "Estique o indicador (ou indicador + médio) e feche o resto": blade armed (`point.active`) for 0.6 s;
(1) "Corte com a ponta dos dedos": a practice item floats in the middle of the screen (no gravity, gentle bob) until it is cut;
(2) "Não corte os comunicados!": a memo floats by for 3 s; cutting it only shows "Era um comunicado!" (no strike), then continue.
Then `play` with a clean slate (score 0, strikes 0, time 0).

### 5.2 Slicing v3 — use the whole screen (replaces the physics and size lines of section 3)

Problem reported by the player: items only came from the bottom, barely rose and were already falling; no time to cut; the screen was not used.

- **Size**: draw size 150 px (was 110); hit radius 84 px (was 64).
- **Two spawn sides**, chosen with `ctx.rng()`: `bottom` (60%) and `top` (40%); never more than 3 in a row from the same side.
  - `bottom`: starts just below the bottom edge at a random x in the middle 80% of the width, thrown up so its apex is between
    12% and 40% of the screen height measured from the TOP (it travels through most of the screen), with sideways drift that keeps it on screen.
  - `top`: starts just above the top edge at a random x in the middle 80%, moving down with a small initial speed and sideways drift;
    it crosses the whole screen and leaves at the bottom.
- **Air time**: gravity is low enough that, at the start of a run, a `bottom` item stays on screen at least 3.2 s and a `top` item
  takes at least 3.0 s to cross. Compute launch speeds from the wanted apex / crossing time (do not hand-tune magic numbers).
- **Pace ramp** (`paceAt(time)`): world speed factor for item motion goes from 0.75 at t=0 to 1.0 at t=60 s (linear, then constant):
  slower at the beginning. Spawn interval 1.7 s -> 0.6 s over 90 s (was 1.2 -> 0.45). Group spawns after 30 s / 60 s as before.
  The first item of a run always comes from the bottom, alone, at least 1.0 s after play starts.
- **Miss rule** unchanged in meaning: hardware that leaves the screen through the bottom edge uncut = advertência; a memo that leaves costs
  nothing. An item counts as "leaving" only after it has been on screen (a `top` item above the top edge has not left).
- Memo probability, combo rule, 3 advertências -> `over`, scoring: unchanged.
- `state.items` entries gain `from: 'top' | 'bottom'`.

Required tests (additions): both sides occur and the 3-in-a-row cap holds over 300 spawns with a seeded rng; a `bottom` item's apex
is within 12-40% from the top and it is on screen >= 3.2 s at t=0; a `top` item takes >= 3.0 s to cross at t=0 and leaves through the
bottom; `paceAt` at 0 / 30 / 60 / 120 s; spawn interval at 0 / 45 / 90 / 120 s; first spawn rule; a `top` item is not a miss before
entering the screen and is a miss when it exits uncut; hit radius 84 cuts where 64 would not; tutorial flow for each step, `skipTutorial()`,
"Jogar de novo" skips the tutorial, a memo cut in the tutorial gives no strike; `update(0)` changes nothing; draw never throws in any tutorial step.
