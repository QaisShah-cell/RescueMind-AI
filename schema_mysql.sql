-- RescueMind AI — MySQL Database Schema
-- Stack: React + Tailwind CSS + Leaflet + Python + FastAPI + MySQL

CREATE DATABASE IF NOT EXISTS rescuemind_ai CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE rescuemind_ai;

CREATE TABLE IF NOT EXISTS nodes (
    id INT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    lat DOUBLE NOT NULL,
    lon DOUBLE NOT NULL
);

CREATE TABLE IF NOT EXISTS roads (
    id INT AUTO_INCREMENT PRIMARY KEY,
    node_a INT NOT NULL,
    node_b INT NOT NULL,
    name VARCHAR(150) NOT NULL,
    distance_km DOUBLE NOT NULL,
    traffic DOUBLE NOT NULL DEFAULT 1.0,
    blocked TINYINT(1) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public_users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    phone VARCHAR(32) NOT NULL UNIQUE,
    phone_display VARCHAR(40) NOT NULL,
    created_at VARCHAR(32) NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(60) NOT NULL UNIQUE,
    password VARCHAR(120) NOT NULL,
    role VARCHAR(30) NOT NULL,
    display_name VARCHAR(120) NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token VARCHAR(96) PRIMARY KEY,
    role VARCHAR(30) NOT NULL,
    ref_id INT NOT NULL,
    display_name VARCHAR(150) NOT NULL,
    extra VARCHAR(255) DEFAULT '',
    created_at VARCHAR(32) NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tracking_id VARCHAR(24) UNIQUE,
    incident_type VARCHAR(80) NOT NULL,
    node_id INT NOT NULL,
    lat DOUBLE DEFAULT NULL,
    lon DOUBLE DEFAULT NULL,
    severity INT NOT NULL,
    people INT NOT NULL DEFAULT 0,
    description TEXT,
    reporter_name VARCHAR(120) DEFAULT 'Anonymous',
    reporter_role VARCHAR(60) DEFAULT 'Public',
    reporter_phone VARCHAR(40) DEFAULT '',
    public_user_id INT DEFAULT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'approved',
    created_at VARCHAR(32) NOT NULL,
    admitted INT NOT NULL DEFAULT 0,  -- patients already delivered to hospital
    caller_unconscious INT DEFAULT NULL,  -- caller answers on the SOS form (NULL = not answered)
    caller_bleeding INT DEFAULT NULL,
    caller_trapped INT DEFAULT NULL,
    conf_critical INT DEFAULT NULL,       -- triage confirmed by the team on scene (NULL = not yet)
    conf_serious INT DEFAULT NULL,
    conf_minor INT DEFAULT NULL,
    assigned_team_id INT DEFAULT NULL,    -- units already committed (kept on replanning unless clearly worse)
    assigned_support_id INT DEFAULT NULL,
    assigned_hospital_id INT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS teams (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    skills VARCHAR(200) NOT NULL,
    node_id INT NOT NULL,
    available TINYINT(1) NOT NULL DEFAULT 1,
    station_name VARCHAR(150) DEFAULT '',
    lead_name VARCHAR(120) DEFAULT '',
    lead_phone VARCHAR(40) DEFAULT ''
);

CREATE TABLE IF NOT EXISTS hospitals (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    node_id INT NOT NULL,
    total_beds INT NOT NULL,
    occupied_beds INT NOT NULL DEFAULT 0,
    lat DOUBLE DEFAULT NULL,
    lon DOUBLE DEFAULT NULL,
    officer_password VARCHAR(80) NOT NULL DEFAULT 'hosp123'
);

CREATE TABLE IF NOT EXISTS replan_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    created_at VARCHAR(32) NOT NULL,
    message TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
    `key` VARCHAR(100) PRIMARY KEY,
    `value` LONGTEXT
);

-- wrong-password / wrong-tracking-ID attempts (shared by every server copy)
CREATE TABLE IF NOT EXISTS login_failures (
    id INT AUTO_INCREMENT PRIMARY KEY,
    lkey VARCHAR(190) NOT NULL,
    ts DOUBLE NOT NULL,
    INDEX idx_lkey (lkey)
);
