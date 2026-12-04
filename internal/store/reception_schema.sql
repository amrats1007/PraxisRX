CREATE TABLE IF NOT EXISTS patient_search_terms(patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,normalized_text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS appointment_followup_requests(appointment_id TEXT PRIMARY KEY REFERENCES appointments(id),root_record_id TEXT NOT NULL REFERENCES records(id),record_id TEXT NOT NULL REFERENCES records(id),record_version INTEGER NOT NULL CHECK(record_version>0),requested_date TEXT NOT NULL,visit_type TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS appointment_followup_requests_root ON appointment_followup_requests(root_record_id,created_at);
CREATE TABLE IF NOT EXISTS reception_preferences(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,body TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0));
CREATE TABLE IF NOT EXISTS visit_registration(visit_id TEXT PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,operating_day TEXT NOT NULL,source TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS visit_registration_origins(visit_id TEXT PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,origin TEXT NOT NULL CHECK(origin IN ('direct','booking')));
CREATE TABLE IF NOT EXISTS appointment_intake(appointment_id TEXT PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,chief_complaint TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS appointment_doctor_notes(appointment_id TEXT PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS visit_doctor_notes(visit_id TEXT PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS appointment_payment_choices(appointment_id TEXT PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,payment_mode TEXT NOT NULL,transfer_type TEXT NOT NULL DEFAULT '',payment_label_ar TEXT NOT NULL DEFAULT '',payment_label_en TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS reception_refunds(id TEXT PRIMARY KEY,scope_id TEXT NOT NULL,appointment_id TEXT REFERENCES appointments(id),visit_id TEXT REFERENCES visits(id),patient_id TEXT NOT NULL REFERENCES patients(id),fee_minor INTEGER NOT NULL CHECK(fee_minor>=0),payment_mode TEXT NOT NULL,transfer_type TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL CHECK(kind IN ('full','partial')),amount_minor INTEGER NOT NULL CHECK(amount_minor>0),ledger_minor INTEGER NOT NULL DEFAULT 0 CHECK(ledger_minor>=0 AND ledger_minor<=amount_minor),reason TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,payment_label_ar TEXT NOT NULL DEFAULT '',payment_label_en TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS reception_refunds_scope ON reception_refunds(scope_id,created_at,id);
CREATE TABLE IF NOT EXISTS appointment_booking_positions(appointment_id TEXT PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,booking_day TEXT NOT NULL,booking_order INTEGER NOT NULL CHECK(booking_order>0 AND booking_order<=100000),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)));
CREATE UNIQUE INDEX IF NOT EXISTS appointment_booking_position_active ON appointment_booking_positions(booking_day,booking_order) WHERE active=1;
CREATE INDEX IF NOT EXISTS appointment_booking_position_report_day ON appointment_booking_positions(booking_day,appointment_id);
CREATE INDEX IF NOT EXISTS appointment_booking_day ON appointment_booking_positions(booking_day,appointment_id);
CREATE TABLE IF NOT EXISTS appointment_advances(id TEXT PRIMARY KEY,appointment_id TEXT NOT NULL REFERENCES appointments(id),payment_id TEXT NOT NULL REFERENCES payments(id),amount_minor INTEGER NOT NULL CHECK(amount_minor>=0),state TEXT NOT NULL CHECK(state IN ('held','allocated','released')),version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,reason TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS appointment_advances_payment ON appointment_advances(payment_id,state);
CREATE INDEX IF NOT EXISTS appointment_advances_appointment ON appointment_advances(appointment_id,state);
CREATE TABLE IF NOT EXISTS appointment_advance_history(id TEXT PRIMARY KEY,advance_id TEXT NOT NULL REFERENCES appointment_advances(id),version INTEGER NOT NULL,amount_minor INTEGER NOT NULL,state TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,reason TEXT NOT NULL,UNIQUE(advance_id,version));
CREATE TABLE IF NOT EXISTS appointment_transfer_reports(report_id TEXT PRIMARY KEY REFERENCES payment_reports(id),appointment_id TEXT NOT NULL REFERENCES appointments(id),state TEXT NOT NULL CHECK(state IN ('linked','released')),version INTEGER NOT NULL DEFAULT 1,actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,reason TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS appointment_transfer_reports_appointment ON appointment_transfer_reports(appointment_id);
CREATE TABLE IF NOT EXISTS appointment_transfer_history(id TEXT PRIMARY KEY,report_id TEXT NOT NULL REFERENCES appointment_transfer_reports(report_id),version INTEGER NOT NULL,state TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,reason TEXT NOT NULL,UNIQUE(report_id,version));

CREATE INDEX IF NOT EXISTS reception_pending_report_visit ON payment_reports(visit_id) WHERE status='pending';

CREATE TABLE IF NOT EXISTS external_results(
 id TEXT PRIMARY KEY,patient_id TEXT NOT NULL REFERENCES patients(id),visit_id TEXT REFERENCES visits(id),
 name TEXT NOT NULL,category TEXT NOT NULL,test_date TEXT NOT NULL DEFAULT '',source TEXT NOT NULL DEFAULT '',provider TEXT NOT NULL DEFAULT '',
 result TEXT NOT NULL CHECK(json_valid(result)),status TEXT NOT NULL DEFAULT 'captured' CHECK(status IN ('captured','reviewed_signed','superseded')),
 record_id TEXT NOT NULL UNIQUE REFERENCES records(id),source_id TEXT UNIQUE REFERENCES external_results(id),reason TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,
 CHECK(source_id IS NULL OR (source_id<>id AND length(trim(reason))>0))
);
CREATE INDEX IF NOT EXISTS external_results_patient ON external_results(patient_id,created_at,id);
CREATE TABLE IF NOT EXISTS external_result_files(attachment_id TEXT PRIMARY KEY REFERENCES attachments(id),external_result_id TEXT NOT NULL REFERENCES external_results(id));
CREATE INDEX IF NOT EXISTS external_result_files_result ON external_result_files(external_result_id);


CREATE TABLE IF NOT EXISTS booking_requests(
 id TEXT PRIMARY KEY,patient_id TEXT NOT NULL REFERENCES patients(id),guardian_id TEXT NOT NULL REFERENCES users(id),
 start_at TEXT NOT NULL,visit_type TEXT NOT NULL,priority TEXT NOT NULL CHECK(priority IN ('normal','urgent')),
 chief_complaint TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled','expired')),
 appointment_id TEXT UNIQUE REFERENCES appointments(id),reason TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 day_only INTEGER NOT NULL DEFAULT 0 CHECK(day_only IN (0,1)),
 CHECK((status='approved' AND appointment_id IS NOT NULL) OR (status<>'approved' AND appointment_id IS NULL))
);
CREATE INDEX IF NOT EXISTS booking_requests_review ON booking_requests(status,start_at,id);
CREATE INDEX IF NOT EXISTS booking_requests_guardian ON booking_requests(guardian_id,start_at,id);
CREATE TABLE IF NOT EXISTS booking_request_history(
 id TEXT PRIMARY KEY,request_id TEXT NOT NULL REFERENCES booking_requests(id),version INTEGER NOT NULL CHECK(version>0),
 patient_id TEXT NOT NULL REFERENCES patients(id),guardian_id TEXT NOT NULL REFERENCES users(id),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','cancelled','expired')),
 appointment_id TEXT REFERENCES appointments(id),reason TEXT NOT NULL DEFAULT '',
 actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,UNIQUE(request_id,version)
);
-- External test results the guardian reports with a booking request, in the
-- same shape reception records them. They are the guardian's own account for
-- the clinic to read, never clinical records. A result states its outcome as
-- text, as attached report files, or both.
CREATE TABLE IF NOT EXISTS booking_request_external_results(
 id TEXT PRIMARY KEY,request_id TEXT NOT NULL REFERENCES booking_requests(id),position INTEGER NOT NULL CHECK(position>0 AND position<=20),
 name TEXT NOT NULL CHECK(length(trim(name))>0),category TEXT NOT NULL CHECK(length(trim(category)) BETWEEN 1 AND 200),
 test_date TEXT NOT NULL DEFAULT '',source TEXT NOT NULL DEFAULT '',provider TEXT NOT NULL DEFAULT '',
 result TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,UNIQUE(request_id,position)
);
-- Report files a guardian uploads for those results. A file is staged by its
-- uploader for one linked patient, then linked once when the request is sent.
CREATE TABLE IF NOT EXISTS booking_request_files(
 id TEXT PRIMARY KEY,patient_id TEXT NOT NULL REFERENCES patients(id),guardian_id TEXT NOT NULL REFERENCES users(id),
 request_id TEXT REFERENCES booking_requests(id),result_id TEXT REFERENCES booking_request_external_results(id),
 name TEXT NOT NULL,media_type TEXT NOT NULL,size INTEGER NOT NULL CHECK(size>0),blob_key TEXT NOT NULL,created_at TEXT NOT NULL,
 CHECK((request_id IS NULL)=(result_id IS NULL))
);
CREATE INDEX IF NOT EXISTS booking_request_files_result ON booking_request_files(result_id);
CREATE TABLE IF NOT EXISTS visit_intake_sources(
 visit_id TEXT PRIMARY KEY REFERENCES visits(id),request_id TEXT NOT NULL REFERENCES booking_requests(id),
 original_complaint TEXT NOT NULL,guardian_id TEXT NOT NULL REFERENCES users(id),submitted_at TEXT NOT NULL
);
