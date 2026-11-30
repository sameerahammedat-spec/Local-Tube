import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { migrateDesktopDatabase } = require('../electron/database-migrations.cjs');

test('legacy desktop database migration preserves rows and builds FTS index', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE videos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        file_path TEXT DEFAULT ''
      );
      INSERT INTO videos(title, file_path) VALUES('Legacy Learning Video', 'D:/Videos/legacy.mp4');
      CREATE VIRTUAL TABLE video_search USING fts5(
        title, content='videos', content_rowid='id'
      );
    `);

    migrateDesktopDatabase(db);

    const row = db.prepare('SELECT id, title, file_path, enhanced_from_id FROM videos').get();
    assert.equal(row.id, 1);
    assert.equal(row.title, 'Legacy Learning Video');
    assert.equal(row.file_path, 'D:/Videos/legacy.mp4');
    assert.equal(row.enhanced_from_id, null);

    const indexed = db.prepare(
      "SELECT rowid FROM video_search WHERE video_search MATCH 'Learning'"
    ).get();
    assert.equal(indexed.rowid, 1);
    assert.equal(db.pragma('user_version', { simple: true }), 2);

    // Re-running migrations is safe and does not duplicate or delete data.
    migrateDesktopDatabase(db);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM videos').get().count, 1);
  } finally {
    db.close();
  }
});
