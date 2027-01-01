-- Omega AI Supabase / PostgreSQL Schema
-- Project ref: wtszdtpzkuxvcagjhdfb
-- Generated directly from backend/models/db_models.py
-- Run once in Supabase Dashboard -> SQL Editor

DO $$ BEGIN CREATE TYPE emotiontype AS ENUM ('HAPPY', 'SAD', 'PAIN', 'FEAR', 'NEUTRAL', 'TIRED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;


CREATE TABLE IF NOT EXISTS users (
	id UUID NOT NULL, 
	user_code VARCHAR(32), 
	username VARCHAR(100) NOT NULL, 
	hashed_password VARCHAR(255) NOT NULL, 
	full_name VARCHAR(200), 
	email VARCHAR(200), 
	phone VARCHAR(50), 
	address TEXT, 
	role VARCHAR(50), 
	is_active BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS ix_users_role ON users (role);
CREATE UNIQUE INDEX IF NOT EXISTS ix_users_user_code ON users (user_code);

CREATE TABLE IF NOT EXISTS patients (
	id UUID NOT NULL, 
	patient_code VARCHAR(32) NOT NULL, 
	user_id UUID NOT NULL, 
	username VARCHAR(100) NOT NULL, 
	full_name VARCHAR(200), 
	email VARCHAR(200), 
	phone VARCHAR(50), 
	address TEXT, 
	is_active BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	UNIQUE (user_id), 
	UNIQUE (username), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_patients_patient_code ON patients (patient_code);
CREATE INDEX IF NOT EXISTS ix_patients_user_id ON patients (user_id);

CREATE TABLE IF NOT EXISTS caretakers (
	id UUID NOT NULL, 
	caretaker_code VARCHAR(32) NOT NULL, 
	user_id UUID NOT NULL, 
	username VARCHAR(100) NOT NULL, 
	full_name VARCHAR(200), 
	email VARCHAR(200), 
	phone VARCHAR(50), 
	address TEXT, 
	role VARCHAR(50), 
	is_active BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	UNIQUE (user_id), 
	UNIQUE (username), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_caretakers_caretaker_code ON caretakers (caretaker_code);
CREATE INDEX IF NOT EXISTS ix_caretakers_user_id ON caretakers (user_id);

CREATE UNIQUE INDEX IF NOT EXISTS ix_users_username ON users (username);


CREATE TABLE IF NOT EXISTS patient_profiles (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	condition VARCHAR(200), 
	date_of_birth TIMESTAMP WITH TIME ZONE, 
	blood_group VARCHAR(10), 
	room_number VARCHAR(50), 
	allergies TEXT, 
	current_medications TEXT, 
	primary_language VARCHAR(50), 
	secondary_language VARCHAR(50), 
	caregiver_id UUID, 
	doctor_id UUID, 
	consent_monitoring BOOLEAN, 
	consent_camera BOOLEAN, 
	consent_ai_memory BOOLEAN, 
	thresholds_json JSON, 
	notes TEXT, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	UNIQUE (user_id), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	FOREIGN KEY(caregiver_id) REFERENCES users (id), 
	FOREIGN KEY(doctor_id) REFERENCES users (id)
);


CREATE TABLE IF NOT EXISTS patient_caretakers (
	id UUID NOT NULL, 
	patient_id UUID NOT NULL, 
	caretaker_id UUID NOT NULL, 
	relationship_role VARCHAR(50), 
	is_primary BOOLEAN, 
	escalation_order INTEGER, 
	status VARCHAR(30), 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_patient_caretaker UNIQUE (patient_id, caretaker_id), 
	FOREIGN KEY(patient_id) REFERENCES users (id), 
	FOREIGN KEY(caretaker_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_patient_caretakers_caretaker_id ON patient_caretakers (caretaker_id);

CREATE INDEX IF NOT EXISTS ix_patient_caretakers_patient_id ON patient_caretakers (patient_id);


CREATE TABLE IF NOT EXISTS caregiver_notes (
	id UUID NOT NULL, 
	patient_id UUID NOT NULL, 
	author_id UUID NOT NULL, 
	content TEXT NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(patient_id) REFERENCES users (id), 
	FOREIGN KEY(author_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_caregiver_notes_patient_id ON caregiver_notes (patient_id);


CREATE TABLE IF NOT EXISTS medicines (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	dosage VARCHAR(100), 
	frequency VARCHAR(100), 
	time_of_day VARCHAR(100), 
	notes TEXT, 
	is_active BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_medicines_user_id ON medicines (user_id);


CREATE TABLE IF NOT EXISTS reminders (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	description TEXT, 
	scheduled_time TIMESTAMP WITH TIME ZONE NOT NULL, 
	is_completed BOOLEAN, 
	is_acknowledged BOOLEAN, 
	reminder_type VARCHAR(50), 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_reminders_user_id ON reminders (user_id);


CREATE TABLE IF NOT EXISTS chat_sessions (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	title VARCHAR(200), 
	is_active BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_chat_sessions_user_id ON chat_sessions (user_id);


CREATE TABLE IF NOT EXISTS conversations (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	role VARCHAR(20) NOT NULL, 
	content TEXT NOT NULL, 
	emotion VARCHAR(50), 
	session_id VARCHAR(100), 
	source VARCHAR(50), 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_conversations_session_id ON conversations (session_id);

CREATE INDEX IF NOT EXISTS ix_conversations_created_at ON conversations (created_at);

CREATE INDEX IF NOT EXISTS ix_conversations_user_id ON conversations (user_id);


CREATE TABLE IF NOT EXISTS memories (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	key VARCHAR(200) NOT NULL, 
	value TEXT NOT NULL, 
	category VARCHAR(100), 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_memories_user_id ON memories (user_id);


CREATE TABLE IF NOT EXISTS emotion_history (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	emotion emotiontype NOT NULL, 
	confidence FLOAT, 
	detected_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_emotion_history_detected_at ON emotion_history (detected_at);

CREATE INDEX IF NOT EXISTS ix_emotion_history_user_id ON emotion_history (user_id);


CREATE TABLE IF NOT EXISTS gesture_history (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	gesture VARCHAR(100) NOT NULL, 
	interpreted_command VARCHAR(200) NOT NULL, 
	source VARCHAR(50), 
	confidence FLOAT, 
	confirmed BOOLEAN, 
	recorded_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_gesture_history_recorded_at ON gesture_history (recorded_at);

CREATE INDEX IF NOT EXISTS ix_gesture_history_user_id ON gesture_history (user_id);


CREATE TABLE IF NOT EXISTS device_registry (
	id UUID NOT NULL, 
	patient_id UUID NOT NULL, 
	device_name VARCHAR(200) NOT NULL, 
	device_type VARCHAR(100) NOT NULL, 
	identifier VARCHAR(200), 
	status VARCHAR(50), 
	last_seen TIMESTAMP WITH TIME ZONE, 
	metadata_json JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(patient_id) REFERENCES users (id), 
	UNIQUE (identifier)
);

CREATE INDEX IF NOT EXISTS ix_device_registry_patient_id ON device_registry (patient_id);


CREATE TABLE IF NOT EXISTS emergency_contacts (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	phone VARCHAR(50), 
	email VARCHAR(200), 
	relationship_type VARCHAR(100), 
	is_primary BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_emergency_contacts_user_id ON emergency_contacts (user_id);


CREATE TABLE IF NOT EXISTS analytics (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	metric_name VARCHAR(100) NOT NULL, 
	metric_value FLOAT NOT NULL, 
	recorded_at TIMESTAMP WITH TIME ZONE, 
	metadata_json JSON, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_analytics_user_id ON analytics (user_id);

CREATE INDEX IF NOT EXISTS ix_analytics_recorded_at ON analytics (recorded_at);


CREATE TABLE IF NOT EXISTS audit_logs (
	id UUID NOT NULL, 
	actor_id UUID, 
	target_user_id UUID, 
	action VARCHAR(120) NOT NULL, 
	resource_type VARCHAR(80), 
	resource_id VARCHAR(120), 
	details JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(actor_id) REFERENCES users (id), 
	FOREIGN KEY(target_user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_audit_logs_action ON audit_logs (action);

CREATE INDEX IF NOT EXISTS ix_audit_logs_actor_id ON audit_logs (actor_id);

CREATE INDEX IF NOT EXISTS ix_audit_logs_target_user_id ON audit_logs (target_user_id);

CREATE INDEX IF NOT EXISTS ix_audit_logs_created_at ON audit_logs (created_at);


CREATE TABLE IF NOT EXISTS settings (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	cursor_speed FLOAT, 
	blink_duration_ms INTEGER, 
	dwell_time_ms INTEGER, 
	blink_action VARCHAR(60), 
	double_blink_action VARCHAR(60), 
	long_blink_action VARCHAR(60), 
	head_tracking_enabled BOOLEAN, 
	voice_input_enabled BOOLEAN, 
	font_size INTEGER, 
	high_contrast BOOLEAN, 
	dark_mode BOOLEAN, 
	preferred_voice VARCHAR(120), 
	preferred_language VARCHAR(50), 
	speech_rate FLOAT, 
	speech_volume FLOAT, 
	eye_sensitivity FLOAT, 
	head_range FLOAT, 
	tts_enabled BOOLEAN, 
	gesture_mappings JSON, 
	quick_phrases JSON, 
	calibration_data JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	UNIQUE (user_id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);


CREATE TABLE IF NOT EXISTS predicted_words (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	word VARCHAR(200) NOT NULL, 
	frequency INTEGER, 
	last_used TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_predicted_words_user_id ON predicted_words (user_id);


CREATE TABLE IF NOT EXISTS medical_history (
	id UUID NOT NULL, 
	profile_id UUID NOT NULL, 
	entry_type VARCHAR(100) NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	description TEXT, 
	date TIMESTAMP WITH TIME ZONE, 
	metadata_json JSON, 
	PRIMARY KEY (id), 
	FOREIGN KEY(profile_id) REFERENCES patient_profiles (id)
);


CREATE TABLE IF NOT EXISTS health_readings (
	id UUID NOT NULL, 
	patient_id UUID NOT NULL, 
	device_id UUID, 
	heart_rate FLOAT, 
	spo2 FLOAT, 
	body_temperature FLOAT, 
	respiratory_rate FLOAT, 
	eda_level FLOAT, 
	movement_status VARCHAR(50), 
	fall_detected BOOLEAN, 
	facial_cue VARCHAR(50), 
	source_type VARCHAR(30), 
	data_quality VARCHAR(30), 
	rule_level VARCHAR(20), 
	condition_state VARCHAR(20), 
	risk_score FLOAT, 
	abnormalities_json JSON, 
	metadata_json JSON, 
	recorded_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(patient_id) REFERENCES users (id), 
	FOREIGN KEY(device_id) REFERENCES device_registry (id)
);

CREATE INDEX IF NOT EXISTS ix_health_readings_patient_time ON health_readings (patient_id, recorded_at);


CREATE TABLE IF NOT EXISTS health_alerts (
	id UUID NOT NULL, 
	patient_id UUID NOT NULL, 
	reading_id UUID, 
	level VARCHAR(20) NOT NULL, 
	severity VARCHAR(20) NOT NULL, 
	status VARCHAR(30) NOT NULL, 
	alert_type VARCHAR(80) NOT NULL, 
	title VARCHAR(200) NOT NULL, 
	message TEXT NOT NULL, 
	detected_conditions JSON, 
	risk_score FLOAT, 
	is_predicted BOOLEAN, 
	requires_emergency_services BOOLEAN, 
	escalation_level INTEGER, 
	source_type VARCHAR(30), 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	resolved_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(patient_id) REFERENCES users (id), 
	FOREIGN KEY(reading_id) REFERENCES health_readings (id)
);

CREATE INDEX IF NOT EXISTS ix_health_alerts_created_at ON health_alerts (created_at);

CREATE INDEX IF NOT EXISTS ix_health_alerts_patient_status ON health_alerts (patient_id, status);

CREATE INDEX IF NOT EXISTS ix_health_alerts_patient_id ON health_alerts (patient_id);


CREATE TABLE IF NOT EXISTS alert_acknowledgements (
	id UUID NOT NULL, 
	alert_id UUID NOT NULL, 
	caretaker_id UUID NOT NULL, 
	action VARCHAR(50) NOT NULL, 
	notes TEXT, 
	created_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(alert_id) REFERENCES health_alerts (id), 
	FOREIGN KEY(caretaker_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_alert_acknowledgements_alert_id ON alert_acknowledgements (alert_id);


-- ─── Caretaker Upgrade Tables (idempotent) ────────────────────────────────────

CREATE TABLE IF NOT EXISTS patient_messages (
	id UUID NOT NULL,
	patient_id UUID NOT NULL,
	sender_id UUID NOT NULL,
	caretaker_id UUID,
	sender_role VARCHAR(30) NOT NULL,
	message_type VARCHAR(30) DEFAULT 'text',
	priority VARCHAR(20) DEFAULT 'normal',
	body TEXT NOT NULL,
	delivery_status VARCHAR(30) DEFAULT 'sent',
	delivered_at TIMESTAMP WITH TIME ZONE,
	read_at TIMESTAMP WITH TIME ZONE,
	acknowledged_at TIMESTAMP WITH TIME ZONE,
	created_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(patient_id) REFERENCES users (id),
	FOREIGN KEY(sender_id) REFERENCES users (id),
	FOREIGN KEY(caretaker_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_patient_messages_patient_time ON patient_messages (patient_id, created_at);

CREATE TABLE IF NOT EXISTS message_attachments (
	id UUID NOT NULL,
	message_id UUID NOT NULL,
	patient_id UUID NOT NULL,
	attachment_type VARCHAR(30) NOT NULL,
	filename VARCHAR(255) NOT NULL,
	stored_path VARCHAR(500) NOT NULL,
	mime_type VARCHAR(120) NOT NULL,
	size_bytes INTEGER NOT NULL DEFAULT 0,
	duration_seconds FLOAT,
	created_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(message_id) REFERENCES patient_messages (id),
	FOREIGN KEY(patient_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_message_attachments_message_id ON message_attachments (message_id);

CREATE TABLE IF NOT EXISTS sos_alerts (
	id UUID NOT NULL,
	event_code VARCHAR(40) NOT NULL UNIQUE,
	patient_id UUID NOT NULL,
	linked_alert_id UUID,
	trigger_source VARCHAR(50) DEFAULT 'manual_button',
	message TEXT NOT NULL,
	status VARCHAR(30) DEFAULT 'active',
	escalation_level INTEGER DEFAULT 1,
	latest_vitals_snapshot JSON,
	patient_phone VARCHAR(50),
	created_at TIMESTAMP WITH TIME ZONE,
	acknowledged_at TIMESTAMP WITH TIME ZONE,
	escalated_at TIMESTAMP WITH TIME ZONE,
	resolved_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(patient_id) REFERENCES users (id),
	FOREIGN KEY(linked_alert_id) REFERENCES health_alerts (id)
);
CREATE INDEX IF NOT EXISTS ix_sos_alerts_patient_status ON sos_alerts (patient_id, status);

CREATE TABLE IF NOT EXISTS sos_acknowledgements (
	id UUID NOT NULL,
	sos_alert_id UUID NOT NULL,
	caretaker_id UUID NOT NULL,
	action VARCHAR(40) NOT NULL,
	notes TEXT,
	created_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(sos_alert_id) REFERENCES sos_alerts (id),
	FOREIGN KEY(caretaker_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_sos_acknowledgements_sos_alert_id ON sos_acknowledgements (sos_alert_id);

CREATE TABLE IF NOT EXISTS medical_reports (
	id UUID NOT NULL,
	patient_id UUID NOT NULL,
	uploaded_by UUID NOT NULL,
	title VARCHAR(255) NOT NULL,
	report_type VARCHAR(80) DEFAULT 'general',
	report_date VARCHAR(60),
	original_filename VARCHAR(255) NOT NULL,
	stored_path VARCHAR(500) NOT NULL,
	mime_type VARCHAR(120) NOT NULL,
	size_bytes INTEGER NOT NULL DEFAULT 0,
	page_count INTEGER DEFAULT 1,
	extraction_method VARCHAR(50) DEFAULT 'text',
	extracted_text TEXT,
	created_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(patient_id) REFERENCES users (id),
	FOREIGN KEY(uploaded_by) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_medical_reports_patient_date ON medical_reports (patient_id, created_at);

CREATE TABLE IF NOT EXISTS medical_summaries (
	id UUID NOT NULL,
	report_id UUID NOT NULL,
	patient_id UUID NOT NULL,
	generated_by_provider VARCHAR(50) DEFAULT 'offline',
	structured_json JSON NOT NULL,
	plain_language_explanation TEXT,
	caretaker_notes TEXT,
	doctor_reviewed BOOLEAN DEFAULT FALSE,
	doctor_reviewed_by UUID,
	doctor_reviewed_at TIMESTAMP WITH TIME ZONE,
	ai_generated BOOLEAN DEFAULT TRUE,
	created_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(report_id) REFERENCES medical_reports (id),
	FOREIGN KEY(patient_id) REFERENCES users (id),
	FOREIGN KEY(doctor_reviewed_by) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_medical_summaries_report_id ON medical_summaries (report_id);

CREATE TABLE IF NOT EXISTS camera_sessions (
	id UUID NOT NULL,
	patient_id UUID NOT NULL,
	status VARCHAR(30) DEFAULT 'stopped',
	consent_confirmed BOOLEAN DEFAULT FALSE,
	stream_quality VARCHAR(30) DEFAULT 'auto',
	active_viewer_id UUID,
	started_at TIMESTAMP WITH TIME ZONE,
	ended_at TIMESTAMP WITH TIME ZONE,
	last_heartbeat_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(patient_id) REFERENCES users (id),
	FOREIGN KEY(active_viewer_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_camera_sessions_patient_status ON camera_sessions (patient_id, status);

CREATE TABLE IF NOT EXISTS camera_access_logs (
	id UUID NOT NULL,
	session_id UUID,
	patient_id UUID NOT NULL,
	actor_id UUID NOT NULL,
	action VARCHAR(50) NOT NULL,
	details JSON,
	created_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(session_id) REFERENCES camera_sessions (id),
	FOREIGN KEY(patient_id) REFERENCES users (id),
	FOREIGN KEY(actor_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_camera_access_logs_patient_id ON camera_access_logs (patient_id);

CREATE TABLE IF NOT EXISTS caretaker_notifications (
	id UUID NOT NULL,
	caretaker_id UUID NOT NULL,
	patient_id UUID,
	category VARCHAR(40) NOT NULL,
	priority VARCHAR(20) DEFAULT 'normal',
	title VARCHAR(200) NOT NULL,
	body TEXT NOT NULL,
	resource_type VARCHAR(50),
	resource_id VARCHAR(120),
	is_read BOOLEAN DEFAULT FALSE,
	created_at TIMESTAMP WITH TIME ZONE,
	read_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(caretaker_id) REFERENCES users (id),
	FOREIGN KEY(patient_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_caretaker_notifications_user_read ON caretaker_notifications (caretaker_id, is_read);
