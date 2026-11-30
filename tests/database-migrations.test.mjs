import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { migrateDesktopDatabase } = require('../electron/database-migrations.cjs');

test('legacy desktop database migration preserves rows and builds FTS index', () => {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    exec: sql => sqlite.exec(sql),
    pragma: (sql, options = {}) => {
      if (sql === 'user_version = 1' || sql === 'user_version = 2' || sql === 'user_version = 3') {
        sqlite.exec('PRAGMA ' + sql);
        return undefined;
      }
      if (sql === 'user_version') return options.simple ? sqlite.prepare('PRAGMA user_version').get().user_version : sqlite.prepare('PRAGMA user_version').all();
      if (sql === 'table_info(videos)') return sqlite.prepare('PRAGMA table_info(videos)').all();
      throw new Error('Unexpected pragma: ' + sql);
    }
  };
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

    const row = sqlite.prepare('SELECT id, title, file_path, enhanced_from_id FROM videos').get();
    assert.equal(row.id, 1);
    assert.equal(row.title, 'Legacy Learning Video');
    assert.equal(row.file_path, 'D:/Videos/legacy.mp4');
    assert.equal(row.enhanced_from_id, null);

    const indexed = sqlite.prepare(
      "SELECT rowid FROM video_search WHERE video_search MATCH 'Learning'"
    ).get();
    assert.equal(indexed.rowid, 1);
    assert.equal(sqlite.prepare('PRAGMA user_version').get().user_version, 3);
    const columns = sqlite.prepare('PRAGMA table_info(videos)').all().map(column => column.name);
    assert.ok(columns.includes('media_duration_seconds'));
    assert.ok(columns.includes('media_inspected'));

    // Re-running migrations is safe and does not duplicate or delete data.
    migrateDesktopDatabase(db);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM videos').get().count, 1);
  } finally {
    sqlite.close();
  }
});
