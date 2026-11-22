# HiveSync design system

## Who it is for and the one job

- **Beekeepers** placing and collecting hives across orchard blocks. They use a phone outdoors in bright sun, often with gloves on, and often with no signal.
- **Orchard managers** planning sprays from a phone in the orchard or a laptop in the office.

The one job of the interface: make it obvious, at a glance, **where hives are, what is planned, and whether everyone has seen the latest plan**, even when the phone is offline.

## Hard constraints

- Readable in direct sunlight: high contrast, 17px body text, no thin weights, no light grey text on white.
- Glove-friendly: every tap target at least 48 x 48 px with 8px between targets.
- Offline is normal, not an error: sync state is always visible and calm.
- WCAG 2.2 AA: 4.5:1 text contrast, 3:1 for UI boundaries and icons, visible focus, full keyboard use, reduced motion respected.
- Status is never shown by colour alone: every status pairs an icon and a word with its colour.

## Colour (meaning follows the course colour theory)

One accent, one neutral family, three semantic colours.

| Token                          | Value                 | Use                                                                    |
| ------------------------------ | --------------------- | ---------------------------------------------------------------------- |
| `--accent-600`                 | `#B45309`             | Primary actions (orange invites action). White text on it is 5.0:1.    |
| `--accent-700`                 | `#92400E`             | Primary hover / pressed                                                |
| `--accent-50`                  | `#FFF7ED`             | Selected backgrounds, honeycomb tint                                   |
| `--ink-900`                    | `#1C1917`             | Headings and body text                                                 |
| `--ink-700`                    | `#44403C`             | Secondary text (10.3:1 on white)                                       |
| `--ink-500`                    | `#78716C`             | Meta text only at 15px+ (4.8:1 on white, 4.6:1 on canvas)              |
| `--line`                       | `#D6D3D1`             | Decorative dividers only (1.5:1, never the sole boundary of a control) |
| `--field-border`               | `#78716C`             | Input and control borders (4.8:1 against `--surface`)                  |
| `--surface`                    | `#FFFFFF`             | Cards, sheets                                                          |
| `--canvas`                     | `#FAFAF9`             | App background (warm stone)                                            |
| `--ok-700` / `--ok-50`         | `#15803D` / `#F0FDF4` | Synced, acknowledged, collected (green = healthy, calm)                |
| `--warn-800` / `--warn-100`    | `#854D0E` / `#FEF9C3` | Pending sync, due soon (yellow used sparingly, always with dark text)  |
| `--danger-700` / `--danger-50` | `#B91C1C` / `#FEF2F2` | Cancelled, conflict, destructive actions (red = caution)               |

No blue anywhere. No gradients. No colour-only status.

## Type

- One family: **Atkinson Hyperlegible** (designed for low-vision legibility; clear 1/l/I and 0/O for hive counts and block codes), fallback `system-ui`.
- Scale (ratio 1.25, base 17px): 14 / 17 / 21 / 26 / 33 px. Line height 1.5 for body, 1.2 for headings.
- Weights: 400 body, 700 headings and labels. Contrast comes from weight, not from size jumps.
- Headings 26px and above use letter-spacing -0.01em. Numbers use tabular figures.

## Space, shape, depth

- Spacing scale 4, 8, 12, 16, 24, 32, 48.
- One radius: 10px (pills for status badges only).
- Shadows: `0 1px 2px rgb(28 25 23 / 0.06), 0 2px 8px rgb(28 25 23 / 0.06)` for cards; sheets add `0 12px 32px rgb(28 25 23 / 0.12)`. A surface never has border, shadow and gradient together.
- Max widths: forms 36rem, reading text 40rem, app frame 72rem.

## Metaphors

- **Honeycomb hexagon**: the logo mark, empty states and the onboarding illustration. It signals "bees" without cartoon bees.
- **Hive box**: placements. A stacked-box icon with the hive count beside it.
- **Droplets**: spray notices, everywhere.
- **Cloud with tick / clock / warning**: sync state (synced / waiting / needs attention).

## Components

- Buttons: primary (accent fill), secondary (ink outline), quiet (text), destructive (danger outline, filled only in the confirm dialog). Height 48px, label 17px bold.
- Status badge: pill, icon + word, tinted background with 700-level text.
- Sync vocabulary (use these exact words everywhere):
  - **Saved on this phone**: stored locally, not synced yet (yellow, clock icon).
  - **Synced**: accepted by HiveSync (green, cloud-check icon).
  - **Conflict: review**: someone else changed it too; the user decides (red, warning icon).
- Sync bar: a strip under the header: "Everything synced", "Offline · 2 changes saved on this phone", "1 change needs your decision".
- Offline freshness: anything cached that can go stale (spray notices) shows "last checked" time.
- Cards: block code and orchard as the title line, hive count as the large number, dates beneath.
- Forms: label above field, hint below label, error below field in danger text with an icon, inputs 48px tall, date and number inputs use native pickers.
- Bottom navigation on phones, fixed to the viewport: beekeepers Home, Hives, Notices, Settings; orchard managers Home, Orchards, Notices, Settings. Left rail at 960px and wider.
- Numeric entry: steppers also accept typed numbers (`inputmode="numeric"`).
- Destructive and lifecycle actions are explicit and distinct: Record collection, Edit, Remove (entered by mistake); Revise, Cancel spray.
- Every outstanding item offers a direct contact action (Call Grant, Call Aroha).

## Don'ts

- Don't use the default blue, or any blue.
- Don't introduce a second accent colour or a second font family.
- Don't show status by colour alone, or hide sync state.
- Don't use tap targets under 48px, all-caps body text, or text lighter than `--ink-500`.
- Don't use emoji as icons. Use the inline SVG icon set.
- Don't animate layout. Transitions are opacity/transform, 150-200ms, and disabled under `prefers-reduced-motion`.
