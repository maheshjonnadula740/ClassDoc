# STYLESEED — ClassHub Design Lock

> Inspired by `bitjaru/styleseed`: one locked specification so every screen stays cohesive, calm, and legible—never generic AI slop.

## 1. Visual Character
- **Aesthetic:** Editorial academic paper-and-ink (inspired by printed course catalogs, Linear, and Stripe Docs).
- **Avoid:** Neon gradients, glassmorphism cards, decorative blur blobs, rainbow badges, oversized icons, or fake dashboards.

## 2. Locked Tokens
| Token | Value | Usage |
|---|---|---|
| `--bg` | `#fafaf9` | Warm off-white page canvas |
| `--surface` | `#ffffff` | Cards, tables, composers |
| `--subtle` | `#f4f4f5` | Active nav chip, neutral tags |
| `--border` | `#e7e5e4` | Hairline dividers and card outlines |
| `--border-strong` | `#d6d3d1` | Inputs and secondary buttons |
| `--text` | `#18181b` | Primary ink, headings, primary buttons |
| `--muted` | `#6b7280` | Metadata, timestamps, secondary copy |
| `--link` | `#1e40af` | Inline external links only (single accent) |
| `--ok` | `#15803d` | Graded / submitted / published status |
| `--warn` | `#9a3412` | Draft / pending review status |
| `--danger` | `#b91c1c` | Destructive hover and error toasts |
| `--radius` | `6px` | Consistent across cards, inputs, buttons |

## 3. Typography & Rhythm
- **Font stack:** System geometric sans (`-apple-system`, `Inter`, `Segoe UI`, `Roboto`, sans-serif).
- **Scale:** Page title `22px / 600 / -0.025em`; Section heading `12px / 600 / uppercase / 0.06em`; Item title `14.5px / 500`; Body `13.5–14px / 400`; Meta `12px`.
- **Numerals:** `font-variant-numeric: tabular-nums` on every date, time, mark, and count.
- **Container:** Single centered column, `max-width: 960px`, generous vertical spacing (`24–36px` between sections).

## 4. Craft Rules (Gates)
1. Every form control has an explicit `<label for="...">`.
2. Checkboxes and focus outlines use `--text` (never clashing default browser blue).
3. Destructive actions (`Remove`) are visually separated from informational tags.
4. Mobile (`≤720px`) stacks header cleanly in two rows and scrolls wide tables inside `.table-wrap`.
5. Zero unrequested animation—fast `120ms` color/background hover transitions only.
