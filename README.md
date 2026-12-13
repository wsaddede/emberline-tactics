# emberline-tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/wsaddede/emberline-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/wsaddede/emberline-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Emberline — Tactics of the Ashen Vale.** A complete turn-based tactics
campaign in vanilla JavaScript: six heroes (Warden, Knight, Archer,
Pyromancer, Cleric, Rogue), five hand-built battlefields, terrain cover,
high ground, flanking, skills on cooldown, a combat forecast that never
lies, utility-scored enemy AI that hunts your soft targets and heals its
own, boons between maps, and a boss whose Cinderfall slam is telegraphed
a full turn before it lands. No libraries, no network, no emoji — canvas
art and WebAudio sound, all original.

## Run it

```sh
python3 -m http.server --directory game 8000
# then open http://localhost:8000
```

Mouse or keyboard (arrows + Enter, Tab for next hero, E to end turn).
`?seed=N` for a deterministic run; `?shot=cover|river|boss|boon` stages
the screenshot scenes.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
