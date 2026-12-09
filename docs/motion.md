# Peel — Motion Audit (`docs/motion.md`)

Audit of every screen on desktop and phone for places where UI jumps, snaps, or appears/disappears instantly.
Priorities: **high** (used constantly), **medium** (noticed regularly), **low** (occasional / subtle).

## Shared Motion System & Accessibility
- `high` — Global motion tokens: add shared spring easing (`--ease-spring`) and consistent durations (`140ms`, `220ms`, `280ms`, never > `400ms`) in `tokens.css` so every component shares one feel.
- `high` — Reduce motion override: add a "Reduce motion" switch in Settings (`data-reduce-motion="true"`) that overrides OS `prefers-reduced-motion`, disabling spatial movement/scaling everywhere while keeping instant color/focus feedback.
- `high` — Theme switch flash/snap: switching Dark/Light/System snaps all surface colors abruptly; add a short (`200ms`) scoped color transition (`html.theme-transitioning`) during the toggle only, with no initial-load flash.

## Shell & Navigation (Desktop & Phone)
- `high` — Desktop top nav pill (`AppShell.svelte`): active lime pill jumps between Home/Money/Subs/Goals/Stats/What if instead of sliding smoothly from old item to new (even first → last).
- `high` — Phone bottom nav bar (`AppShell.svelte`): active lime indicator jumps between Home/Money/Subs/Goals/More instead of sliding smoothly with the same reusable indicator.
- `high` — Route changes (`+layout.svelte`): pages swap instantaneously with no continuity; add View Transitions API (`onNavigate` + `document.startViewTransition`) with a subtle `180ms` fade+slide while keeping desktop header and phone bottom nav fixed, plus CSS fallback and focus management.
- `high` — Phone "More" menu (`AppShell.svelte`): opens as a centered modal that pops in instantly; make it a bottom sheet on phone that slides up and supports pointer drag-to-dismiss with spring settle.
- `medium` — Header action buttons (Command bar, Blur, Theme, Settings): lack press feedback (`scale(0.97)`) and eased focus rings.

## Reusable Controls & Overlays
- `high` — `SegmentedControl.svelte` (used on Money filter, Add Entry type, Goals deposit/withdraw, Stats period, Settings theme, Owed/Owing): active lime pill snaps instead of sliding smoothly using the shared sliding indicator.
- `high` — `Modal.svelte`: backdrop and dialog pop in and out instantaneously; animate backdrop opacity and dialog scale/slide (`180ms`, compositor-only `transform` + `opacity`).
- `high` — `CommandBar.svelte` (Ctrl+K / Cmd+K): overlay and palette pop in/out abruptly; animate subtle scale + opacity entrance/exit (`160ms`).
- `high` — `Select.svelte`: dropdown menu appears/disappears instantly; add subtle `140ms` scale+opacity entrance from trigger origin.
- `high` — `Progress.svelte` (Goals, category limits): animates `width` (triggers layout recalculation); switch to compositor-only `transform: scaleX(...)` with `transform-origin: left`.
- `medium` — `Button.svelte` & interactive cards: add `@media (hover: hover)` subtle hover lift on desktop only, keep press scale (`0.98`), ease focus-visible rings, and support loading → done visual feedback on save actions.
- `medium` — `Field.svelte` validation errors: error messages snap in; ease them in with `150ms` opacity + slight translateY.
- `medium` — `ToastHost.svelte`: verify `svelte-sonner` slide-in, stacking, and swipe-to-dismiss work smoothly and respect reduced motion.
- `medium` — `EmptyState.svelte`: appears statically on empty screens; add a gentle one-time fade+rise (`220ms`, no infinite loop, skipped with reduced motion).

## Screen-by-Screen Audit
### Home (`/`)
- `high` — Safe-to-spend hero number (`RollingSafeToSpend.svelte`): already uses `@number-flow/svelte`, but does not respect the in-app "Reduce motion" override (`animated={!preferences.effectiveReducedMotion}`); wire it in and avoid unnecessary replays.
- `high` — Safe-to-spend tick gauge (`TickBar.svelte`): animates ticks in on mount, but needs to respect `data-reduce-motion="true"`.
- `medium` — Forecast chart (`ForecastChart.svelte`): bars appear abruptly and hover readout snaps in; add subtle one-time entrance fade and smooth hover readout transition.
- `low` — Home account cards & upcoming bill rows: subtle desktop-only hover lift and press feedback.

### Money (`/money`)
- `high` — Adding / deleting / undoing a transaction: rows appear and vanish instantaneously; animate newly inserted or restored rows subtly and collapse/fade deleted rows on interactive actions ONLY (never animate initial list load or paginated 500k rows).
- `medium` — Filter segmented control (All / Income / Expenses): inherits sliding pill from `SegmentedControl`.
- `medium` — Favorites bar (`FavoritesBar.svelte`): tap feedback on one-tap chips; keep drag/reorder smooth.
- `low` — Loading more rows (`Load more`): subtle loading state without layout shift.

### Subscriptions & Bills (`/subs`)
- `medium` — Marking a bill paid / dismissing a spotted subscription: card/row state changes abruptly; add subtle press and state transition feedback.
- `low` — Bill cushion toggle / calendar link: smooth focus & press feedback.

### Goals (`/goals`)
- `high` — Goal progress bars (`Progress.svelte`): switch from `width` animation to GPU `transform: scaleX(...)`.
- `medium` — Goal reached 100% celebration banner: appears statically; add a subtle one-time entrance pop (`scale` + `opacity`, skipped with reduced motion).
- `medium` — Goal card drag/keyboard reorder (`svelte-dnd-action` + `animate:flip`): already animates; ensure `flipDurationMs` becomes `0` when reduced motion is enabled.

### Stats (`/stats`)
- `medium` — Monthly spending chart (`MonthlySpendingChart.svelte`): bars redraw abruptly when switching range (3m / 6m / 12m); add smooth bar transform/opacity transition and smooth hover readout.
- `medium` — Period picker & category limit bars: inherit sliding pill (`SegmentedControl`) and compositor `scaleX` progress bar (`Progress`).
- `low` — Monthly recap card: gentle modal open/close via `Modal.svelte`.

### What If (`/what-if`)
- `medium` — Scenario sliders & projected balance changes: projected totals snap when dragging sliders; smooth transitions on bars/cards without blocking input.
- `low` — Scenario preset chips: press feedback.

### Settings (`/settings`), Connections (`/connections`), Calendar (`/calendar`), Trash (`/trash`), Login (`/login`)
- `high` — Settings Looks section: add "Reduce motion" switch right under Blur amounts; theme `SegmentedControl` gets the sliding pill.
- `medium` — Category drag-reorder (`svelte-dnd-action` + `animate:flip`): respect reduced motion (`flipDurationMs: 0` when reduced motion is on).
- `medium` — Notification inbox items & Trash restore/delete buttons: subtle feedback on interactive mutations.
- `low` — Login / 2FA form errors: inherit eased error appearance from `Field.svelte`.

## Intentionally NOT Animated
- **Initial render of large transaction tables & virtualised/paginated rows (`/money`, 500k dataset)**: animating rows on first load hurts perceived speed and 500k performance.
- **Persistent/looping animations**: no bouncing icons, pulsing badges, or continuous float loops on empty states (distracting and noisy).
- **Layout properties (`width`, `height`, `top`, `left`)**: avoided in favor of `transform` and `opacity` to guarantee 0 CLS and 60 fps on throttled CPUs.
