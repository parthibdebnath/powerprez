# Liquid glass

Turn any shape into a glass lens over the slide. It's good for spotlighting part of a diagram, photo or chart and enlarging it in a way that looks polished.

## Quick start

- **Insert › Liquid Glass Magnifier** adds a round 2× magnifier on top of the slide. Drag it over what you want to enlarge.
- To turn any other shape into glass: select it, go to **Format › Style › Liquid Glass** and switch **Glass** on.

The lens shows the objects **behind** it. Keep it in front with **Arrange › Bring to Front**.

## Settings

| Setting | What it does |
|---|---|
| Magnify | How much the view through the lens is enlarged (1× = none, up to 4×), centred on the middle of the lens |
| Refraction | How strongly the picture bends toward the rim, like the thick edge of real glass |
| Frost | Frosted-glass blur |
| Tint | Colour and strength of the glass |
| Rim Light | Light catching the edge, plus a soft highlight across the top |
| Depth | Thickness: the lens darkens slightly toward its edge |

Presets: **Magnifier**, **Clear Glass**, **Frosted** and **Bubble**. A shape's **Shadow** (Effects) makes the lens float above the slide; turning glass on adds one if the shape has none. Any border and text on the shape still show.

## Live while presenting

The lens keeps up with everything that happens on the slide:

- **Builds and actions under the lens** play inside it too, magnified and in step: something flying in, a looping Swim in Place, Walk, Move and so on.
- **Moving the lens**: give it a **Move**, Fly, Walk or Swim animation and it sweeps across the slide, showing what it passes over. Afterwards it shows wherever it stopped.
- **Morph**: when the slide morphs, the view through the lens morphs too. The lens itself can move, grow, change shape or change its settings between the two slides.
- **Other transitions** (Fade, Push, Cube…) carry the lens and its view together, as you'd expect.

Text and other objects seen through the lens stay sharp because they're real slide objects, not a screenshot.

## Performance (school PCs)

- No live screen capture is involved. The lens holds an ordinary copy of the objects beneath it, so on a still slide it costs nothing extra. While something moves, the copy runs the same animation, so the cost is one extra copy of what's under the lens. During Morph only the items the lens can cover are copied.
- Refraction and frost are one small filter covering only the lens. Both pause while you drag or resize in the editor, and come back when you let go.
- Measured with the CPU slowed 6× and no GPU, all of these ran at a steady 60 fps: a fade into a slide with a magnifier, a build and a loop playing under the lens, the lens sweeping along a Move path, and a 3-second Morph under a growing lens.

## Limits

- **Typing**, **Letters** and **Genie** builds under a lens fade in or out inside it rather than replaying letter by letter.
- Hover and click effects on objects under a lens don't show inside it.
- If the lens itself zooms or spins as a build, its view zooms or spins with it.
- Video under a lens isn't shown inside it (playing it twice would cost too much).
- A lens doesn't show other lenses through itself.
