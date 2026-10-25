# Independent history section management

The clinical medical-history tab will offer independent editing, saving and cancellation for allergies, chronic conditions and the remaining history fields. Allergy and chronic-condition forms stay side by side on wide screens, stack on phones, and are separated from the general history form by a visible horizontal rule.

Saved data remains in the existing versioned longitudinal-history record. Saving one section merges that section into the latest referenced snapshot on the server and preserves the others. A first section save must not require unfinished fields in unrelated sections; completing a section enforces its own required fields. Existing full-record clients retain their validation rules. Existing saved histories and their archives remain readable.

Administration gains one application, `allergy-conditions`, for the two assessment definitions. General medical-history settings contain narrative and configured general fields only. Both use the existing `medicalHistoryFields` storage, with independent projection, save merging, application levels and closure ownership. Existing permissions must retain equivalent access after the split.

Implementation choices: reuse the existing clinical form inputs, row validation and revision APIs; reuse the examination settings builder with a scope filter. Do not move patient data or remove the existing allergen name catalog.

Alternatives considered: separate clinical record kinds would require migration and complicate existing summaries; independent buttons over an unchanged full-record submission would let one section validate or overwrite another. Section-aware snapshot saves avoid both issues.
