# Hub spaces

The hub is a room seen in one picture. Four of its openings can be entered. The
visitor is there with the eyes of the person who lives in it.

No labels, no tooltips and no text in any of them. Everything they need is in
the picture and in what it does under the hand.

## Two rules

- **Objects light up. Openings move.** The recorder, the notebook, the player
  and the television keep their lit picture. The four ways in do not get one.
  The thing itself moves where it stands: the pool ripples, the glass fogs, the
  torn strip lifts, the brass edge catches a light.
- **One can always leave**, at any second: by something in the picture, by
  Escape, by the back button of the browser.

## The four, first edition

| Address | Way in | What one does | Way out | State |
|---|---|---|---|---|
| `/hub?in=cafeteria` | the torn strip on the left wall. Held a moment, it can be looked through and dropped | one touch to sit down, then drag to look around | the torn paper, the red sign | complete |
| `/hub?in=glass` | the glass in the desk | breathe on it, write in the fog. The word runs down and is kept nowhere | the leather around the glass | complete |
| `/hub?in=under` | the black pool | hold to sink, let go, stay | one touch to rise | open: the picture works, what one does there will change |
| `/hub?in=floor` | the brass edge | step back and be outside in the snow. Pull down to walk further from the house, up to come closer | a touch on the lit pane, from any distance | in progress |
| `/hub?in=floor&v=flat` | only its address | step back, pull the cord of the lamp | touch the picture, Escape | complete, kept to compare |

Every space is also left by Escape and by the back button of the browser.

## How they are built

- `src/components/spaces/types.ts` is the contract. A space receives the place of
  the hub picture, an audio input and `leaving`. It answers with `onLeave`.
- `src/components/hub/registry.ts` loads a space only when it is opened.
- A step back from the picture is one render made with the same eye and a wider
  frame. Only the scale changes, so there is no cut.
- Without WebGL each space shows still pictures. With reduced motion the
  journeys become short fades.
- Sounds may be missing: a space is then silent and nothing else changes.
- Authors and licences: `CREDITS.md`.

## Not wanted

- Any grade, grain or vignette over the hub.
- A menu, an instruction, a sentence that explains a place.
