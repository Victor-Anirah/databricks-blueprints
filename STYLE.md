# STYLE.md

The one place the look of these projects is decided. Chosen 2026-12-27. If a file
disagrees with this, this file wins.

## Fonts: Set B, "Classic"

| Role | Font | Fallback |
| :--- | :--- | :--- |
| Headlines | Gelasio, 700 | Georgia, Times New Roman, serif |
| Body | Tinos, 400 | Times New Roman, Georgia, serif |
| Labels, nav, buttons, table headers | Arimo, 400/700 | Arial, Helvetica, sans-serif |
| Code and column numbers | JetBrains Mono, 400/500 | Consolas, monospace |

```html
<link href="https://fonts.googleapis.com/css2?family=Arimo:wght@400;700&family=Gelasio:ital,wght@0,400;0,600;0,700;1,400&family=JetBrains+Mono:wght@400;500&family=Tinos:ital,wght@0,400;0,700;1,400&display=swap" rel="stylesheet">
```

```css
--head:  'Gelasio', Georgia, 'Times New Roman', serif;
--body:  'Tinos', 'Times New Roman', Georgia, serif;
--label: 'Arimo', Arial, Helvetica, sans-serif;
--code:  'JetBrains Mono', Consolas, ui-monospace, monospace;
```

**The rule that matters most: monospace is for code and for numbers in a column.
Nothing else.** Not eyebrows, not pills, not KPI labels, not section headers. A
monospace label is the loudest signal that a machine wrote the page.

## Colors

Unchanged. These were already right.

| Hex | Name | Use |
| :--- | :--- | :--- |
| `#FAF8F4` | bg | page background, flat |
| `#F2EEE6` | surface | inset panels |
| `#FFFFFF` | card | cards |
| `#0E2A47` | navy | headlines, buttons, the one strong mark |
| `#1C1917` | ink | body text |
| `#57534E` | ink-muted | secondary text |
| `#0F766E` | teal | the governed/correct state |
| `#B45309` | amber | the eyebrow and the naive/wrong state |
| `#E3DDD1` | border | hairlines |

One accent per screen. No gradient washes: flat `--bg` behind everything.

## Sizes (web)

| Text | Size |
| :--- | :--- |
| Page title (h1) | `clamp(30px, 3.5vw, 40px)`, line-height 1.16, max-width 900px |
| Section title | 26px |
| Big stat | 34px, `--head`, `font-variant-numeric: tabular-nums` |
| Body | 17px, line-height 1.58, max-width 68ch |
| Secondary | 14 to 15.5px |
| Uppercase tracked label | 13px minimum |
| Absolute floor | 12.5px, and only for inline badges |

Four or five sizes per page, no more. Left-align body text. Center only short headlines.

**Deviation from the design guide, on purpose:** the guide sets a 14px floor. Uppercase
tracked labels at 14px wrap to two and three lines inside KPI cards, which is worse than
the thing it fixes. Labels sit at 13px, inline badges at 12.5px. Everything a person
actually reads in sentences is 14px or larger.

## Layout

- Nav and pill rows are a single horizontally scrollable row under 780px, never
  wrapped stacks. A wrapped nav ate 320px of the phone fold before any content.
- Give a KPI label `min-height: 2.5em` so a two-line label does not drop its value
  out of line with its neighbours.
- Do not build every section as three identical cards. Let the content pick the
  shape: a table, a timeline, one big number, a paragraph.
- No emoji in headings. No badge walls. No glass or backdrop-filter.

## Before calling it done

Render it at 390px wide and look at it. Not the code, the picture.

## Two systems, on purpose

Sprints 02 to 05 are editorial reports and run Set B, as specced above.

**Sprint 01, the U.S. Grid Control Twin, is deliberately not converted.** It is an
operational control room, not a report: a 3D scene with HUD rails, a what-if
panel, and live readouts. It runs Inter on a cool gray surface (`#eef2f6`, ink
`#0c1d33`), and its 47 monospace readouts are correct for that genre, where
monospace means a live instrument reading. It already shares Set B's code face,
JetBrains Mono. Putting Gelasio and Tinos on a control room would make it look
like a newspaper pretending to be a dashboard. Leave it.

## Recorded deviations

- **13px floor for uppercase tracked labels**, not the guide's 14px. At 14px the
  KPI labels wrap to two and three lines inside the cards, which is worse than
  the problem it solves. Inline badges sit at 12.5px. Anything read in sentences
  is 14px or larger.
- **Sprint 05 KPI values are 28px, not 34px.** Measured: 28px is the largest size
  at which `4.14% / 4.19%` fits one line in that page's 247px column. At 30px and
  up it wraps and drops the other three values out of line.
- **Inline `<code>` is sized `0.88em`.** At 1em, JetBrains Mono inside a Tinos
  paragraph reads much larger than the body and inflates the line box, which
  pulls the paragraph apart.


## The enforced token set (sprints 02 to 05)

Measured identical on all four pages at 1440 and 390 on 2026-12-28. If you change one
page, change all four, and re-run the audit scripts below.

| Token | Value |
|---|---|
| page background | `#FAF8F4` |
| container | `max-width: 1120px`, `padding: 0 20px` |
| rem base | `16px` on `html`, with `17px` on `body` as the reading size. All four. A 17px root silently scales rem-based spacing and type: it made the SEC app 6% wider than the rest, and 03 had three rem font sizes riding on it. |
| body | Tinos 17px / 1.58 |
| h1 | Gelasio `clamp(30px, 3.5vw, 40px)` / 700, line-height 1.16, max-width 900px |
| eyebrow | Arimo 13px / 700, uppercase, tracking 0.1em, `#B45309` |
| lede | Tinos 17.5px / 1.6, max-width 68ch, `--ink` |
| card / section title | Gelasio 26px / 700 |
| card | `#FFFFFF`, 1px `#E3DDD1`, radius 4px, padding 24px, no shadow |
| KPI label | Arimo 13px / 700, uppercase, tracking 0.06em |
| KPI value | Gelasio 28px / 700, tabular-nums |
| table head | Arimo 13px / 700, uppercase |
| table body | Tinos 15px |
| nav link | Arimo 14.5px / 400 |
| brand | Arimo 13px / 700, uppercase |
| footer | Arimo 14px / 400 |
| inline code | `max(12.5px, 0.88em)` JetBrains Mono |
| header | one scrollable row at every width, 60 to 61px |

**Radius is 4px for every box.** 999px for pills only, 2px for hairline accents. Nothing else.

**No shadows and no backdrop-filter.** One exception, kept on purpose: the SEC app's
slide-over SQL drawer, which is a layer genuinely on top of the page. Elevation there
carries meaning. A pressed toggle or a resting card does not get it.

**12.5px is the absolute floor** for any text, including inline code inside small type
and SVG axis labels.

### Auditing it

Three scripts, run from `us-grid-control-twin/app` against a local
`python -m http.server 8731` at the repo root:

- `audit-tokens.mjs` prints the token table across all four pages and stars any row that
  differs.
- `defects.mjs` checks all eight views for horizontal overflow, elements escaping the
  viewport outside a scroll container, text under 12.5px, leftover shadows and blur,
  console errors and failed requests.
- `compose.mjs` renders the four folds side by side at both widths, which is the only
  check that catches "these do not look like one family".

Running them is not the audit. Opening the composites is.
