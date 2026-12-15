import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { normalizeUsername } from '../src/shared/rules';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'ius_debate.sqlite');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'USER',
      points INTEGER DEFAULT 0,
      rank_title TEXT DEFAULT 'Estudiante de 1er Ciclo',
      is_premium INTEGER DEFAULT 0,
      is_banned INTEGER DEFAULT 0,
      tutorial_completed INTEGER DEFAULT 0,
      last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS friendships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_id INTEGER NOT NULL,
      addressee_id INTEGER NOT NULL,
      status TEXT DEFAULT 'PENDING',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (addressee_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE,
      mode TEXT NOT NULL,
      legal_branch TEXT NOT NULL,
      case_title TEXT UNIQUE,
      case_json TEXT,
      status TEXT DEFAULT 'WAITING',
      current_phase INTEGER DEFAULT 0,
      current_turn_team TEXT DEFAULT 'A',
      turn_step INTEGER DEFAULT 0,
      phase_ends_at INTEGER,
      winner_team TEXT,
      ai_verdict_json TEXT,
      judge_question TEXT,
      is_public INTEGER DEFAULT 1,
      host_user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS match_participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      team TEXT NOT NULL,
      role_label TEXT,
      skills_used INTEGER DEFAULT 0,
      points_delta INTEGER DEFAULT 0,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(match_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS match_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      user_id INTEGER,
      sender_name TEXT NOT NULL,
      team TEXT NOT NULL,
      phase INTEGER NOT NULL,
      content TEXT NOT NULL,
      was_cut_off INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS game_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      intro_sec INTEGER DEFAULT 40,
      opening_sec INTEGER DEFAULT 75,
      debate_sec INTEGER DEFAULT 90,
      judge_q_sec INTEGER DEFAULT 45,
      closing_sec INTEGER DEFAULT 60,
      points_win INTEGER DEFAULT 25,
      points_loss INTEGER DEFAULT -15,
      whatsapp_phone TEXT DEFAULT '51986460981',
      judge_strictness TEXT DEFAULT 'ALTO',
      music_enabled INTEGER DEFAULT 1,
      music_narration_url TEXT DEFAULT '',
      music_narration_name TEXT DEFAULT '',
      music_debate_url TEXT DEFAULT '',
      music_debate_name TEXT DEFAULT '',
      music_verdict_url TEXT DEFAULT '',
      music_verdict_name TEXT DEFAULT '',
      music_vol_narration INTEGER DEFAULT 45,
      music_vol_debate INTEGER DEFAULT 15,
      music_vol_verdict INTEGER DEFAULT 50
    );

    CREATE TABLE IF NOT EXISTS match_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      receiver_id INTEGER NOT NULL,
      team TEXT DEFAULT 'B',
      status TEXT DEFAULT 'PENDING',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Ensure new music columns exist when upgrading an existing SQLite database
  const existingCols = (
    db.prepare(`PRAGMA table_info(game_settings)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  const migrations: Array<[string, string]> = [
    ['music_enabled', 'INTEGER DEFAULT 1'],
    ['music_narration_url', "TEXT DEFAULT ''"],
    ['music_narration_name', "TEXT DEFAULT ''"],
    ['music_debate_url', "TEXT DEFAULT ''"],
    ['music_debate_name', "TEXT DEFAULT ''"],
    ['music_verdict_url', "TEXT DEFAULT ''"],
    ['music_verdict_name', "TEXT DEFAULT ''"],
    ['music_vol_narration', 'INTEGER DEFAULT 45'],
    ['music_vol_debate', 'INTEGER DEFAULT 15'],
    ['music_vol_verdict', 'INTEGER DEFAULT 50'],
  ];
  for (const [col, def] of migrations) {
    if (!existingCols.includes(col)) {
      db.exec(`ALTER TABLE game_settings ADD COLUMN ${col} ${def}`);
    }
  }

  // Ensure default game_settings row exists
  db.prepare(`INSERT OR IGNORE INTO game_settings (id) VALUES (1)`).run();

  // Seed single initial ADMIN user as Sirio24 (sirio24), or migrate existing admin username to sirio24
  const adminUsername = normalizeUsername('Sirio24');
  const existingAdmin = db
    .prepare(`SELECT id, username FROM users WHERE role = 'ADMIN' LIMIT 1`)
    .get() as { id: number; username: string } | undefined;

  if (!existingAdmin) {
    const adminPass = process.env.ADMIN_PASSWORD || 'AdminPeru2026!';
    const hash = bcrypt.hashSync(adminPass, 10);
    db.prepare(`
      INSERT INTO users (username, password_hash, role, points, rank_title, is_premium, is_banned, tutorial_completed)
      VALUES (?, ?, 'ADMIN', 0, 'Estudiante de 1er Ciclo', 1, 0, 1)
    `).run(adminUsername, hash);
  } else if (
    existingAdmin.username !== adminUsername &&
    !db.prepare(`SELECT id FROM users WHERE username = ?`).get(adminUsername)
  ) {
    db.prepare(`UPDATE users SET username = ? WHERE id = ?`).run(adminUsername, existingAdmin.id);
  }
}
