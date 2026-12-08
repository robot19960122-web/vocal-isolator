CREATE TABLE IF NOT EXISTS shipsite_contact_messages(id TEXT PRIMARY KEY,email TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL,resolved_at TEXT,request_key_hash TEXT UNIQUE,request_digest TEXT,visitor_hash TEXT);
CREATE INDEX IF NOT EXISTS contact_time ON shipsite_contact_messages(created_at);
CREATE INDEX IF NOT EXISTS contact_visitor ON shipsite_contact_messages(visitor_hash,created_at);
CREATE INDEX IF NOT EXISTS contact_resolved ON shipsite_contact_messages(resolved_at);
