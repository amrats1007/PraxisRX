# System Tooltips Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; do not spawn agents for this plan. Steps use checkbox syntax for tracking.

**Goal:** Apply the notes preview design to all system-owned hover hints.

**Architecture:** Shared CSS defines tooltip surfaces. A root delegated host handles explicit `data-tooltip` triggers, including dynamic rows and SVG. Existing specialized surfaces share the skin and keep their interactions.

**Tech Stack:** React, TypeScript, CSS, native popovers, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-27-system-tooltips.md`

## Global Constraints

- Preserve text, accessible names, input validation constraints, click actions, routes, permissions, and stored data.
- Preserve iframe names and modal/card heading props.
- Support Arabic/English, themes, mobile, keyboard, viewport edges, long text, and modal top-layer positioning.
- No product version change, installer work, commits, or data changes.

## Review Focus

Nested hints, disabled controls, inherited modal inertness, existing described-by tokens, removed/dynamically changed triggers, and native SVG titles must not leave duplicate or stale hints.

## Tasks

- [x] Add a failing browser regression for a real header hint and the notes-style surface.
- [x] Implement `system-tooltips.tsx`, `tooltip-popup.tsx`, and shared `tooltip.css`; mount once in `main.tsx`.
- [x] Migrate native HTML hint attributes while preserving accessibility; migrate growth chart hints without replacing chart accessible names.
- [x] Share the surface styling across note previews, comparison chart tooltips, and guardian availability.
- [x] Verify hover/focus/Escape, long mixed text, clipping, modal controls, dynamic/SVG/disabled triggers, scrolling and touch behavior; audit remaining native titles.
- [x] Run the affected existing note/chart/landing/reception cases and production build. Record evidence and limitations.
