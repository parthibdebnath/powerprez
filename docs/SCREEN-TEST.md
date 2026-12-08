# Screen & Stress Test

A built-in deck for trying out the computer and projector you'll present with. Open the site and click **Screen & Stress Test**, or go straight to `/p/screen-test`. It needs no sign-in, and once the site has loaded it also runs offline.

Press **Present**. Use full screen on the projector: the charts measure the screen they're shown on. With an extended desktop, use presenter view (the button beside Present) and click the audience window on the projector to make it full screen.

## The screen (slides 2 to 5)

These slides are redrawn to fill the whole screen, whatever its shape. An ordinary slide is fitted inside the screen, so it can't reach the edges of one with another shape.

1. **Shape.** The circle shows the picture size the computer is sending and the deck size to choose. A web page can't know what the projector does with that picture, so check by eye:
   - The outline on the outside is the picture's shape: blue for 16:9, orange for 4:3. On a 16:10 screen neither fills it; go by the circle.
   - An oval circle means the projector is stretching the picture.
   - A missing corner number means it cuts off the edges.
   - Dark bands beyond the colours mean the projector's own shape differs from the computer's.
2. **Edges.** On each side, the lowest number whose bar ends before the picture does is the margin to leave, in % of the slide.
3. **Back row.** Sit there: the lowest row you can see over people's heads, and the smallest text you can read.
4. **What to do** about what you saw.

## The stress tests and the report

Moving lenses, Morphs under glass, 96 objects and whole paragraphs morphing, 24 builds at once with sound, 40 endless loops under frosted glass, a chart and table, a video, and six full-screen transitions in a row. The last slide lists the frames per second and the longest pause of each test, counted only while things were moving:

| Result | Meaning |
|---|---|
| Smooth | 45 frames per second or more, no pause over 0.2 s |
| Watchable | 24 or more, no pause over 0.6 s |
| Choppy | Anything slower: avoid that kind of slide on this computer |

The tests are heavier than a normal deck on purpose. Play again from the start to repeat them.

## In code

`src/model/screenTest.ts` builds the deck, `src/engine/screenChart.ts` the charts, `src/present/ScreenChart.tsx` fits them to the screen and `src/present/frameMeter.ts` counts frames. Any slide with `screenChart: 'shape' | 'edges' | 'seats' | 'report'` is such a chart.
