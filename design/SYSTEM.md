# Design system: direction 1 "Passport"

Source of truth for values: `tokens/direction-1.json`. Visual reference: `directions/d1/` (`14-components.png` for component states, numbered screens for context). Directions 2 and 3 are token sets with mockups only; build components so that they read tokens, never literals.

## Foundations

| Area | Rule |
|---|---|
| Colour | Use semantic roles only. `primary` actions and covers; `accent` allergy and attention marks and the booklet spine; `stamp` second cover colour and stamps; `danger` emergency and destructive actions. `line` is decorative, `lineStrong` is the boundary of controls. Never signal state by colour alone: pair it with text or an icon. |
| Contrast | AA in both themes, see `directions/contrast.md`. Add new pairs to `contrast.cjs`. |
| Type | Onest (`fonts/onest/*.ttf`, OFL), loaded per weight with `expo-font`. Roles: `display` 32/38 800, `title` 24/30 700, `heading` 19/25 700, `body` 16/23 400, `bodyStrong` 600, `label` 14/19 600, `caption` 13/18 500, `meta` 11/14 700 uppercase, +1.2 tracking. `meta` is only for short overlines, never for sentences or anything containing digits read as words. |
| Dynamic type | Scale with the system setting. No fixed heights on text containers (`minHeight` only). Cap `display` at 1.4x, names on covers and data pages at 1.4x, and `title`, `meta` and list row titles at 1.6x so that long words do not break in the middle; everything else is uncapped. At 1.3x and above, two-column grids (data page, visibility list, stamps) become one column. |
| Spacing | 4 pt scale. Screen gutter 20, gap between blocks 12-16, card padding 14-16. |
| Radii | `xs` 6, `sm` 10 inputs, `md` 14 buttons and rows, `lg` 20 data pages and sheets, `pill` badges. A booklet cover uses `sm` on the spine side and `lg` on the open side. |
| Elevation | 1 rows and lists, 2 covers and data pages, 3 toasts and overlays. In dark theme separate surfaces by colour; do not rely on shadow. |
| Motion | `fast` press, `base` sheet and toast, `slow` page transitions. A new stamp may scale from 1.08 to 1 once. With reduced motion use 100 ms fades only. |
| Icons | Lucide only, 2 px stroke, 20 or 22 pt (`directions/src/icons/`, ISC licence). No emoji. |
| Targets | Minimum 44x44 pt; main controls 52 pt high. Small text links get hit slop to 44. |
| Forbidden | Gradients, blur or glass surfaces, stock or generated photos of people. |

With large text (1.3x and above) the screen footer scrolls with the content, and a new field error is scrolled into view. From 600 pt width the column and the footer stay together.

Long names (25+ characters) wrap to two or three lines; never truncate a child's name with an ellipsis, and never place it in a single-line navigation title.

## Components

### Button
Height 52 min, radius `md`, `bodyStrong`, optional 20 pt leading icon. Label wraps; the button grows.

| Variant | Use |
|---|---|
| primary | One per screen |
| secondary | `surface` + `lineStrong` border |
| ghost | Text in `primary`, low-priority alternative |
| danger | Outline in `danger`; filled `danger` only for the emergency card entry point |

States: default; pressed (opacity 0.85, scale 0.98); disabled (`line` fill, `inkMuted` text, `accessibilityState.disabled`); loading (label changes to a progress verb, spinner, repeat presses ignored); focus (3 px `focus` outline, offset 2).

### Field
`label` above, 52 pt input, `surface`, `lineStrong` border 1.5, radius `sm`. Trailing icon marks a picker (chevron, calendar) or an editable draft value (pencil). Segmented control: 44 pt segments, selected segment filled `primary`.
States: empty (placeholder in `inkMuted`); filled; focused (`primary` border 2 px); error (`danger` border plus message below, announced to screen readers); disabled (dashed border, `surfaceAlt`).
Consent checkbox: unchecked by default, 24 pt box inside a 44 pt target, the whole text block toggles it, separate checkbox per consent.

