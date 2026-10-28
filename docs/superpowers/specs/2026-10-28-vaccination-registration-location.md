# Vaccination registration location

Rename the clinical schedule row action to تسجيل / Register and its dialog to تسجيل التطعيم / Register vaccination. Require an explicit choice between تم أخذ التطعيم خارج العيادة / Taken outside the clinic and بالعيادة / In clinic. Show the existing required vaccine type/trade name and lot fields and optional notes only for the clinic choice.

Use the existing vaccination encounter API: clinic records remain `vaccination_administration`; outside records use `vaccination_history`. Persist `administrationLocation` (`clinic` or `outside`) in canonical fields/answers and the record body. Outside records must not invent an administration date or retain hidden clinic drafts. Both choices retain the schedule snapshot, version checks, duplicate protection, access controls and per-dose drafts. Legacy administration requests and saved records remain compatible.

An alternative would put both choices in clinic administration records, but that would incorrectly count outside vaccinations as clinic administrations. No additional date, source or inventory workflow is introduced.
