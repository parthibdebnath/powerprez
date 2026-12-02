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

To sweep the lens across a picture while presenting, give it a **Move** animation. Text and other objects under it stay sharp because they're real slide objects, not a screenshot.

## Performance (school PCs)

- No live screen capture is involved. The lens holds an ordinary copy of the objects beneath it, so on a still slide it costs nothing extra.
- Refraction and frost are one small filter covering only the lens. Both pause while you drag or resize in the editor, and come back when you let go.
- Measured with the CPU slowed 6× and no GPU, a fade into a slide with a magnifier ran at a steady 60 fps, and so did presenting it.

## Limits

- The lens shows the final look of the objects beneath it. If something underneath is still mid-build, it appears in the lens when the build starts, not as it animates.
- Video under a lens isn't shown inside it (playing it twice would cost too much).
- During a Morph transition the lens looks frosted; its magnified view appears when the slide settles.
- A lens doesn't show other lenses through itself.
