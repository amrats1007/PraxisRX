CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, portal TEXT NOT NULL CHECK(portal IN ('staff','guardian')), username TEXT NOT NULL, name TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', identity TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT '', theme TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, permissions TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0, temp_expires TEXT, created_at TEXT NOT NULL, UNIQUE(portal,username));
CREATE TABLE IF NOT EXISTS staff_workspace_roles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, workspace_role TEXT NOT NULL CHECK(workspace_role IN ('doctor','assistant','admin')));
CREATE TABLE IF NOT EXISTS account_photos(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, avatar TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), csrf TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS guardian_pending_registrations(guardian_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS guardian_link_codes(guardian_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS policies(id TEXT PRIMARY KEY, kind TEXT NOT NULL, language TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, version INTEGER NOT NULL, published INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, UNIQUE(kind,language,version));
CREATE TABLE IF NOT EXISTS policy_footer(kind TEXT NOT NULL, language TEXT NOT NULL, visible INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, PRIMARY KEY(kind,language));
CREATE TABLE IF NOT EXISTS policy_requirements(kind TEXT PRIMARY KEY, required INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS acknowledgements(user_id TEXT NOT NULL REFERENCES users(id), policy_id TEXT NOT NULL REFERENCES policies(id), acknowledged_at TEXT NOT NULL, PRIMARY KEY(user_id,policy_id));
CREATE TABLE IF NOT EXISTS credential_deliveries(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),actor_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS patients(id TEXT PRIMARY KEY, name TEXT NOT NULL, dob TEXT NOT NULL DEFAULT '', dob_estimated INTEGER NOT NULL DEFAULT 0, gender TEXT NOT NULL DEFAULT 'unknown', national_id TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', guardians TEXT NOT NULL DEFAULT '[]', contacts TEXT NOT NULL DEFAULT '[]', temporary INTEGER NOT NULL DEFAULT 0, identity_reason TEXT NOT NULL DEFAULT '', canonical_id TEXT REFERENCES patients(id), version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS patient_search ON patients(name,phone);
CREATE TABLE IF NOT EXISTS registry_history(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), body TEXT NOT NULL, actor_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bindings(id TEXT PRIMARY KEY, guardian_id TEXT NOT NULL REFERENCES users(id), patient_id TEXT NOT NULL REFERENCES patients(id), relationship TEXT NOT NULL, verified_by TEXT NOT NULL REFERENCES users(id), verified_at TEXT NOT NULL, evidence_note TEXT NOT NULL, verification_visit_id TEXT REFERENCES visits(id), revoked_at TEXT, reason TEXT NOT NULL DEFAULT '');
CREATE UNIQUE INDEX IF NOT EXISTS active_binding ON bindings(guardian_id,patient_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS active_binding_patient ON bindings(patient_id) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS merges(id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES patients(id), target_id TEXT NOT NULL REFERENCES patients(id), actor_id TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS appointments(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), start_at TEXT NOT NULL, end_at TEXT NOT NULL, visit_type TEXT NOT NULL, priority TEXT NOT NULL CHECK(priority IN ('normal','urgent')), source TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', price_minor INTEGER NOT NULL CHECK(price_minor>=0), status TEXT NOT NULL DEFAULT 'scheduled', cancelled_reason TEXT NOT NULL DEFAULT '', actor_id TEXT NOT NULL, arrived_at TEXT, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS appointment_time ON appointments(start_at,end_at,status);
CREATE INDEX IF NOT EXISTS appointment_start_second ON appointments(substr(start_at,1,19));
CREATE INDEX IF NOT EXISTS appointment_end_second ON appointments(substr(end_at,1,19));
CREATE INDEX IF NOT EXISTS appointment_patient ON appointments(patient_id,status,end_at);
CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), appointment_id TEXT REFERENCES appointments(id), visit_type TEXT NOT NULL, priority TEXT NOT NULL CHECK(priority IN ('normal','urgent')), slot_at TEXT NOT NULL, arrived_at TEXT NOT NULL, queue_order INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'waiting', requirements TEXT NOT NULL, observations TEXT NOT NULL DEFAULT '{}', observation_history TEXT NOT NULL DEFAULT '[]', chief_complaint TEXT NOT NULL DEFAULT '', clinical_finalized_at TEXT, cancelled_at TEXT, cancellation_reason TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS visit_queue ON visits(status,queue_order,slot_at);
CREATE TABLE IF NOT EXISTS room_sessions(id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id), entered_at TEXT NOT NULL, entered_by TEXT NOT NULL, exited_at TEXT, exited_by TEXT);
DROP INDEX IF EXISTS single_room;
CREATE UNIQUE INDEX IF NOT EXISTS active_room_visit ON room_sessions(visit_id) WHERE exited_at IS NULL;
CREATE INDEX IF NOT EXISTS room_visit ON room_sessions(visit_id);
CREATE INDEX IF NOT EXISTS visit_patient ON visits(patient_id,arrived_at);
CREATE INDEX IF NOT EXISTS visit_report_arrival ON visits(substr(arrived_at,1,19),patient_id);
CREATE INDEX IF NOT EXISTS visit_appointment ON visits(appointment_id);
CREATE INDEX IF NOT EXISTS visit_patient_recent ON visits(patient_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS room_exit_time ON room_sessions(julianday(exited_at));
CREATE INDEX IF NOT EXISTS room_report_exit ON room_sessions(substr(exited_at,1,19));
CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), visit_id TEXT REFERENCES visits(id), kind TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'saved', restricted INTEGER NOT NULL DEFAULT 0, restriction_reason TEXT NOT NULL DEFAULT '', signed_by TEXT, signed_at TEXT, source_id TEXT REFERENCES records(id), version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS record_timeline ON records(patient_id,created_at);
CREATE INDEX IF NOT EXISTS record_source_revision ON records(source_id,patient_id,kind,visit_id);
CREATE TABLE IF NOT EXISTS record_restrictions(id TEXT PRIMARY KEY, record_id TEXT NOT NULL REFERENCES records(id), restricted INTEGER NOT NULL, reason TEXT NOT NULL, actor_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS test_orders(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), visit_id TEXT REFERENCES visits(id), name TEXT NOT NULL, category TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ordered', result TEXT NOT NULL DEFAULT '', reviewed_by TEXT, reviewed_at TEXT, restricted INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS guardian_test_submissions(
  test_order_id TEXT PRIMARY KEY REFERENCES test_orders(id) ON DELETE CASCADE,
  guardian_id TEXT NOT NULL,
  result TEXT NOT NULL,
  submitted_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS guardian_test_submission_files(
  id TEXT PRIMARY KEY,
  test_order_id TEXT NOT NULL REFERENCES test_orders(id) ON DELETE CASCADE,
  guardian_id TEXT NOT NULL,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  blob_key TEXT NOT NULL UNIQUE,
  linked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS guardian_test_submission_files_order ON guardian_test_submission_files(test_order_id,guardian_id,linked,created_at,id);
CREATE TABLE IF NOT EXISTS charges(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), visit_id TEXT REFERENCES visits(id), appointment_id TEXT REFERENCES appointments(id), description TEXT NOT NULL, amount_minor INTEGER NOT NULL, original_id TEXT REFERENCES charges(id), reason TEXT NOT NULL DEFAULT '', actor_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS consultation_once ON charges(visit_id) WHERE description='consultation';
-- Read-only historical proofs/foreign keys for confirmed receipts. No active
-- transfer creation, review, linking, channel selection or settlement flow exists.
CREATE TABLE IF NOT EXISTS payment_reports(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), visit_id TEXT REFERENCES visits(id), amount_minor INTEGER NOT NULL CHECK(amount_minor>0), channel_id TEXT NOT NULL, channel_snapshot TEXT NOT NULL, reference TEXT NOT NULL, transferred_at TEXT NOT NULL, proof_id TEXT, status TEXT NOT NULL DEFAULT 'pending', reason TEXT NOT NULL DEFAULT '', verified_by TEXT, verified_at TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), visit_id TEXT REFERENCES visits(id), report_id TEXT UNIQUE REFERENCES payment_reports(id), method TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>0), reference TEXT NOT NULL DEFAULT '', actor_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payment_allocations(id TEXT PRIMARY KEY,payment_id TEXT NOT NULL REFERENCES payments(id),charge_id TEXT NOT NULL REFERENCES charges(id),amount_minor INTEGER NOT NULL CHECK(amount_minor<>0),reason TEXT NOT NULL,actor_id TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS allocation_payment ON payment_allocations(payment_id,created_at);
CREATE INDEX IF NOT EXISTS allocation_charge ON payment_allocations(charge_id,created_at);
CREATE TABLE IF NOT EXISTS refunds(id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES payments(id), visit_id TEXT REFERENCES visits(id), request_group_id TEXT, amount_minor INTEGER NOT NULL CHECK(amount_minor>0), reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested', requested_by TEXT NOT NULL, approved_by TEXT, approved_at TEXT, executed_by TEXT, executed_at TEXT, reference TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS register_sessions(id TEXT PRIMARY KEY, opened_by TEXT NOT NULL, opening_minor INTEGER NOT NULL CHECK(opening_minor>=0), opened_at TEXT NOT NULL, closed_by TEXT, closed_at TEXT, counted_minor INTEGER, reason TEXT NOT NULL DEFAULT '');
CREATE UNIQUE INDEX IF NOT EXISTS single_register ON register_sessions((1)) WHERE closed_at IS NULL;
CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY, patient_id TEXT REFERENCES patients(id), record_id TEXT REFERENCES records(id), test_order_id TEXT REFERENCES test_orders(id), uploaded_by TEXT NOT NULL, name TEXT NOT NULL, media_type TEXT NOT NULL, size INTEGER NOT NULL, blob_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS public_assets(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind='logo'),media_type TEXT NOT NULL,blob_key TEXT NOT NULL UNIQUE,hash TEXT NOT NULL,actor_id TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS print_paper_assets(id TEXT PRIMARY KEY,media_type TEXT NOT NULL,blob_key TEXT NOT NULL UNIQUE,hash TEXT NOT NULL,actor_id TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS print_templates(id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', tested_at TEXT, tested_by TEXT, test_reason TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS print_artifacts(id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id), record_id TEXT NOT NULL REFERENCES records(id), template_id TEXT NOT NULL REFERENCES print_templates(id), template_version INTEGER NOT NULL, record_version INTEGER NOT NULL, hash TEXT NOT NULL, blob_key TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS backups(id TEXT PRIMARY KEY, path TEXT NOT NULL, hash TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS commands(actor_id TEXT NOT NULL, command_key TEXT NOT NULL, action TEXT NOT NULL, resource TEXT NOT NULL, payload_hash TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(actor_id,command_key));
CREATE INDEX IF NOT EXISTS command_event_lookup ON commands(actor_id,action,resource,created_at);
CREATE TABLE IF NOT EXISTS command_permissions(actor_id TEXT NOT NULL,command_key TEXT NOT NULL,requirements TEXT NOT NULL,PRIMARY KEY(actor_id,command_key),FOREIGN KEY(actor_id,command_key) REFERENCES commands(actor_id,command_key));
CREATE TABLE IF NOT EXISTS command_applications(actor_id TEXT NOT NULL,command_key TEXT NOT NULL,applications TEXT NOT NULL,PRIMARY KEY(actor_id,command_key),FOREIGN KEY(actor_id,command_key) REFERENCES commands(actor_id,command_key));
CREATE TABLE IF NOT EXISTS data_migrations(key TEXT PRIMARY KEY,applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS access_roles(id TEXT PRIMARY KEY,name_ar TEXT NOT NULL,name_en TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0));
CREATE TABLE IF NOT EXISTS access_role_grants(role_id TEXT NOT NULL REFERENCES access_roles(id) ON DELETE CASCADE,application_id TEXT NOT NULL,level INTEGER NOT NULL CHECK(level IN (0,1,2,3,5)),PRIMARY KEY(role_id,application_id));
CREATE TABLE IF NOT EXISTS account_application_access(user_id TEXT PRIMARY KEY REFERENCES users(id),role_id TEXT REFERENCES access_roles(id),version INTEGER NOT NULL CHECK(version>0));
CREATE TABLE IF NOT EXISTS account_application_overrides(user_id TEXT NOT NULL REFERENCES account_application_access(user_id) ON DELETE CASCADE,application_id TEXT NOT NULL,level INTEGER NOT NULL CHECK(level IN (0,1,2,3,5)),PRIMARY KEY(user_id,application_id));
CREATE INDEX IF NOT EXISTS account_application_role ON account_application_access(role_id);
CREATE TABLE IF NOT EXISTS account_access_versions(user_id TEXT PRIMARY KEY REFERENCES users(id),version INTEGER NOT NULL CHECK(version>0));
CREATE TABLE IF NOT EXISTS system_roles(id TEXT PRIMARY KEY CHECK(id IN ('doctor','assistant','admin','management','guardian')),version INTEGER NOT NULL CHECK(version>0));
CREATE TABLE IF NOT EXISTS system_role_customizations(role_id TEXT PRIMARY KEY REFERENCES system_roles(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS system_role_grants(role_id TEXT NOT NULL REFERENCES system_roles(id) ON DELETE CASCADE,application_id TEXT NOT NULL,level INTEGER NOT NULL CHECK(level IN (0,1,2,3,5)),PRIMARY KEY(role_id,application_id));
CREATE TABLE IF NOT EXISTS system_role_scope_grants(role_id TEXT NOT NULL REFERENCES system_roles(id) ON DELETE CASCADE,scope_id TEXT NOT NULL,application_id TEXT NOT NULL,level INTEGER NOT NULL CHECK(level IN (0,1,2,3,5)),PRIMARY KEY(role_id,scope_id,application_id));
CREATE TABLE IF NOT EXISTS system_role_definitions(id TEXT PRIMARY KEY,base_role TEXT NOT NULL CHECK(base_role IN ('doctor','assistant','admin')),name_ar TEXT NOT NULL,name_en TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0),deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)));
CREATE TABLE IF NOT EXISTS custom_system_role_grants(role_id TEXT NOT NULL REFERENCES system_role_definitions(id) ON DELETE CASCADE,application_id TEXT NOT NULL,level INTEGER NOT NULL CHECK(level IN (0,1,2,3,5)),PRIMARY KEY(role_id,application_id));
CREATE TABLE IF NOT EXISTS custom_system_role_scope_grants(role_id TEXT NOT NULL REFERENCES system_role_definitions(id) ON DELETE CASCADE,scope_id TEXT NOT NULL,application_id TEXT NOT NULL,level INTEGER NOT NULL CHECK(level IN (0,1,2,3,5)),PRIMARY KEY(role_id,scope_id,application_id));
CREATE TABLE IF NOT EXISTS system_role_memberships(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,role_id TEXT NOT NULL REFERENCES system_role_definitions(id));
CREATE TABLE IF NOT EXISTS command_access(actor_id TEXT NOT NULL,command_key TEXT NOT NULL,levels TEXT NOT NULL,PRIMARY KEY(actor_id,command_key),FOREIGN KEY(actor_id,command_key) REFERENCES commands(actor_id,command_key));
CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, action TEXT NOT NULL, resource TEXT NOT NULL, created_at TEXT NOT NULL, request_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, actor_id TEXT NOT NULL, action TEXT NOT NULL, resource TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS command_resource_history ON commands(resource,action,created_at);
CREATE INDEX IF NOT EXISTS audit_resource_history ON audit(resource,action,created_at);
CREATE INDEX IF NOT EXISTS room_visit_history ON room_sessions(visit_id,entered_at,id);
CREATE TABLE IF NOT EXISTS notification_reads(user_id TEXT NOT NULL REFERENCES users(id), event_id TEXT NOT NULL, read_at TEXT NOT NULL, PRIMARY KEY(user_id,event_id));
CREATE TABLE IF NOT EXISTS notification_policy_versions(version INTEGER PRIMARY KEY,from_seq INTEGER NOT NULL,policy TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS notification_policy_boundary ON notification_policy_versions(from_seq,version);
CREATE TABLE IF NOT EXISTS notification_cursors(user_id TEXT PRIMARY KEY REFERENCES users(id),seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notification_decisions(user_id TEXT NOT NULL REFERENCES users(id),event_id TEXT NOT NULL,seq INTEGER NOT NULL,policy_version INTEGER NOT NULL,bell INTEGER NOT NULL,popup INTEGER NOT NULL,sound INTEGER NOT NULL,decision TEXT NOT NULL,reason_ar TEXT NOT NULL,reason_en TEXT NOT NULL,legacy INTEGER NOT NULL DEFAULT 0,presentation_status TEXT NOT NULL DEFAULT 'normal',presented_at TEXT,PRIMARY KEY(user_id,event_id));
CREATE INDEX IF NOT EXISTS notification_decisions_feed ON notification_decisions(user_id,seq DESC);
CREATE INDEX IF NOT EXISTS notification_decisions_history ON notification_decisions(seq DESC,user_id);
CREATE INDEX IF NOT EXISTS charge_patient ON charges(patient_id,created_at);
CREATE INDEX IF NOT EXISTS charge_original ON charges(original_id);
CREATE INDEX IF NOT EXISTS payment_patient ON payments(patient_id,created_at);
CREATE INDEX IF NOT EXISTS refund_payment ON refunds(payment_id,status);
CREATE INDEX IF NOT EXISTS test_patient ON test_orders(patient_id,created_at);
CREATE INDEX IF NOT EXISTS attachment_patient ON attachments(patient_id,created_at);
CREATE INDEX IF NOT EXISTS attachment_record ON attachments(record_id);
CREATE INDEX IF NOT EXISTS attachment_order ON attachments(test_order_id);
CREATE INDEX IF NOT EXISTS session_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS record_visit ON records(visit_id);
CREATE INDEX IF NOT EXISTS record_source ON records(source_id);
CREATE INDEX IF NOT EXISTS patient_canonical ON patients(canonical_id);
CREATE INDEX IF NOT EXISTS record_recent ON records(created_at,id);
CREATE INDEX IF NOT EXISTS record_report_creation ON records(substr(created_at,1,19));
CREATE INDEX IF NOT EXISTS test_recent ON test_orders(created_at,id);
CREATE INDEX IF NOT EXISTS charge_recent ON charges(created_at,id);
CREATE INDEX IF NOT EXISTS payment_recent ON payments(created_at,id);
CREATE INDEX IF NOT EXISTS charge_report_creation ON charges(substr(created_at,1,19));
CREATE INDEX IF NOT EXISTS payment_report_creation ON payments(substr(created_at,1,19));
CREATE INDEX IF NOT EXISTS allocation_report_creation ON payment_allocations(substr(created_at,1,19));
CREATE INDEX IF NOT EXISTS executed_refund_report_time ON refunds(substr(executed_at,1,19)) WHERE status='executed';
CREATE INDEX IF NOT EXISTS transfer_recent ON payment_reports(created_at,id);
CREATE INDEX IF NOT EXISTS refund_recent ON refunds(created_at,id);
CREATE INDEX IF NOT EXISTS patient_recent ON patients(created_at,id);
CREATE INDEX IF NOT EXISTS appointment_recent ON appointments(created_at,id);
CREATE INDEX IF NOT EXISTS visit_recent ON visits(created_at,id);
CREATE INDEX IF NOT EXISTS registry_timeline ON registry_history(patient_id,created_at,id);


CREATE TABLE IF NOT EXISTS measurement_catalog_history(key TEXT PRIMARY KEY,body TEXT NOT NULL,applied_at TEXT NOT NULL);
-- Guardian messages: one conversation per guardian account with the shared clinic team.
-- Names deliberately differ from the retired chat_* storage removed by its upgrade.
CREATE TABLE IF NOT EXISTS family_conversations(id TEXT PRIMARY KEY, guardian_id TEXT NOT NULL UNIQUE REFERENCES users(id), last_seq INTEGER NOT NULL DEFAULT 0, last_message_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS family_conversation_recent ON family_conversations(last_message_at DESC,id);
CREATE TABLE IF NOT EXISTS family_conversation_messages(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES family_conversations(id), seq INTEGER NOT NULL CHECK(seq>0), author_id TEXT NOT NULL REFERENCES users(id), author_portal TEXT NOT NULL CHECK(author_portal IN ('staff','guardian')), body TEXT NOT NULL DEFAULT '', patient_id TEXT REFERENCES patients(id), file_name TEXT NOT NULL DEFAULT '', file_media_type TEXT NOT NULL DEFAULT '', file_size INTEGER NOT NULL DEFAULT 0, file_blob_key TEXT UNIQUE, created_at TEXT NOT NULL, UNIQUE(conversation_id,seq));
CREATE TABLE IF NOT EXISTS family_conversation_reads(conversation_id TEXT NOT NULL REFERENCES family_conversations(id), user_id TEXT NOT NULL REFERENCES users(id), seq INTEGER NOT NULL, read_at TEXT NOT NULL, PRIMARY KEY(conversation_id,user_id));
CREATE INDEX IF NOT EXISTS family_conversation_reader ON family_conversation_reads(user_id,conversation_id);
