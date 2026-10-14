CREATE TABLE IF NOT EXISTS patient_search_terms(patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,normalized_text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reception_preferences(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,body TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0));
CREATE TABLE IF NOT EXISTS visit_registration(visit_id TEXT PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,operating_day TEXT NOT NULL,source TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '');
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
CREATE TABLE IF NOT EXISTS visit_intake_sources(
 visit_id TEXT PRIMARY KEY REFERENCES visits(id),request_id TEXT NOT NULL REFERENCES booking_requests(id),
 original_complaint TEXT NOT NULL,guardian_id TEXT NOT NULL REFERENCES users(id),submitted_at TEXT NOT NULL
);
