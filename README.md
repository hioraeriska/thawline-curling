# THAWLINE — 8 Ends, 128 Stones, the Lake Rises 11 cm Every End

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/hioraeriska/thawline-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/hioraeriska/thawline-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

Entry for the make.fun bounty
[Make the best curling game](https://make.fun/bounty/best-curling-game-20261228-2125).

Original curling game: you (crimson) vs The Lake (teal), 8 ends, 8 stones
each per end (128 stones a match), hammer throws last, closest stone to the
button scores, blank end keeps the hammer. The sheet is lake ice in spring:
meltwater floods in from both long edges and the waterline rises 11 cm every
end (+77 cm by the final end), so the playable ice narrows end after end and
guards have nowhere wide left to hide. A stone that stops in the meltwater
bogs down and is lost to the lake. Sweeping melts a fast brush lane that cuts
friction and curl but drains brush stamina; stone trails stay as glossy melt
lanes for the rest of the end. The HUD keeps the whole account on screen:
score bug, end and hammer, live counting stones, waterline in cm, stones
left, per-end ledger with the waterline history, weight zones, and the
projected stop distance in centimetres while aiming.

## Play
Open `game/index.html` in desktop Chrome (static files, no network), or
serve the folder: `python3 -m http.server -d game 8080`.

## Controls
- Mouse / ArrowUp / ArrowDown: aim (projected stop marker shown in cm)
- Hold SPACE or mouse: charge weight (GUARD / DRAW / TAKEOUT zones), release throws
- A / D: curl out / in
- Hold mouse or S while sliding: sweep (brush stamina drains)
- 1 / 2 / 3: AI difficulty Club / Pro / Skip
- P pause · R restart · M mute · H help

## Rules implemented
Hammer order, closest-stone scoring with counting-stone highlight, blank-end
hammer retention, hog-line removal, meltwater loss, elastic stone collisions,
curl that grows as the stone slows, sweep straightening, and an AI skip that
searches candidate draw/guard/takeout shots on a physics clone.

## Testing
Headless Chromium QA: load errors, frame rate, AI-vs-AI autoplay through
scored ends with counting stones in the house, pause/resume checks; physics
calibration verified by simulation (draw weight stops on the button).
