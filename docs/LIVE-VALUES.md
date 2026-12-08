# Audience answers and live values

Ask the audience something, type in their answer during the show, and let later slides work
things out from it, like how far a guess was from the real price.

## Quick start: “guess the price”

1. **Slide 1:** add a text box that says `Type a guess`. In **Format › Text › Audience Answer**,
   turn on **Answer Field**. It's named `guess`; give it a **Preview** value (used only while you
   edit) and, under **Show As**, pick `$1,234`.
2. **Document › Live Values › Add Fixed Value:** name it `price`, value `249`.
3. **Slide 2:** add a text box, open **Format › Text › Live Values**, choose
   **Show: How Far Off (%)**, **Answer: guess**, **Real Value: price**, then **Insert into Text**.
   It adds `{{ pctoff(guess, price) | 0.0% }}`, and the canvas shows the result for the previews.
   To skip the fixed value, pick **Real Value: A Number…** and type it (`249`, `2.2m`, `$2,200,000`):
   that gives `{{ pctoff(guess, 2200000) | 0.0% }}`. **All Values…** opens the list of every value in
   the deck (Document › Live Values), where you can rename, change or delete them.
4. Present. On slide 1, type the number (no need to click first) and press **Enter**. Slide 2
   shows the answer.

## Sliders

An answer field can be a slider instead of only a box to type in. In **Format › Text › Audience
Answer**, set **Kind: Slider**. It appears under the text, in the same text box or shape.

- **Start** and **End** are the values at the left and right end. Write them however you like
  (`0`, `$5,000`, `2m`, `-20`). The start can be the larger one, for a slider that runs downwards.
- **Step** is how far apart its stops are. Left empty, it suits the range: 1 for 0–100, 0.01 for
  0–1, 10,000 for 0–1,000,000. The end can always be reached, even if the steps don't come out even.
- **Show As** sets how the answer and both ends are written (`$1,234`).
- The text (say, `What does it cost?`) shows until there's an answer, then the number takes its place. To
  keep your own words, put the value in them: `{{ guess ?? "How many" }} people`.

During the show, drag the knob or click anywhere on the track. Everything that uses the value follows
along. Let go anywhere: the show doesn't move on, and → works straight away. **Esc** while dragging
puts the slider back. You can also type an exact number, as in any number field. It goes to the
nearest stop, and **↑ ↓** while typing move one stop (ten with **Shift**). Until it's touched, the knob
waits at the start and there's no answer yet. Click the knob to answer with the start value itself.

## During the show

| Do | What happens |
|---|---|
| Start typing a number | Goes into the first empty number field on the slide |
| Click the field, or press **Tab** | Edit it (Tab again moves to the next field) |
| **Enter** | Keep the answer. The show doesn't move on, so press → when you're ready |
| **Esc** | Put back what was there before. The show doesn't end |
| Click elsewhere | Keep the answer, without moving on |
| A number field given `abc` | Shakes and stays open, so nothing wrong is shown |

- Everything that uses the answer updates as you type or drag, on this slide and the ones after it,
  including slides already prepared ahead and Morph transitions.
- **Presenter view** has an **Answers** panel listing every answer field, so you can type (or slide) there
  on the laptop or fix a typo later. The audience window updates keystroke by keystroke, and an
  audience window that's reloaded gets the answers back.
- Until an answer is typed, anything that needs it shows **—**. To show something else, write
  `{{ guess ?? "?" }}` or `{{ ifmissing(pctoff(guess, price), "…") }}`.
- Answers are kept on the computer for 12 hours. Ending the show by accident, a reload or a
  browser crash loses nothing: start again from the slide you were on. Starting from the
  **first slide** begins afresh. To clear answers by hand, use **Clear…** in the Answers panel or
  **Document › Live Values › Forget Answers From the Last Show**.

## Formulas

Write `{{ … }}` in any text box, shape or table cell. Names are your answer fields and fixed
values; names aren't case-sensitive. Renaming a value in the inspector updates every formula that
uses it.

| Kind | Examples |
|---|---|
| Maths | `guess * 2`, `(a + b) / 2`, `2 ^ 10`, `7 mod 3`, `price * 15%` (= 0.15 × price) |
| Compare | `guess > price`, `name = "Sam"`, `a >= 10 and b < 5`, `not filled(guess)` |
| Percentages | `pctoff(a, b)`: how far a is from b, as a % of b (always positive). `pctchange(a, b)`: the same with a sign. `accuracy(a, b)`: 100 for a perfect answer, down to 0. `pct(a, b)`: a as a % of b |
| Numbers | `round(x, 1)`, `floor`, `ceil`, `abs`, `sqrt`, `min(…)`, `max(…)`, `sum(…)`, `avg(…)`, `clamp(x, lo, hi)`, `diff(a, b)`, `closest(target, a, b, …)` |
| Choices | `if(test, then, otherwise)`; only the branch taken is worked out |
| Missing answers | `a ?? b`, `ifmissing(x, fallback)`, `filled(x)` |
| Text | `"Hi " + name`, `upper`, `lower`, `len`, `ordinal(3)` → 3rd, `plural(n, "guess", "guesses")`, `stars(4)` → ★★★★☆, `repeat("▮", n)` |

**Formats** go after a bar: `| 0` · `| 0.0` · `| #,##0.##` · `| $#,##0.00` · `| +0.0%` · `| 0 pts`.
Digits come from the `0 # , .` part, and anything else is shown as written. The `%` sign is only a
symbol: the number isn't multiplied, since `pctoff` and the others already give percentages.
Without a format, numbers show up to two decimals with thousands separated.

Typed numbers can be written the way people say them: `1,250`, `$49.99`, `1.5k`, `2m`, `40%`,
`1.234,5`.

## Reliability notes

- Formulas are read by a small built-in interpreter, never run as code, so a shared deck can't do
  anything harmful with them. Length and nesting are capped, and errors never stop a slide from
  drawing. In the editor a broken formula shows **⚠** and the reason; in the show it shows **—**.
- Answers are stored by the value's id, so renaming a value mid-rehearsal keeps them.
- Only text that contains a formula re-renders when an answer changes, so typing an answer
  costs almost nothing, even on low-end computers.
