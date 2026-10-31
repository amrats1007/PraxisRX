# Select visit tests on a prescription

The clinical prescription tab needs a section immediately before additional instructions listing the current prescription visit's active requested tests. Each printable request has a checkbox controlling whether it appears on this prescription. Show an empty message when the visit has no printable requests. Support Arabic, English, narrow screens, existing edit permissions and record locks.

Keep selection as `selectedTestOrderIds` in the prescription body and its per-patient/per-visit draft. Missing selection preserves the existing include-all behavior; an explicit empty array prints no tests. Default all requests to selected for compatibility. Saving records the selected IDs, and cancelling restores the saved selection. New prescriptions use the active visit; saved prescriptions use their own stored visit.

Resolve names and instructions from authoritative visit orders for both preview and print, applying selected IDs after excluding cancelled, restricted and foreign-visit requests. Editing preview can override the saved selection without mutating the saved record. Preserve template controls for test inclusion and formatting and immutable issued artifacts.

Approaches: embedding selected names would become stale; a transient browser-only filter would disagree with issued output. Store order IDs with the prescription and filter the existing authoritative server query. No schema or dependency changes. Default selection and this implementation approach are implementation decisions based on existing behavior.
