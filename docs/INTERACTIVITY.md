# Interactivity, branching and effects

This guide covers how objects react while you present, how to branch to other slides, and the full list of effects.

To try everything, open **Interactive Tour** on the home screen and press Play.

## Hover and click effects

Select an object, open **Animate**, and scroll to **Interactivity**. There are three parts:

- **On Click** sets where a click on the object goes (see [Branching](#branching)).
- **When Hovered** lists effects that run while the pointer is over the object.
- **When Clicked** lists effects that run when the object is clicked.

Each effect has a **Target**. It's the object itself by default, but you can pick any other object on the slide. For example, hovering a button can reveal a caption, and clicking a question can show its answer.

Clicking an object that has a click effect or a click action never advances the slide. Clicking anywhere else still does. Objects you can click show a pointing-hand cursor.

### State effects

A state effect moves the object to an "active" look and then back again.

- **On hover**, it plays forward when the pointer enters and reverses from wherever it is when the pointer leaves. Moving quickly in and out never makes the object jump.
- **On click**, each click switches it on or off.

| Effect | What it does | Setting |
|---|---|---|
| Lift | Rises and casts a soft shadow, like a card being picked up | Height (px) |
| Grow / Shrink | Scales up or down | Scale |
| Move | Slides to a new spot and back | X / Y offset |
| Tilt | Rotates | Degrees |
| Turn (3D) | Turns in perspective | Degrees |
| Glow | Coloured halo | Radius, colour |
| Brighten | Brighter and more saturated | Brightness |
| Fade | Becomes see-through | Opacity |
| Blur | Goes out of focus | Radius |
| Black & White | Loses its colour | — |
| Reveal | The target stays **hidden during the show** until this plays, so it suits tooltips, answers and pop-up details | — |
| Hide | Fades away | — |
| Spotlight | Everything else on the slide fades back | How much the others fade |

### Follow-the-pointer effects (hover only)

| Effect | What it does |
|---|---|
| 3D Tilt | Leans toward the pointer in 3D. Images, video and charts also get a moving light glare |
| Magnetic | Drifts toward the pointer |

### One-shot effects

A one-shot effect plays once each time the object is hovered or clicked. You can use any emphasis effect (listed below) except Grow/Shrink and Transparency. Those two are available as the state effects Grow and Fade.

## Branching

**On Click** (Animate › Interactivity, or Format › Arrange › Name & Link) can be set to:

- **Go to Slide…** jumps to any slide, including skipped ones. Turn on **Zoom** to make the slide grow out of the object you clicked, in the style of Prezi or PowerPoint Zoom.
- **Go Back (Last Slide Viewed)** returns to the slide the last link came from. If that link zoomed in, the slide shrinks back into the object. The slide's builds stay as you left them.
- **Next / Previous / First / Last Slide**, **Open Webpage** and **End Slideshow**.

### Building a branching deck

1. Make a menu slide with one object per topic. Set each object to **Go to Slide…** and turn on **Zoom**.
2. In the slide inspector under Animate › **Branching**, turn on **Skip** for each branch slide. The normal → order then passes them by, and only links reach them.
3. On each branch slide, either:
   - click **Add Back Button**, which adds a ready-made button with Go Back and a hover lift, or
   - turn on **Return**, so that pressing → after the slide's last build goes back to the menu instead of on to the next slide.
4. Pressing ← on a slide you reached through a link also goes back along the link.

In presenter view, hovering and clicking objects in the current-slide preview is mirrored in the audience window, including links, zooms and reveals.

## Builds (Animate › Build In / Action / Build Out)

Effects added in this release are in **bold**.

**Build In (35):** Appear, Fade In, Fly In, Float In, Rise Up, Zoom, Grow & Turn, Wipe, Split, Circle, Pop, Bounce, Drop, Spin In, Blur, Typing, Genie, **Flip In (3D)**, **Unfold (3D)**, **Focus In**, **Glitch**, **Light Speed**, **Roll In**, **Swoop In**, **Elastic**, **Neon Flicker**, **Diamond**, **Stretch**, **Letters Rise**, **Letters Drop**, **Letters Focus**, **Letters Assemble**, **Words Rise**, **Walk In**, **Swim In**

**Build Out (27):** Disappear, Fade Out, Fly Out, Float Out, Sink Down, Zoom Out, Shrink & Turn, Wipe, Split, Circle, Pop, Spin Out, Blur, Genie, **Flip Out (3D)**, **Focus Out**, **Glitch**, **Light Speed**, **Roll Out**, **Swoop Out**, **Neon Flicker**, **Hinge & Fall**, **Collapse**, **Letters Fall**, **Words Scatter**, **Walk Out**, **Swim Out**

**Action / emphasis (25):** Pulse, Spin, Grow/Shrink, Teeter, Shake, Jiggle, Bounce, Flash, Brighten, Transparency, **Heartbeat**, **Rubber Band**, **Tada**, **Wobble**, **Swing**, **Head Shake**, **Glow**, **Glitch**, **Float**, **Breathe**, **Flip (3D)**, **Blink**, **Color Cycle**, **Waddle (Walk in Place)**, **Swim in Place**

**Letters / Words** effects animate each letter or word of a text box separately, staggered across the build's duration. Line breaks and kerning stay exactly as in the normal text. Text longer than 600 letters falls back to a fade.

**Walk and swim:**
- **Walk In / Walk Out** step the object sideways from (or off) the chosen edge. Each step surges forward, rocks onto the leading bottom corner and hops a little, like a cow plodding across.
- **Swim In / Swim Out** travel in waves. The body tilts with the slope of the wave and flexes slightly, like a bacterium or fish swimming in.
- **Waddle** and **Swim in Place** do the same on the spot. Turn on **Loop until next slide** for a creature that keeps moving.
- **Move** (motion path) has a **Style**: Glide, Walk or Swim. Put the object where it should start (e.g. outside a frame), set **Move by** to reach the inside, and pick Swim.
- Settings: **Step Height / Wave Height** and **Steps / Waves**. 0 means automatic, from the object's size and the distance. Duration sets the pace (2.4 s by default).

**Loop until next slide:** any Action effect can loop for as long as the slide is on screen, for example a gently floating logo or a breathing call-to-action button. A looping effect doesn't hold up the next click.

## Transitions

Five new transitions:

- **Zoom Through** flies through the old slide into the new one.
- **Whirl**
- **Diamond**
- **Stretch**
- **Glitch** uses slice cuts and a red/cyan split.

## Performance notes

- Hover, click and most build effects animate only transform and opacity on the compositor, so they stay smooth on low-end machines with no GPU.
- Glow, blur, brighten and black & white use CSS filters. They cost more but only run while active.
- Leaving a slide puts every object back exactly as designed, so Morph always starts from the real layout.
