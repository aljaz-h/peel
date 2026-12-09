# Peel Mobile Rules

Every screen, component, and feature in Peel must follow these rules. Automated Playwright checks in `tests/e2e/z-mobile-rules.spec.ts` run in the normal E2E suite and fail the build when a rule breaks.

## Layout
- **Mobile first.** Phone layout applies below 768 px (and stacked single-column layouts apply below 961 px). Test widths: 360, 390, 430, and 768 px, portrait and landscape.
- **Single column.** No horizontal page scroll, ever (`document.documentElement.scrollWidth <= window.innerWidth`). Sideways scrolling is allowed only for deliberate chip or tile strips with scroll snap.
- **No tables on phone.** Use compact rows (see Money) or cards below the mobile breakpoint.
- **Dynamic viewport units & safe areas.** Use `dvh`/`svh` instead of `vh`. Keep `viewport-fit=cover` in `src/app.html` and respect `env(safe-area-inset-*)` on top, bottom, and sides.
- **Bottom bar clearance.** Page content always clears the fixed bottom bar (`padding-bottom = bar height + safe-area-inset-bottom`). Floating buttons and toasts sit above the bottom bar.
- **Thumb zone.** Keep the primary action reachable in the thumb zone where practical, with one clear primary action per screen.
- **Calm Home.** Show a few items with "View all" instead of long lists on Home. Empty widgets collapse into a slim "Nothing yet" row. Home stays calm.

## Touch
- **Tap targets.** Every visible interactive control (button, link, input, switch) is at least 44x44 px, with at least 8 px spacing between adjacent targets (except documented exceptions below).
- **No hover-only UI.** Nothing may depend on hover. Wrap hover-only visual styles in `@media (hover: hover)`. Never use a tooltip as the only way to see information.
- **No gesture-only actions.** Swipe, drag, and long press are never the only way to perform an action; every action also exists as a visible control. Avoid the screen edges reserved for iOS/Android back gestures.
- **Touch behavior.** Set `touch-action: manipulation` on interactive controls. Never disable pinch zoom (no `user-scalable=no` or `maximum-scale=1`).
- **Press feedback.** Provide instant press feedback within 100 ms.

## Text and Numbers
- **Inputs >= 16 px.** Text, number, search, email, password, and select inputs must have a computed font size of at least 16 px to prevent iOS Safari zoom on focus.
- **Readable scale.** Body text is at least 14 px, and nothing is below 12 px. Layouts must survive 200% browser zoom and 130% system font size.
- **Overflow & numbers.** Long names truncate cleanly with ellipsis (`text-overflow: ellipsis`). Money uses `font-variant-numeric: tabular-nums`, never wraps mid-number (`white-space: nowrap`), and large amounts (e.g. `-€12,345.67`) fit at 360 px.
- **Short labels.** Keep labels short and plain. Avoid paragraphs of helper text.

## Forms
- **Right input types.** Use `inputmode="decimal"` for money amounts, proper `autocomplete`, `enterkeyhint`, and native date pickers (`type="date"`).
- **Keyboard visibility.** Focused fields and submit buttons stay visible above the on-screen keyboard (respect `visualViewport` where needed). Long forms open as full-screen sheets on phone.
- **No autofocus on load.** Never set `autofocus` on page load (it pops the mobile keyboard unexpectedly).
- **Inline validation.** Validate inline and preserve entered text when an error occurs.

## Navigation and Overlays
- **Bottom bar limit.** At most 5 items in the bottom bar; everything else lives in More.
- **Sheets on phone.** Sheets replace centered modals on phone. They are draggable where applicable, close on back button and backdrop tap, and trap focus.
- **Predictable back button.** Browser/OS back closes the active sheet or overlay first, then navigates back a page. Deep links work directly.
- **Safe destructive actions.** Confirm destructive actions and offer Undo where possible.

## Performance
- **Long lists & images.** Long lists use pagination/virtualisation. Images are lazy-loaded (`loading="lazy"`) and explicitly sized.
- **Budgets.** Main screens interactive in under 2 s on throttled 4x CPU and slow 4G, CLS <= 0.05, and bounded per-route bundles.
- **Composited motion.** Animations use `transform` and `opacity` only and respect Reduce motion.

## PWA
- **Standalone & safe areas.** Standalone display, `theme-color` updated dynamically per theme/mode, and safe-area aware.
- **Offline support.** Clear offline indicator and queued entries that never double-post.
- **Native feel.** Do not hijack pull-to-refresh or overscroll. Any install prompt is gentle and dismissible.

## Accessibility and Themes
- **Contrast & focus.** WCAG AA contrast in Peel, Mono, and AMOLED. Visible focus rings (`:focus-visible`). Accessible labels on every control. Orientation is never locked.
- **Privacy blur.** The "Blur amounts" setting is respected everywhere, including push lock-screen text and local recap images.

## Definition of Done (Phone-Facing Changes)
- Screenshots at 360, 390, and 430 px in Peel, Mono, and AMOLED, covering empty, single-item, many-item, and worst-case long-text states.
- Zero horizontal overflow and zero overlap with the bottom bar or on-screen keyboard.
- All automated Playwright checks in `tests/e2e/z-mobile-rules.spec.ts` passing.

## Automated Checks
Implemented in `tests/e2e/z-mobile-rules.spec.ts` (runs as part of `npm run test:e2e`):
- **Emulated viewports:** 360x740, iPhone SE (375x667), iPhone 14 (390x844), Pixel 7 (412x915), plus landscape (740x360 and 844x390).
- **Every route:**
  - `document.documentElement.scrollWidth <= window.innerWidth`.
  - Every visible button, link, and input is at least 44x44 px (excluding documented exceptions below).
  - The last visible content element clears the fixed bottom navigation bar.
  - Every visible text/number/search/password/email/date input and select has computed `font-size >= 16px`.
  - `<meta name="viewport">` allows pinch zoom and includes `viewport-fit=cover`.

## Documented Exceptions
Every exception to the 44x44 px tap-target rule must be listed here with a clear reason and marked explicitly in markup or test configuration:

| Control | Reason |
| --- | --- |
| `.skip-link` (visually hidden skip link) | Off-screen until focused via keyboard; expands when focused. |
| Inline text links inside prose (`p a`, `.forecast-empty__link`, `.about-link`) | Inline text flow inside a sentence; making inline anchors 44 px tall breaks line-height. |
| `.horizon-btn` (1m / 3m / 6m / 12m chart range pills) | Compact 4-item segmented group in chart header; uses 36 px min-height with generous hit padding and spacing. |
| `.receipt-pill` (inline "Receipt" badge next to transaction title) | Inline badge inside a transaction row; row itself is tappable and opens details. |
| `.nothing-yet-chip` (slim collapsed empty-widget link pills on Home) | Compact 36 px pill links in the slim collapsed row so Home stays calm. |
| `input[type="checkbox"]` inside the Notification channels matrix (`.matrix-table`) | Dense 4-column event x channel matrix on `/settings/notifications`; cells provide comfortable row height. |
| `.accent-swatch` (curated colour circles in Appearance) | 40x40 px circular colour swatches with 10 px gap so all 5 swatches fit cleanly in one row on 360 px phones. |
