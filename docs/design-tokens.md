# Design tokens

Taken from the source artifact. The artifact used CSS `light-dark()`; here the pairs become two token sets behind a theme provider.

## Neutrals and brand

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | `#ffffff` | `#141012` | Page ground |
| `panel` | `#fbf5f5` | `#1d1719` | Sections that need to sit back, cards on tinted ground |
| `ink` | `#1d1416` | `#f2eaea` | Body and headings |
| `soft` | `#6b5d60` | `#b8aaad` | Secondary text, labels, notes |
| `line` | `#eadfe0` | `#33292b` | Borders, table rules, dividers |
| `red` | `#b8141d` | `#ef5a52` | Brand, links, primary actions, progress numbers |
| `hero` | `#b8141d` | `#4d0b10` | Hero band behind the countdown and timeline |

## Semantic colours

These three carry meaning. Do not use them decoratively.

| Token | Light | Dark | Means |
| --- | --- | --- | --- |
| `suggest` | `#0b5d66` | `#62b9c0` | Claude proposed this, nobody has accepted it |
| `booknow` | `#ffc93c` | `#ffc93c` | Needs booking, has a deadline |
| `booknow-ink` | `#2a1d00` | `#2a1d00` | Text on the yellow chip |

Yellow stays the same in both themes on purpose. It is a warning chip, and it should read as urgent against either ground.

## Destination accents

Each destination row stores its own hex. Seed new destinations from this palette in order, letting the user override:

```
#c4161f  #e0761c  #5a4bb5  #2f7d4a  #8a5a2b  #2f5fa3
```

None of these are teal. The source artifact used a teal destination (`#0b7480`), but this app also uses teal to mean "Claude suggested this." A destination that happens to land on a city near teal would make every suggestion on that city's days ambiguous at a glance, which defeats the point of the colour coding. Keep destination accents and the two semantic colours (`suggest`, `booknow`) visually distinct hues, not just distinct lightness.

The accent appears in three places for the same destination: the left edge of its day cards, its segment of the timeline strip, and its map pins. That repetition is what makes a multi-city trip readable at a glance.

## Type

| Role | Family | Weight | Notes |
| --- | --- | --- | --- |
| Display, headings | Barlow Condensed | 600, 700 | Line height 1.05. Tight, editorial |
| Body, UI | Inter | 400, 500, 600 | Line height 1.55 |
| Local-language names | Noto Sans SC | 500 | Chinese, Japanese, Korean place names |

Load all three through `expo-font`. Give every family a real fallback stack so the first paint is not blank.

Scale, fluid between the narrow and wide bounds:

| Name | Narrow | Wide |
| --- | --- | --- |
| `hero` | 40 | 72 |
| `h2` | 32 | 46 |
| `h3` | 26 | 34 |
| `count` | 48 | 84 |
| `body` | 16 | 16 |
| `small` | 15 | 15 |
| `label` | 13 | 14 |

Headings in sentence case. No all-caps text transform anywhere, including slot labels and step indicators.

## Shape and spacing

- Radii: 6 chips, 10 cards, 14 panels, 999 pills
- Borders: 1px `line`. Day cards take an 8px left border in the destination accent. Timeline columns take a 6px top border
- Section padding: 28 to 56 vertical, `max(5vw, 16px)` horizontal on web, 16 to 20 on native
- Content max width 1240 on web
- Minimum touch target 44

## Behaviour

- Focus ring: 3px `#ffc93c`, 2px offset. Visible on web and on keyboard-navigated native
- Respect reduced motion: no transitions, no scroll animation
- Dark mode follows the system by default with an explicit override in settings, three states not two
