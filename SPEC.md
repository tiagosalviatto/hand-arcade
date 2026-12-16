# Hand Arcade — Game specs

Intent: have fun while experimenting with hand tracking. Light MVP. Theme: 90s/2000s office.
All numbers below are defaults and must live in each game's exported `TUNING`.

Every game: `state.phase` ends at `'over'`; the end screen offers "Jogar de novo" / "Sair" (see CONTRACTS.md).

---

## 1. Pedra, Papel, Tesoura (`rps`) — best of 3 against the computer

Poses: `fist` = pedra, `palm` = papel, `victory` = tesoura.

Phases:

1. `intro` — 1.5 s, "Mostre a mão para a câmera".
2. `countdown` — shows 3, 2, 1 (0.8 s each, `countdown` sound each, `go` at the end).
3. Read the move at the end of the countdown: the player's current `hand.pose` if the hand is present,
   the pose is one of the three, and `poseHeld >= 0.15`. The computer's move is `floor(rng() * 3)` mapped to
   `['fist','palm','victory']`, drawn at that moment.
   - Unreadable pose or no hand -> phase `retry` for 1.2 s ("Não entendi. De novo!"), then back to `countdown`.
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

## 2. Duelo com a Impressora (`duel`) — you versus a possessed office printer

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