### Child card
Two forms.
- Cover (family home): accent spine 14 pt, `primary` or `stamp` face (further siblings get other tones; the `ink` tone is replaced by `surfaceAlt` in the dark theme), "child passport" overline, arched photo window 64x76, name in `heading`, age, perforation, badge row (wraps). The whole card is one button; its accessibility label joins name, age and badges.
- Data page (child screen): `primary` band with window 84x102 and name, 6 pt `accent` rule, 2x2 grid of label and value.
States: default; pressed; no photo (drawn placeholder or monogram); read-only after a plan ends (badge "read only", no edit affordance); loading skeleton with the same geometry.

### List row
60 pt min, 36 pt icon tile, title `bodyStrong`, subtitle `caption`, chevron when it navigates. Grouped on `surface` with `line` dividers.
States: default; pressed (`surfaceAlt`); attention (tile in `accentSoft`); informational (no chevron, not focusable as a button); hidden for role (lock icon and explanation). Sections a role may not see are normally not rendered at all.

### Sheet
Bottom sheet, `surface`, top radius `lg`, grabber 40x5, scrim 45% ink. Title `heading`, one sentence, actions stacked. Destructive confirmation: danger first, safe action below. Closes by swipe, scrim tap and hardware back; focus is trapped and returns to the trigger.

### Toast
Above the tab bar, 52 pt min, inverse colours (`ink` fill, `bg` text), radius `md`. Success auto-dismisses after 4 s (longer with a screen reader) and may offer undo. Error uses `danger` / `onDanger`, stays until dismissed, offers retry. Announce politely (error: assertively). Never include health data in push notifications; toasts inside the app may name the action only.

### Empty state
Dashed `lineStrong` frame, 36 pt icon, `heading`, one sentence, one primary action. Variants: nothing yet; search without results (no action or "clear search"); offline without cache (retry).
Plan-locked (Android): closed booklet with spine, gift or section icon, "Available in the Family plan", one neutral sentence, a back button. No price, purchase button or website mention.

### Section header
`heading` left, optional text link right, wraps under the title when space is short. Marked as a header for screen readers.

### Badge / status
Pill, 13/18 600, optional 14 pt icon. `warn` (`accent`) allergy; `info` (`primarySoft`) planned; `ok` done; `bad` access ended; `off` dashed, read only; outline on covers. Badges are not interactive. Planned vaccinations are never labelled overdue or missed.

Vaccination stamp: double border (solid + dashed), "done" overline, name, date; alternates `primary` and `stamp`; rotation between -4 and 4 degrees, derived from the record id so it does not change between renders. Screen reader reads one sentence: "Done: name, date". Provide a plain list alternative for long histories and large text.

### QR card
`surface`, radius `lg`, `danger` header strip. QR is always dark on a white plate with a quiet zone, in both themes, at least 200 pt wide; raise screen brightness while visible. Perforation, then expiry date and open count. Below: expiry choice (24 hours / 30 days / 1 year, default 30 days), share and revoke (revoke asks in a sheet).
States: active; expired or revoked (QR removed, not just dimmed, with "create new link"); creating (skeleton); offline (shown from cache with a note; revoke disabled).

### Tab bar
Four items: icon 22 pt inside a 52x30 pill, 12 pt label, 52 pt target. Selected: `primarySoft` pill, `primary` label, `selected` accessibility state. Items follow the role: a nanny or relative gets only tabs that have content for them. Respects the bottom safe area.

## Copy
The app records and shows; it never advises or interprets. Reminder pattern (uk): "За календарем МОЗ заплановано X — уточніть у лікаря". Allergy instructions are attributed to the parent ("Зі слів мами"). All strings live in dictionaries; brand name and domain come from configuration.

## Accessibility notes for implementation
- Role table cells need text alternatives ("yes" / "no"), not only a check or dash.
- Decorative perforation, spine and drawn placeholders are hidden from screen readers.
- Test at 375 and 430 pt width and on a tablet (single column, max width 560).
