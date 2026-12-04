CREATE INDEX IF NOT EXISTS family_conversation_message_author_seq
 ON family_conversation_messages(conversation_id,author_portal,seq);
CREATE INDEX IF NOT EXISTS family_conversation_guardian_summary
 ON family_conversations(last_guardian_seq,last_seq,id) WHERE last_seq>0 AND last_guardian_seq>0;

-- Track the latest guardian message in the same transaction as the thread.
CREATE TRIGGER IF NOT EXISTS family_guardian_seq_insert AFTER INSERT ON family_conversation_messages
WHEN new.author_portal='guardian' BEGIN
 UPDATE family_conversations SET last_guardian_seq=new.seq WHERE id=new.conversation_id AND last_guardian_seq<new.seq;
END;
CREATE TRIGGER IF NOT EXISTS family_guardian_seq_delete AFTER DELETE ON family_conversation_messages
WHEN old.author_portal='guardian' BEGIN
 UPDATE family_conversations SET last_guardian_seq=COALESCE((SELECT seq FROM family_conversation_messages
  WHERE conversation_id=old.conversation_id AND author_portal='guardian' ORDER BY seq DESC LIMIT 1),0)
 WHERE id=old.conversation_id AND last_guardian_seq=old.seq;
END;
CREATE TRIGGER IF NOT EXISTS family_guardian_seq_update AFTER UPDATE OF conversation_id,author_portal,seq ON family_conversation_messages
WHEN (old.author_portal='guardian' OR new.author_portal='guardian') AND
 (old.conversation_id<>new.conversation_id OR old.author_portal<>new.author_portal OR old.seq<>new.seq) BEGIN
 UPDATE family_conversations SET last_guardian_seq=COALESCE((SELECT seq FROM family_conversation_messages
  WHERE conversation_id=family_conversations.id AND author_portal='guardian' ORDER BY seq DESC LIMIT 1),0)
 WHERE id IN (old.conversation_id,new.conversation_id);
END;

-- Stable integer keys survive VACUUM and backup restore. The FTS table keeps
-- only tokens. The live source fields and bindings decide whether a hit matches.
CREATE TABLE IF NOT EXISTS family_message_search_sources(
 id INTEGER PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL, UNIQUE(source,source_id)
);
CREATE VIRTUAL TABLE IF NOT EXISTS family_message_search_fts
 USING fts5(name,name_en,phone,content='',contentless_delete=1,tokenize='trigram',detail='none');

CREATE TRIGGER IF NOT EXISTS family_message_search_user_insert AFTER INSERT ON users BEGIN
 INSERT INTO family_message_search_sources(source,source_id) VALUES('user',new.id);
 INSERT INTO family_message_search_fts(rowid,name,name_en,phone)
 VALUES(last_insert_rowid(),new.name,new.name_en,new.phone);
END;
CREATE TRIGGER IF NOT EXISTS family_message_search_user_delete AFTER DELETE ON users BEGIN
 DELETE FROM family_message_search_fts WHERE rowid=(SELECT id FROM family_message_search_sources WHERE source='user' AND source_id=old.id);
 DELETE FROM family_message_search_sources WHERE source='user' AND source_id=old.id;
END;
CREATE TRIGGER IF NOT EXISTS family_message_search_user_update AFTER UPDATE OF id,name,name_en,phone ON users
WHEN old.id<>new.id OR old.name<>new.name OR old.name_en<>new.name_en OR old.phone<>new.phone BEGIN
 UPDATE family_message_search_sources SET source_id=new.id WHERE source='user' AND source_id=old.id AND old.id<>new.id;
 UPDATE family_message_search_fts SET name=new.name,name_en=new.name_en,phone=new.phone
 WHERE rowid=(SELECT id FROM family_message_search_sources WHERE source='user' AND source_id=new.id);
END;

CREATE TRIGGER IF NOT EXISTS family_message_search_patient_insert AFTER INSERT ON patients BEGIN
 INSERT INTO family_message_search_sources(source,source_id) VALUES('patient',new.id);
 INSERT INTO family_message_search_fts(rowid,name,name_en,phone)
 VALUES(last_insert_rowid(),new.name,'','');
END;
CREATE TRIGGER IF NOT EXISTS family_message_search_patient_delete AFTER DELETE ON patients BEGIN
 DELETE FROM family_message_search_fts WHERE rowid=(SELECT id FROM family_message_search_sources WHERE source='patient' AND source_id=old.id);
 DELETE FROM family_message_search_sources WHERE source='patient' AND source_id=old.id;
END;
CREATE TRIGGER IF NOT EXISTS family_message_search_patient_update AFTER UPDATE OF id,name ON patients
WHEN old.id<>new.id OR old.name<>new.name BEGIN
 UPDATE family_message_search_sources SET source_id=new.id WHERE source='patient' AND source_id=old.id AND old.id<>new.id;
 UPDATE family_message_search_fts SET name=new.name,name_en='',phone=''
 WHERE rowid=(SELECT id FROM family_message_search_sources WHERE source='patient' AND source_id=new.id);
END;
