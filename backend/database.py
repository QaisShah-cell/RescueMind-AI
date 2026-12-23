"""
database.py - Dual-engine Database Layer (MySQL primary + SQLite automatic fallback).
"""
import base64
import hashlib
import hmac
import math
import os
import random
import secrets
import sqlite3
from datetime import datetime

try:
    import pymysql
    import pymysql.cursors
except ImportError:
    pymysql = None

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ON_VERCEL = bool(os.environ.get("VERCEL"))
# On Vercel the project folder is read-only and only /tmp is writable (and wiped often), so the
# SQLite fallback there is for a quick look only — real deployments must set the MYSQL_* variables.
DB_PATH = "/tmp/rescuemind.db" if ON_VERCEL else os.path.join(BASE_DIR, "rescuemind.db")

def _env(name, default=""):
    """Read a setting, ignoring spaces / new lines pasted around it (e.g. into Vercel's form)."""
    return (os.environ.get(name) or default).strip()


MYSQL_CFG = {
    "host": _env("MYSQL_HOST", "127.0.0.1"),
    "port": int(_env("MYSQL_PORT", "3306")),
    "user": _env("MYSQL_USER", "root"),
    "password": _env("MYSQL_PASSWORD"),
    "database": _env("MYSQL_DB", "rescuemind_ai"),
}
# An online database was configured on purpose: if it cannot be reached, fail loudly instead of
# silently falling back to a throw-away SQLite file (which would lose everyone's data).
MYSQL_REQUIRED = bool(_env("MYSQL_HOST"))
_LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")
# Online MySQL services (TiDB Cloud, Aiven, ...) only accept encrypted connections.
# MYSQL_SSL=true/false overrides; by default SSL is used for any non-local host.
_ssl_env = os.environ.get("MYSQL_SSL", "").strip().lower()
MYSQL_SSL = (_ssl_env in ("1", "true", "yes")) if _ssl_env else MYSQL_CFG["host"] not in _LOCAL_HOSTS


def _mysql_ssl_context():
    """Verified TLS (certificate + hostname checked), using certifi's CA list when available."""
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()

DB_ENGINE = "sqlite"
SEED_VERSION = "4.0"

# caller answers from the SOS form + triage confirmed on scene (NULL = unknown)
TRIAGE_COLUMNS = (
    "caller_unconscious", "caller_bleeding", "caller_trapped",
    "conf_critical", "conf_serious", "conf_minor",
    # units already committed to the incident, so replanning can keep them (NULL = none yet)
    "assigned_team_id", "assigned_support_id", "assigned_hospital_id",
)


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


# ------------------------------------------------------------------ PASSWORD HASHING
# Passwords are never stored as plain text: PBKDF2-HMAC-SHA256 with a random 16-byte salt per
# password (Python standard library, no extra package). Stored as "pbkdf2$<salt>$<hash>" in
# base64 (76 chars, fits the existing VARCHAR(80) columns).
PWD_PREFIX = "pbkdf2$"
PWD_ITERATIONS = 120_000


