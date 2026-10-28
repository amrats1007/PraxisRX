# Shared tooltip appearance

User request: make every system tooltip match the reception notes preview. The approved reference is the body-only notes card: surface background, border plus a 3px teal inline-start edge, 12px corners, restrained shadow, readable wrapping and padding, and viewport-safe sizing without layout shift. Follow-up on 2026-10-27 moves the accent from the top to the right in Arabic and the left in English, according to the system language rather than the content's direction.

Scope: 47 native HTML tooltip attributes across 21 source files (the iframe title is an accessible frame name and remains), growth chart hover titles, and the three existing tooltip surfaces (notes, measurement comparison, guardian availability). Card/modal heading props are not hover hints and remain unchanged.

Replace native hover titles with explicit `data-tooltip` text and preserve their descriptions/accessibility labels. Preserve required/pattern constraints, source text, routing, commands, permissions, and normal click behavior. Use delegated pointer/focus handling so dynamic table rows and SVG points work without per-trigger wrappers. One root host displays hints with hover delay, keyboard focus, Escape dismissal, and touch long press that does not change normal clicks. Render popups in the appropriate modal context and top layer; long text stays readable and scrollable.

Existing specialized chart/notes/landing interactions retain their behavior while sharing the same visual surface. English/numeric content retains its direction inside RTL screens. Version remains 1.0.0. No data or backend changes are required.
