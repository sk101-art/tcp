# hackYQ Permanent Website Design Brief

## Three stylistic directions

### Theme Name: Operational Graphite
Very dark observability surfaces, acid-lime signal accents, and dense but calm diagnostic hierarchy. It should feel like a mission-control interface rather than a generic SaaS dashboard.

**Probability:** 0.07

### Theme Name: Paper Signal
A light editorial operations workspace with off-white surfaces, ink typography, and red/green status marks treated like annotations in a field notebook. It would make technical work feel more approachable and documented.

**Probability:** 0.03

### Theme Name: Midnight Relay
A cinematic navy command center with restrained electric cyan, hard-edged panels, and subtle star-map motion. It would lean into the uploaded project’s existing cosmic visual language without becoming a neon-heavy gaming interface.

**Probability:** 0.05

## Chosen approach: Operational Graphite

### Design Movement
Contemporary industrial software design informed by Swiss International Typographic Style and mission-control instrumentation: asymmetric rails, modular information bands, strict alignment, and high signal-to-noise density.

### Core Principles
1. **Signal over ornament.** Every color and motion cue communicates system state, selection, or action.
2. **Instrumented depth.** Layered charcoal surfaces, hairline borders, and faint technical textures create hierarchy without decorative noise.
3. **Asymmetric command layout.** A persistent navigation rail and offset content stages establish a sense of operational orientation instead of a centered marketing grid.
4. **Calm urgency.** High-contrast lime highlights and amber warnings are rare, deliberate, and immediately scannable.

### Color Philosophy
The base is near-black graphite to reduce glare during long operational sessions. A signature acid-lime is reserved for healthy state, live selection, and primary action. Cold slate and blue-grey establish secondary structure, while amber and coral are semantic warning colors only. The palette should feel purposeful, not colorful for its own sake.

### Layout Paradigm
Use a persistent left rail, a thin global command header, and a wide content stage that can split into evidence, simulation, and business-impact columns. Prefer offset panels, edge-aligned data rails, and deliberate negative space over a centered collection of equal cards.

### Signature Elements
- A slim lime telemetry line that marks live or healthy state.
- Fine-grain grid overlays and monospaced micro-labels used sparingly as instrumentation.
- Angular panel corners and clipped section markers that echo topology diagrams.

### Interaction Philosophy
Interactions should feel like operating equipment: clear focus rings, immediate state changes, and short status confirmations. Hover states reveal context through borders and signal color rather than oversized motion. Destructive or high-impact actions must ask for confirmation.

### Animation
Use short 140–220ms transitions for panel changes, with opacity and 4–8px translation rather than elastic scaling. Live data may pulse once every 2.4 seconds, but never continuously glow. Route changes should use a subtle stage wipe from the navigation edge. Honor `prefers-reduced-motion` by disabling decorative pulses and translations.

### Typography System
Use `Space Grotesk` for display and navigation labels, paired with `IBM Plex Mono` for telemetry, values, and technical metadata. Headings are compact and assertive; body copy is 14–16px with comfortable line height. Monospace is reserved for values and identifiers so it remains meaningful.

### Brand Essence
hackYQ is the focused command center for SRE teams who need to move from anomaly to decision without losing context. Personality: **precise, vigilant, composed**.

### Brand Voice
Headlines are direct and operational. CTAs describe an observable action, not a vague promise. Microcopy states what changed, what is being monitored, or what needs attention.

Example lines:
- “Trace the signal before it becomes an incident.”
- “Run the scenario against the current topology.”

### Wordmark & Logo
The mark is a compact angular `Y` built from three telemetry traces: two rising paths converge into a grounded stem, with a small lime node at the junction. The wordmark uses a custom-spaced uppercase treatment of `hackYQ`; the symbol should remain recognizable without text and work as a favicon.

### Signature Brand Color
**Signal Lime — `#C7F36B`**. It is the unmistakable healthy-state color of the brand: bright enough to cut through graphite, controlled enough to avoid a gaming aesthetic.

### Implementation reminders
All edited CSS and component files should preserve the Operational Graphite system: graphite base, signal lime semantics, asymmetric command layout, Space Grotesk + IBM Plex Mono, restrained motion, and high-contrast status cues. When in doubt, ask: **Does this choice make the operational signal clearer, or does it dilute it?**

## Style Decisions

The logo may be visually strong, but it must not dominate the first screen; the live command workspace, navigation rail, status bands, and operational panels are the primary hero. Native-looking white controls are off-brand: controls use graphite surfaces and hairline borders, with Signal Lime reserved for healthy, selected, live, or primary states. Cosmic or star-map texture is permitted only as a faint depth layer behind the graphite instrumentation.


## Project Status

The frontend has passed the TypeScript check and production build. Publication should be completed from the project Management UI after a successful checkpoint save.