def hash_password(plain: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", plain.encode("utf-8"), salt, PWD_ITERATIONS)
    return PWD_PREFIX + base64.b64encode(salt).decode() + "$" + base64.b64encode(digest).decode()


def is_hashed(stored) -> bool:
    return isinstance(stored, str) and stored.startswith(PWD_PREFIX)


def verify_password(plain: str, stored) -> bool:
    if not is_hashed(stored):
        return False
    try:
        _, salt_b64, hash_b64 = stored.split("$")
        salt, expected = base64.b64decode(salt_b64), base64.b64decode(hash_b64)
    except ValueError:
        return False
    digest = hashlib.pbkdf2_hmac("sha256", (plain or "").encode("utf-8"), salt, PWD_ITERATIONS)
    return hmac.compare_digest(digest, expected)  # constant time: no timing hints


def secure_passwords():
    """Hash any password still stored as plain text (seed data, older databases). Safe to re-run."""
    for u in query("SELECT id, password FROM staff_users"):
        if not is_hashed(u["password"]):
            execute("UPDATE staff_users SET password=? WHERE id=?", (hash_password(u["password"]), u["id"]))
    for h in query("SELECT id, officer_password FROM hospitals"):
        if not is_hashed(h["officer_password"]):
            plain = h["officer_password"] or "hosp123"
            execute("UPDATE hospitals SET officer_password=? WHERE id=?", (hash_password(plain), h["id"]))


def normalize_phone(phone: str) -> str:
    """Normalize phone digits so duplicates like 0300-1234567 and +92 300 1234567 match."""
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    if digits.startswith("0092") and len(digits) == 14:
        digits = "0" + digits[4:]
    elif digits.startswith("92") and len(digits) == 12:
        digits = "0" + digits[2:]
    return digits


def _try_mysql_connect(with_db=True):
    if pymysql is None:
        return None
    kw = dict(
        host=MYSQL_CFG["host"],
        port=MYSQL_CFG["port"],
        user=MYSQL_CFG["user"],
        password=MYSQL_CFG["password"],
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        # local MySQL answers at once; an online one needs time for the encrypted handshake
        connect_timeout=1 if MYSQL_CFG["host"] in _LOCAL_HOSTS else 10,
    )
    if MYSQL_SSL:
        kw["ssl"] = _mysql_ssl_context()
    if with_db:
        kw["database"] = MYSQL_CFG["database"]
    return pymysql.connect(**kw)


def _adapt_sql(sql):
    if DB_ENGINE == "mysql":
        return sql.replace("?", "%s")
    return sql


def get_conn():
    if DB_ENGINE == "mysql":
        return _try_mysql_connect(with_db=True)
    conn = sqlite3.connect(DB_PATH, timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def query(sql, params=(), one=False):
    conn = get_conn()
    try:
        if DB_ENGINE == "mysql":
            with conn.cursor() as cur:
                cur.execute(_adapt_sql(sql), params)
                rows = list(cur.fetchall())
        else:
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    finally:
        conn.close()
    if one:
        return rows[0] if rows else None
    return rows


def execute(sql, params=()):
    conn = get_conn()
    try:
        if DB_ENGINE == "mysql":
            with conn.cursor() as cur:
                cur.execute(_adapt_sql(sql), params)
                last_id = cur.lastrowid
            conn.commit()
        else:
            cur = conn.execute(sql, params)
            conn.commit()
            last_id = cur.lastrowid
    finally:
        conn.close()
    return last_id


def upsert_meta(key, value):
    if DB_ENGINE == "mysql":
        execute(
            "INSERT INTO meta(`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)",
            (key, value),
        )
    else:
        execute("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)", (key, value))


def claim_meta(key, old_value, new_value) -> bool:
    """Set meta[key] to new_value only if it still equals old_value. True if this call won.
    Lets many server copies (e.g. Vercel) agree that only one of them runs a periodic job."""
    k = "`key`" if DB_ENGINE == "mysql" else "key"
    v = "`value`" if DB_ENGINE == "mysql" else "value"
    conn = get_conn()
    try:
        if DB_ENGINE == "mysql":
            with conn.cursor() as cur:
                changed = cur.execute(_adapt_sql(f"UPDATE meta SET {v}=? WHERE {k}=? AND {v}=?"),
                                      (new_value, key, old_value))
            conn.commit()
        else:
            changed = conn.execute(f"UPDATE meta SET {v}=? WHERE {k}=? AND {v}=?",
                                   (new_value, key, old_value)).rowcount
            conn.commit()
    finally:
        conn.close()
    return changed == 1


def get_meta(key):
    if DB_ENGINE == "mysql":
        return query("SELECT `value` FROM meta WHERE `key`=?", (key,), one=True)
    return query("SELECT value FROM meta WHERE key=?", (key,), one=True)


def haversine_km(lat1, lon1, lat2, lon2):
    """Straight-line distance between two GPS points in km."""
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def find_nearest_node(lat, lon):
    """Find the closest road intersection node to any GPS point."""
    nodes = query("SELECT * FROM nodes")
    if not nodes:
        return None
    return min(nodes, key=lambda n: haversine_km(lat, lon, n["lat"], n["lon"]))


def generate_tracking_id():
    """Generate a unique, readable citizen tracking ID like RM-7K49P."""
    alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    for _ in range(30):
        code = "RM-" + "".join(secrets.choice(alphabet) for _ in range(5))  # unpredictable
        if not query("SELECT id FROM reports WHERE tracking_id=?", (code,), one=True):
            return code
    return f"RM-{int(datetime.now().timestamp())}"


# ---------------------------------------------------------------- seed data
# (id, name, latitude, longitude) - 40 real Lahore road intersections & landmarks (dense around COMSATS + full city coverage)
NODES = [
    (1, "Data Darbar", 31.5778, 74.3048),
    (2, "Azadi Chowk", 31.5908, 74.3088),
    (3, "Lahore Fort", 31.5865, 74.3195),
    (4, "GPO Chowk", 31.5656, 74.3242),
    (5, "Shadman Chowk", 31.5405, 74.3315),
    (6, "Liberty Market", 31.5105, 74.3435),
    (7, "Kalma Chowk", 31.5046, 74.3313),
    (8, "Model Town", 31.4820, 74.3315),
    (9, "Allama Iqbal Town", 31.5055, 74.2945),
    (10, "Johar Town", 31.4648, 74.2682),
    (11, "Wapda Town", 31.4368, 74.2650),
    (12, "DHA Ghazi Chowk", 31.4745, 74.3745),
    (13, "Cavalry Ground", 31.5035, 74.3690),
    (14, "Cantt Shami Road", 31.5390, 74.3695),
    (15, "Thokar Niaz Baig", 31.4730, 74.2422),
    (16, "Mughalpura", 31.5645, 74.3650),
    (17, "COMSATS University Lahore", 31.4021, 74.2127),
    (18, "Valencia / Raiwind Rd", 31.4310, 74.2220),
    (19, "Bhobatian Chowk (UOL)", 31.3968, 74.2303),
    (20, "Adda Plot Chowk", 31.3634, 74.2341),
    (21, "Shahdara Chowk", 31.6195, 74.2875),
    (22, "Badami Bagh", 31.5948, 74.3248),
    (23, "Shalimar Bagh / GT Rd", 31.5855, 74.3820),
    (24, "Harbanspura Interchange", 31.5610, 74.4165),
    (25, "Garhi Shahu / Railway Stn", 31.5680, 74.3435),
    (26, "Ichhra / Canal Bridge", 31.5270, 74.3160),
    (27, "Samanabad / Scheme Mor", 31.5290, 74.2945),
    (28, "Sabzazar / Multan Rd", 31.5110, 74.2630),
    (29, "Barkat Market / Garden Town", 31.4985, 74.3175),
    (30, "Chungi Amar Sidhu", 31.4540, 74.3490),
    (31, "Gajju Matta / Ring Rd", 31.4140, 74.3570),
    (32, "Kahna Nau", 31.3680, 74.3670),
    (33, "DHA Phase 5 / Ring Rd", 31.4645, 74.4075),
    (34, "DHA Phase 6 / PKLI", 31.4545, 74.4510),
    (35, "Askari 10 / Airport Rd", 31.5180, 74.3985),
    (36, "Township / College Rd", 31.4505, 74.3030),
    (37, "LDA Avenue 1 / Raiwind Rd", 31.4150, 74.2225),
    (38, "Bahria Town / Canal South", 31.3675, 74.1820),
    (39, "Lake City / Ring Rd South", 31.3510, 74.2440),
    (40, "Shahpur Kanjran / Canal Rd", 31.4415, 74.2020),
]

# (node_a, node_b, road name, traffic factor)  traffic >= 1 (1 = free road)
# Rich 103-corridor Lahore road graph; every node has >= 3 real-road links for reliable detours.
ROADS = [
    (21, 1, "Ravi Bridge / Shahdara South", 1.2),
    (21, 2, "Ravi Road North", 1.2),
    (21, 22, "Ring Road North / Badami Bagh", 1.1),
    (2, 22, "Circular Road North-East", 1.2),
    (3, 22, "GT Road / Ravi North", 1.2),
    (22, 23, "Ring Road North-East", 1.1),
    (1, 2, "Ravi Road South", 1.2),
    (2, 3, "Circular Road North", 1.1),
    (1, 3, "Circular Road West", 1.2),
    (1, 4, "Lower Mall Road", 1.2),
    (1, 27, "Outfall / Band Road North", 1.2),
    (2, 4, "Brandreth / Circular Link", 1.2),
    (3, 4, "Circular - Mall Link", 1.2),
    (3, 25, "Railway Station Road", 1.2),
    (4, 25, "Empress / Nicholson Road", 1.2),
    (25, 16, "GT Road Central", 1.3),
    (3, 16, "GT Road North", 1.3),
    (16, 23, "Shalimar Link Road", 1.2),
    (23, 24, "Ring Road East (Shalimar-Harbanspura)", 1.0),
    (16, 24, "Canal Bank East", 1.1),
    (4, 16, "Allama Iqbal Road", 1.2),
    (25, 14, "Dharampura / Mian Mir Bridge", 1.2),
    (14, 16, "Canal Bank North", 1.1),
    (14, 24, "Cantt - Harbanspura Link", 1.1),
    (4, 5, "Queens Road / Jail Rd", 1.2),
    (4, 26, "Ferozepur Road / Mozang", 1.2),
    (25, 5, "Mall Road Central", 1.1),
    (5, 14, "Mall Road East", 1.1),
    (5, 26, "Jail Road West / Shadman", 1.2),
    (5, 6, "Jail Road - Main Blvd", 1.1),
    (5, 7, "Ferozepur Road North", 1.2),
    (26, 27, "Samanabad Main Blvd", 1.2),
    (26, 29, "Canal Bank (Ichhra - Campus)", 1.1),
    (26, 7, "Ferozepur Road (Ichhra - Kalma)", 1.2),
    (27, 28, "Band Road / Sabzazar", 1.2),
    (27, 9, "Multan Rd / Moon Market Link", 1.2),
    (9, 28, "Wahdat / Sabzazar Link", 1.1),
    (28, 15, "Multan Road (Sabzazar - Thokar)", 1.2),
    (6, 7, "Gulberg Main Boulevard", 1.1),
    (6, 13, "Zafar Ali / Cavalry Bridge", 1.1),
    (6, 14, "Gulberg - Cantt Link", 1.1),
    (6, 29, "Main Blvd / Barkat Market Link", 1.1),
    (7, 29, "Canal Bank / Garden Town", 1.1),
    (7, 8, "Ferozepur Road South", 1.1),
    (7, 13, "Walton / Cavalry North", 1.1),
    (29, 9, "Canal Bank Central", 1.0),
    (29, 8, "Garden Town / Model Town Link", 1.1),
    (29, 10, "Maulana Shaukat Ali Rd North", 1.1),
    (13, 14, "Sarwar Road Cantt", 1.1),
    (14, 35, "Allama Iqbal Airport Road", 1.1),
    (24, 35, "Ring Road (Harbanspura - Airport)", 1.0),
    (13, 35, "Tufail / Askari Link", 1.1),
    (12, 14, "Cantt - DHA Link", 1.1),
    (12, 13, "Cavalry - DHA Blvd", 1.1),
    (12, 35, "DHA Main Blvd North", 1.1),
    (12, 33, "DHA Phase 5 Blvd", 1.0),
    (33, 35, "Ring Road (Airport - DHA Ph5)", 1.0),
    (33, 34, "DHA Phase 5 - Phase 6 Blvd", 1.0),
    (34, 35, "Ring Road East / Askari-Ph6", 1.0),
    (34, 31, "Southern Loop Ring Road", 1.0),
    (33, 30, "Ghazi Road / Bedian Link", 1.1),
    (8, 12, "Walton Road", 1.2),
    (12, 30, "Defence / Walton South", 1.1),
    (8, 9, "Wahdat Road", 1.2),
    (8, 30, "Model Town - Chungi Link", 1.2),
    (8, 36, "Peco Road / Township", 1.2),
    (8, 10, "Maulana Shaukat Ali Rd", 1.1),
    (30, 31, "Ferozepur Road (Chungi - Gajju Matta)", 1.2),
    (30, 36, "College Road (Township - Chungi)", 1.2),
    (36, 10, "Madar-e-Millat Rd", 1.1),
    (36, 11, "College Road South / Wapda", 1.1),
    (36, 31, "Hamdard Chowk / Ring Rd Link", 1.1),
    (31, 32, "Ferozepur Road (Gajju Matta - Kahna)", 1.1),
    (31, 39, "Southern Ring Road (Gajju Matta - Lake City)", 1.0),
    (32, 39, "Kahna - Lake City Link", 1.1),
    (32, 20, "Kahna - Adda Plot Corridor", 1.1),
    (32, 34, "Ring Rd / Kahna East Bypass", 1.0),
    (9, 10, "Canal Bank West", 1.1),
    (9, 15, "Multan Road (Iqbal Town - Thokar)", 1.2),
    (10, 15, "Khayaban-e-Firdousi", 1.0),
    (10, 11, "Khayaban-e-Jinnah North", 1.1),
    (15, 40, "Canal Road South-West (Thokar - Shahpur)", 1.0),
    (15, 18, "Raiwind Road North", 1.1),
    (11, 18, "Valencia Main Blvd", 1.0),
    (11, 37, "Wapda Town - LDA Ave Link", 1.0),
    (11, 19, "Khayaban-e-Jinnah South", 1.1),
    (11, 20, "Pine Avenue / Ring Rd Link", 1.1),
    (18, 37, "Raiwind Road / LDA Ave", 1.0),
    (18, 40, "Mohlanwal / Canal - Valencia Link", 1.0),
    (18, 19, "Raiwind Road Central", 1.0),
    (37, 17, "LDA Avenue 1 - COMSATS Rd", 1.0),
    (37, 19, "Raiwind - Defence Rd Junction", 1.0),
    (40, 17, "Canal Bank - COMSATS Link", 1.0),
    (40, 38, "Canal Road (Shahpur - Bahria Town)", 1.0),
    (17, 18, "COMSATS - Valencia Link", 1.0),
    (17, 19, "Defence Road (COMSATS - UOL)", 1.0),
    (17, 38, "Defence Road West (COMSATS - Bahria)", 1.0),
    (17, 20, "LDA Avenue / Defence West", 1.1),
    (19, 20, "Raiwind Road South", 1.0),
    (19, 39, "Lake City - Bhobatian Link", 1.0),
    (20, 39, "Ring Road (Adda Plot - Lake City)", 1.0),
    (20, 38, "Sundar / Bahria - Adda Plot Link", 1.0),
    (38, 39, "Bahria - Lake City South Rd", 1.0),
]

# 22 Lahore Rescue 1122, Fire Brigade, Medical EMS & Water Rescue Stations
# (name, skills, node_id, station_name, lead_name, lead_phone)
TEAMS = [
    ("Rescue 1122 COMSATS Post", "rescue,medical", 37, "COMSATS - LDA Ave 1122 Post", "Cmdr. Adeel Shafiq", "+92 300 1122010"),
    ("Adda Plot Fire & Rescue", "fire,rescue", 20, "Adda Plot Ring Rd Fire Station", "Officer Waqas Ahmad", "+92 300 1122011"),
    ("Bahria Canal Medical EMS", "medical,rescue", 38, "Bahria Town 1122 Emergency Post", "Dr. Hamza Rauf", "+92 300 1122012"),
    ("Rescue 1122 Thokar HQ", "rescue,medical", 15, "Rescue 1122 HQ Thokar Niaz Baig", "Cmdr. Tariq Mahmood", "+92 300 1122001"),
    ("Johar Town Fire & Trauma", "fire,medical", 10, "Johar Town G1 Rescue Station", "Officer Asadullah", "+92 300 1122013"),
    ("Wapda Town Medical Unit", "medical", 11, "Wapda Town EMS Post", "Dr. Nadia Javed", "+92 300 1122006"),
    ("Township Fire Brigade", "fire,rescue", 36, "Township College Rd Fire Station", "Officer Kashif Raza", "+92 300 1122014"),
    ("Model Town Rescue Squad", "medical,rescue", 8, "Model Town Link Rd Station", "Lead Usman Farooq", "+92 300 1122005"),
    ("Chungi Amar Sidhu EMS", "medical", 30, "Chungi Ferozepur Rd EMS Post", "Dr. Hira Mansoor", "+92 300 1122015"),
    ("Gulberg Kalma Fire Rescue", "fire,rescue", 7, "Kalma / Gulberg Fire Station", "Officer Zeeshan Butt", "+92 300 1122016"),
    ("Iqbal Town Rescue Unit", "rescue,medical", 9, "Allama Iqbal Town 1122 Post", "Lead Imran Qureshi", "+92 300 1122017"),
    ("Sabzazar Medical Post", "medical", 28, "Sabzazar Multan Rd EMS Post", "Dr. Ayesha Tariq", "+92 300 1122018"),
    ("Shadman Medical & Rescue", "medical,fire", 5, "Shadman Jail Rd Rescue Post", "Dr. Sanaullah Khan", "+92 300 1122004"),
    ("City Fire Brigade HQ", "fire", 4, "GPO / Mall Road Fire Station", "Officer Salman Raza", "+92 300 1122003"),
    ("Azadi Chowk Water Rescue", "water,rescue", 2, "Ravi / Azadi Chowk Water Base", "Lead Bilal Haider", "+92 300 1122007"),
    ("Shahdara River & Fire", "water,fire", 21, "Shahdara Ravi Bridge Station", "Cmdr. Arslan Malik", "+92 300 1122019"),
    ("Mughalpura Fire & Rescue", "fire,rescue", 16, "Mughalpura Canal Fire Station", "Officer Noman Saeed", "+92 300 1122020"),
    ("Cantt Heavy Rescue Unit", "rescue,fire", 14, "Cantt Shami Road Rescue Base", "Cmdr. Faisal Iqbal", "+92 300 1122008"),
    ("Rescue 1122 Cavalry Fire", "fire,rescue", 13, "Cavalry Ground Fire & Rescue Station", "Officer Kamran Ali", "+92 300 1122002"),
    ("DHA Rapid Response Unit", "medical,rescue", 12, "DHA Ghazi Chowk Emergency Post", "Lead Zainab Tariq", "+92 300 1122009"),
    ("DHA Phase 6 Fire & EMS", "fire,medical", 34, "DHA Phase 6 Ring Rd Station", "Officer Saad Haroon", "+92 300 1122021"),
    ("Gajju Matta Highway Unit", "rescue,medical", 31, "Gajju Matta Metro 1122 Post", "Cmdr. Rizwan Gill", "+92 300 1122022"),
]

# 24 Major Hospitals across Lahore with real GPS coordinates & officer credentials
# total_beds: published figures collected December 2026 (source for each: README, "Hospital data").
# occupied_beds: SIMULATED at 92% because no public live feed exists. Gallup Pakistan reports occupancy
# above 90% in Punjab's teaching hospitals (FY 2023-24): https://gallup.com.pk/post/39145
# (name, node_id, total_beds, occupied_beds, real_lat, real_lon, officer_password)
HOSPITALS = [
    ("UOL Teaching Hospital", 19, 400, 368, 31.4027, 74.2326, "uol123"),
    ("Sharif Medical City Hospital", 20, 500, 460, 31.3455, 74.2260, "sharif123"),
    ("Bahria International Hospital", 38, 100, 92, 31.3688, 74.1855, "bahria123"),
    ("Akhter Saeed Trust Hospital", 38, 300, 276, 31.3845, 74.1980, "akhter123"),
    ("Evercare Hospital Lahore", 11, 270, 248, 31.4370, 74.2809, "evercare123"),
    ("Shaukat Khanum Hospital", 10, 195, 179, 31.4622, 74.2694, "shaukat123"),
    ("Doctors Hospital", 10, 250, 230, 31.4795, 74.2801, "doctors123"),
    ("Farooq Hospital Westwood", 40, 220, 202, 31.4565, 74.2245, "farooq123"),
    ("Jinnah Hospital", 29, 1500, 1380, 31.4847, 74.2968, "jinnah123"),
    ("Shaikh Zayed Hospital", 9, 1030, 948, 31.5091, 74.3090, "shaikh123"),
    ("Ittefaq Hospital", 8, 435, 400, 31.4810, 74.3248, "ittefaq123"),
    ("Hameed Latif Hospital", 29, 250, 230, 31.5055, 74.3230, "hameed123"),
    ("Lahore General Hospital", 30, 1600, 1472, 31.4554, 74.3501, "lgh123"),
    ("Indus Hospital Kahna", 32, 116, 107, 31.3720, 74.3655, "indus123"),
    ("Omar Hospital & Cardiac", 5, 110, 101, 31.5365, 74.3370, "omar123"),
    ("Services Hospital", 5, 1600, 1472, 31.5403, 74.3312, "services123"),
    ("Fatima Memorial Hospital", 5, 510, 469, 31.5458, 74.3250, "fmh123"),
    ("Sir Ganga Ram Hospital", 4, 954, 878, 31.5544, 74.3207, "gangaram123"),
    ("Mayo Hospital", 4, 2484, 2285, 31.5705, 74.3137, "mayo123"),
    ("CMH Lahore", 14, 1100, 1012, 31.5409, 74.3727, "cmh123"),
    ("National Hospital DHA", 12, 250, 230, 31.4840, 74.3970, "national123"),
    ("PKLI Hospital DHA Phase 6", 34, 800, 736, 31.4570, 74.4555, "pkli123"),
    ("Shalimar Hospital", 16, 500, 460, 31.5715, 74.3690, "shalimar123"),
    ("Govt Hospital Shahdara", 21, 203, 187, 31.6225, 74.2895, "shahdara123"),
]

# The made-up totals used before the published figures; lets existing databases be upgraded once.
OLD_DEMO_BEDS = {
    "UOL Teaching Hospital": 130,
    "Sharif Medical City Hospital": 145,
    "Bahria International Hospital": 135,
    "Akhter Saeed Trust Hospital": 115,
    "Evercare Hospital Lahore": 115,
    "Shaukat Khanum Hospital": 105,
    "Doctors Hospital": 95,
    "Farooq Hospital Westwood": 95,
    "Jinnah Hospital": 155,
    "Shaikh Zayed Hospital": 120,
    "Ittefaq Hospital": 95,
    "Hameed Latif Hospital": 105,
    "Lahore General Hospital": 145,
    "Indus Hospital Kahna": 120,
    "Omar Hospital & Cardiac": 90,
    "Services Hospital": 130,
    "Fatima Memorial Hospital": 110,
    "Sir Ganga Ram Hospital": 120,
    "Mayo Hospital": 180,
    "CMH Lahore": 125,
    "National Hospital DHA": 95,
    "PKLI Hospital DHA Phase 6": 140,
    "Shalimar Hospital": 110,
    "Govt Hospital Shahdara": 105,
}
BED_DATA_VERSION = "2026-12"

STAFF_USERS = [
    ("admin", "admin123", "admin", "System Administrator"),
    ("coordinator", "rescue1122", "coordinator", "1122 Dispatch Commander"),
]

SEED_PUBLIC_USERS = [
    ("Hamza Shahzad", "03004112201", "0300-4112201"),
]

# 3 Demo Reports (auto-approved for immediate dispatch):
#   1) Earthquake at COMSATS University Lahore (Priority 89.0 -> Rank #1, Caller: Hamza Shahzad)
#   2) Fire at Kalma Chowk (Priority 68.0 -> Rank #2)
#   3) Medical Emergency at Liberty Market (demonstrates 1-ambulance medical dispatch)
DEMO_REPORTS = [
    (
        "Earthquake",
        17,
        31.4021,
        74.2127,
        5,
        45,
        "Severe earthquake tremors across academic blocks at COMSATS University Lahore; structural damage and injured students needing immediate rescue and hospital care.",
        "Hamza Shahzad",
        "Student / Public",
        "0300-4112201",
        "approved",
        "RM-CM261",
    ),
    (
        "Fire",
        7,
        31.5046,
        74.3313,
        4,
        15,
        "Multi-story commercial plaza fire near Kalma Chowk underpass; heavy smoke and rapid fire suppression required.",
        "Bilal Ahmed",
        "Public",
        "0321-5544331",
        "approved",
        "RM-KL742",
    ),
    (
        "Medical Emergency",
        6,
        31.5105,
        74.3435,
        3,
        4,
        "Acute cardiac and trauma emergency near Liberty Market roundabout; single ambulance transport required.",
        "Ayesha Noor",
        "Public",
        "0333-8899002",
        "approved",
        "RM-LB319",
    ),
]


def _seed_initial_data(conn):
    coords = {n[0]: (n[2], n[3]) for n in NODES}
    if DB_ENGINE == "mysql":
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO nodes(id, name, lat, lon) VALUES (%s, %s, %s, %s)", NODES)
            for a, b, name, traffic in ROADS:
                dist = round(haversine_km(*coords[a], *coords[b]) * 1.25, 2)
                cur.execute(
                    "INSERT INTO roads(node_a,node_b,name,distance_km,traffic) VALUES (%s,%s,%s,%s,%s)",
                    (a, b, name, dist, traffic),
                )
            for name, skills, node, station, lead_name, lead_phone in TEAMS:
                cur.execute(
                    "INSERT INTO teams(name,skills,node_id,station_name,lead_name,lead_phone) VALUES (%s,%s,%s,%s,%s,%s)",
                    (name, skills, node, station, lead_name, lead_phone),
                )
            cur.executemany(
                "INSERT INTO hospitals(name,node_id,total_beds,occupied_beds,lat,lon,officer_password) VALUES (%s,%s,%s,%s,%s,%s,%s)",
                HOSPITALS,
            )
            cur.executemany(
                "INSERT IGNORE INTO staff_users(username,password,role,display_name) VALUES (%s,%s,%s,%s)",
                STAFF_USERS,
            )
            for uname, phone, pdisp in SEED_PUBLIC_USERS:
                cur.execute(
                    "INSERT IGNORE INTO public_users(name,phone,phone_display,created_at) VALUES (%s,%s,%s,%s)",
                    (uname, phone, pdisp, now()),
                )
            cur.execute(
                "INSERT INTO meta(`key`, `value`) VALUES ('seed_version', %s) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`)",
                (SEED_VERSION,),
            )
        conn.commit()
    else:
        conn.executemany("INSERT INTO nodes VALUES (?,?,?,?)", NODES)
        for a, b, name, traffic in ROADS:
            dist = round(haversine_km(*coords[a], *coords[b]) * 1.25, 2)
            conn.execute(
                "INSERT INTO roads(node_a,node_b,name,distance_km,traffic) VALUES (?,?,?,?,?)",
                (a, b, name, dist, traffic),
            )
        for name, skills, node, station, lead_name, lead_phone in TEAMS:
            conn.execute(
                "INSERT INTO teams(name,skills,node_id,station_name,lead_name,lead_phone) VALUES (?,?,?,?,?,?)",
                (name, skills, node, station, lead_name, lead_phone),
            )
        conn.executemany(
            "INSERT INTO hospitals(name,node_id,total_beds,occupied_beds,lat,lon,officer_password) VALUES (?,?,?,?,?,?,?)",
            HOSPITALS,
        )
        conn.executemany(
            "INSERT OR IGNORE INTO staff_users(username,password,role,display_name) VALUES (?,?,?,?)",
            STAFF_USERS,
        )
        for uname, phone, pdisp in SEED_PUBLIC_USERS:
            conn.execute(
                "INSERT OR IGNORE INTO public_users(name,phone,phone_display,created_at) VALUES (?,?,?,?)",
                (uname, phone, pdisp, now()),
            )
        conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('seed_version', ?)", (SEED_VERSION,))
        conn.commit()


def _create_tables_mysql(conn):
    with conn.cursor() as cur:
        cur.execute("CREATE TABLE IF NOT EXISTS nodes(id INT PRIMARY KEY, name VARCHAR(120), lat DOUBLE, lon DOUBLE)")
        cur.execute(
            "CREATE TABLE IF NOT EXISTS roads(id INT AUTO_INCREMENT PRIMARY KEY, node_a INT, node_b INT, "
            "name VARCHAR(150), distance_km DOUBLE, traffic DOUBLE DEFAULT 1.0, blocked TINYINT(1) DEFAULT 0)"
        )
        cur.execute(
            "CREATE TABLE IF NOT EXISTS public_users(id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120), "
            "phone VARCHAR(32) UNIQUE, phone_display VARCHAR(40), created_at VARCHAR(32))"
        )
        cur.execute(
            "CREATE TABLE IF NOT EXISTS staff_users(id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(60) UNIQUE, "
            "password VARCHAR(120), role VARCHAR(30), display_name VARCHAR(120))"
        )
        cur.execute(
            "CREATE TABLE IF NOT EXISTS sessions(token VARCHAR(96) PRIMARY KEY, role VARCHAR(30), "
            "ref_id INT, display_name VARCHAR(150), extra VARCHAR(255) DEFAULT '', created_at VARCHAR(32))"
        )
        cur.execute(
            "CREATE TABLE IF NOT EXISTS reports(id INT AUTO_INCREMENT PRIMARY KEY, tracking_id VARCHAR(24) UNIQUE, "
            "incident_type VARCHAR(80), node_id INT, lat DOUBLE DEFAULT NULL, lon DOUBLE DEFAULT NULL, "
            "severity INT, people INT, description TEXT, "
            "reporter_name VARCHAR(120), reporter_role VARCHAR(60), reporter_phone VARCHAR(40) DEFAULT '', "
            "public_user_id INT DEFAULT NULL, status VARCHAR(30) DEFAULT 'approved', created_at VARCHAR(32), "
            "admitted INT DEFAULT 0, "
            + ", ".join(f"{c} INT DEFAULT NULL" for c in TRIAGE_COLUMNS) + ")"
        )
        cur.execute(
            "CREATE TABLE IF NOT EXISTS teams(id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120), "
            "skills VARCHAR(200), node_id INT, available TINYINT(1) DEFAULT 1, station_name VARCHAR(150) DEFAULT '', "
            "lead_name VARCHAR(120) DEFAULT '', lead_phone VARCHAR(40) DEFAULT '')"
        )
        cur.execute(
            "CREATE TABLE IF NOT EXISTS hospitals(id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(150), "
            "node_id INT, total_beds INT, occupied_beds INT, lat DOUBLE DEFAULT NULL, lon DOUBLE DEFAULT NULL, "
            "officer_password VARCHAR(80) DEFAULT 'hosp123')"
        )
        cur.execute(
            "CREATE TABLE IF NOT EXISTS replan_log(id INT AUTO_INCREMENT PRIMARY KEY, created_at VARCHAR(32), message TEXT)"
        )
        cur.execute("CREATE TABLE IF NOT EXISTS meta(`key` VARCHAR(100) PRIMARY KEY, `value` LONGTEXT)")
        # wrong-password / wrong-tracking-ID attempts, shared by every server copy
        cur.execute(
            "CREATE TABLE IF NOT EXISTS login_failures(id INT AUTO_INCREMENT PRIMARY KEY, "
            "lkey VARCHAR(190) NOT NULL, ts DOUBLE NOT NULL, INDEX idx_lkey (lkey))"
        )
    conn.commit()


def init_db():
    global DB_ENGINE
    try:
        mconn = _try_mysql_connect(with_db=False)
        if mconn:
            with mconn.cursor() as cur:
                cur.execute(
                    f"CREATE DATABASE IF NOT EXISTS `{MYSQL_CFG['database']}` "
                    "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
                )
            mconn.commit()
            mconn.close()
            DB_ENGINE = "mysql"
    except Exception as exc:
        if MYSQL_REQUIRED:
            raise RuntimeError(
                f"Cannot connect to the MySQL database at {MYSQL_CFG['host']}:{MYSQL_CFG['port']} "
                f"as '{MYSQL_CFG['user']}' ({exc}). Check MYSQL_HOST / MYSQL_PORT / MYSQL_USER / "
                "MYSQL_PASSWORD / MYSQL_DB."
            ) from exc
        DB_ENGINE = "sqlite"

    if DB_ENGINE == "mysql":
        conn = get_conn()
        _create_tables_mysql(conn)
        with conn.cursor() as cur:
            cur.execute("SHOW COLUMNS FROM reports")
            cols = {r["Field"] for r in cur.fetchall()}
            if "lat" not in cols:
                cur.execute("ALTER TABLE reports ADD COLUMN lat DOUBLE DEFAULT NULL AFTER node_id")
            if "lon" not in cols:
                cur.execute("ALTER TABLE reports ADD COLUMN lon DOUBLE DEFAULT NULL AFTER lat")
            if "admitted" not in cols:
                cur.execute("ALTER TABLE reports ADD COLUMN admitted INT DEFAULT 0")
            for c in TRIAGE_COLUMNS:
                if c not in cols:
                    cur.execute(f"ALTER TABLE reports ADD COLUMN {c} INT DEFAULT NULL")
            cur.execute("SELECT COUNT(*) AS cnt FROM nodes")
            empty = cur.fetchone()["cnt"] == 0
            cur.execute("SELECT `value` FROM meta WHERE `key`='seed_version'")
            sv_row = cur.fetchone()
            sv = sv_row["value"] if sv_row else None
        if empty or sv != SEED_VERSION:
            with conn.cursor() as cur:
                for t in ["nodes", "roads", "teams", "hospitals", "reports", "replan_log", "sessions"]:
                    cur.execute(f"TRUNCATE TABLE {t}")
            conn.commit()
            _seed_initial_data(conn)
        conn.close()
        return

    # SQLite fallback
    conn = get_conn()
    try:
        conn.execute("PRAGMA journal_mode=WAL")
    except Exception:
        pass
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS nodes(
            id INTEGER PRIMARY KEY, name TEXT, lat REAL, lon REAL);
        CREATE TABLE IF NOT EXISTS roads(
            id INTEGER PRIMARY KEY AUTOINCREMENT, node_a INTEGER, node_b INTEGER,
            name TEXT, distance_km REAL, traffic REAL, blocked INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS public_users(
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, phone TEXT UNIQUE,
            phone_display TEXT, created_at TEXT);
        CREATE TABLE IF NOT EXISTS staff_users(
            id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE,
            password TEXT, role TEXT, display_name TEXT);
        CREATE TABLE IF NOT EXISTS sessions(
            token TEXT PRIMARY KEY, role TEXT, ref_id INTEGER,
            display_name TEXT, extra TEXT DEFAULT '', created_at TEXT);
        CREATE TABLE IF NOT EXISTS reports(
            id INTEGER PRIMARY KEY AUTOINCREMENT, tracking_id TEXT UNIQUE,
            incident_type TEXT, node_id INTEGER, lat REAL, lon REAL,
            severity INTEGER, people INTEGER, description TEXT,
            reporter_name TEXT, reporter_role TEXT,
            reporter_phone TEXT DEFAULT '', public_user_id INTEGER DEFAULT NULL,
            status TEXT DEFAULT 'approved', created_at TEXT, admitted INTEGER DEFAULT 0,
            caller_unconscious INTEGER, caller_bleeding INTEGER, caller_trapped INTEGER,
            conf_critical INTEGER, conf_serious INTEGER, conf_minor INTEGER,
            assigned_team_id INTEGER, assigned_support_id INTEGER, assigned_hospital_id INTEGER);
        CREATE TABLE IF NOT EXISTS teams(
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, skills TEXT,
            node_id INTEGER, available INTEGER DEFAULT 1, station_name TEXT DEFAULT '',
            lead_name TEXT DEFAULT '', lead_phone TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS hospitals(
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, node_id INTEGER,
            total_beds INTEGER, occupied_beds INTEGER, lat REAL, lon REAL,
            officer_password TEXT DEFAULT 'hosp123');
        CREATE TABLE IF NOT EXISTS replan_log(
            id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, message TEXT);
        CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE IF NOT EXISTS login_failures(
            id INTEGER PRIMARY KEY AUTOINCREMENT, lkey TEXT NOT NULL, ts REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_login_failures_lkey ON login_failures(lkey);
        """
    )
    conn.commit()

    # Safe column migrations for older DBs
    rep_cols = [r[1] for r in conn.execute("PRAGMA table_info(reports)").fetchall()]
    for col, col_def in [
        ("tracking_id", "TEXT"),
        ("lat", "REAL"),
        ("lon", "REAL"),
        ("reporter_phone", "TEXT DEFAULT ''"),
        ("public_user_id", "INTEGER DEFAULT NULL"),
        ("admitted", "INTEGER DEFAULT 0"),
        *[(c, "INTEGER DEFAULT NULL") for c in TRIAGE_COLUMNS],
    ]:
        if col not in rep_cols:
            conn.execute(f"ALTER TABLE reports ADD COLUMN {col} {col_def}")

    team_cols = [r[1] for r in conn.execute("PRAGMA table_info(teams)").fetchall()]
    for col, col_def in [("station_name", "TEXT DEFAULT ''"), ("lead_name", "TEXT DEFAULT ''"), ("lead_phone", "TEXT DEFAULT ''")]:
        if col not in team_cols:
            conn.execute(f"ALTER TABLE teams ADD COLUMN {col} {col_def}")

    hosp_cols = [r[1] for r in conn.execute("PRAGMA table_info(hospitals)").fetchall()]
    for col, col_def in [("lat", "REAL"), ("lon", "REAL"), ("officer_password", "TEXT DEFAULT 'hosp123'")]:
        if col not in hosp_cols:
            conn.execute(f"ALTER TABLE hospitals ADD COLUMN {col} {col_def}")
    conn.commit()

    sv_row = conn.execute("SELECT value FROM meta WHERE key='seed_version'").fetchone()
    sv = sv_row[0] if sv_row else None
    empty = conn.execute("SELECT COUNT(*) FROM nodes").fetchone()[0] == 0

    if empty or sv != SEED_VERSION:
        # Upgrade infrastructure to v4.0 (40 nodes, 92 roads, 22 stations, 24 major hospitals)
        for t in ["nodes", "roads", "teams", "hospitals", "reports", "replan_log", "sessions"]:
            conn.execute(f"DELETE FROM {t}")
            try:
                conn.execute("DELETE FROM sqlite_sequence WHERE name=?", (t,))
            except Exception:
                pass
        conn.commit()
        _seed_initial_data(conn)
    conn.close()


def upgrade_hospital_beds():
    """Once per database: replace the old made-up bed totals with the published ones.
    Hospitals whose total was edited by hand are left alone, and no reports are touched."""
    row = get_meta("bed_data_version")
    if row and row["value"] == BED_DATA_VERSION:
        return
    for name, _node, total, occupied, *_rest in HOSPITALS:
        execute(
            "UPDATE hospitals SET total_beds=?, occupied_beds=? WHERE name=? AND total_beds=?",
            (total, occupied, name, OLD_DEMO_BEDS[name]),
        )
    upsert_meta("bed_data_version", BED_DATA_VERSION)


def reset_db():
    """Delete operational data and restore fresh v4.0 seed data."""
    conn = get_conn()
    tables = ["nodes", "roads", "reports", "teams", "hospitals", "replan_log", "meta", "public_users", "staff_users", "sessions"]
    if DB_ENGINE == "mysql":
        with conn.cursor() as cur:
            for t in tables:
                cur.execute(f"DROP TABLE IF EXISTS {t}")
        conn.commit()
    else:
        for t in tables:
            conn.execute(f"DROP TABLE IF EXISTS {t}")
        conn.commit()
    conn.close()
    init_db()
    secure_passwords()
    upgrade_hospital_beds()


def add_demo_reports():
    added = 0
    hamza = query("SELECT id FROM public_users WHERE phone=?", ("03004112201",), one=True)
    hamza_id = hamza["id"] if hamza else None

    for t, node, lat, lon, sev, ppl, desc, name, role, phone, status, trk in DEMO_REPORTS:
        exists = query(
            "SELECT id FROM reports WHERE (tracking_id=? OR (incident_type=? AND node_id=? AND description=?)) AND status IN ('pending','approved')",
            (trk, t, node, desc),
            one=True,
        )
        if exists:
            continue
        existing_trk = query("SELECT id FROM reports WHERE tracking_id=?", (trk,), one=True)
        final_trk = generate_tracking_id() if existing_trk else trk
        puid = hamza_id if name == "Hamza Shahzad" else None
        execute(
            "INSERT INTO reports(tracking_id,incident_type,node_id,lat,lon,severity,people,description,"
            "reporter_name,reporter_role,reporter_phone,public_user_id,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (final_trk, t, node, lat, lon, sev, ppl, desc, name, role, phone, puid, status, now()),
        )
        added += 1
    return added
