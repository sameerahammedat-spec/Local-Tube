function migrateDesktopDatabase(db) {
  const initialVersion = db.pragma('user_version', { simple: true });

  // Version 1 builds the external-content FTS index once for existing data.
  if (initialVersion < 1) {
    db.exec("INSERT INTO video_search(video_search) VALUES('rebuild');");
    db.pragma('user_version = 1');
  }

  // Version 2 adds lineage metadata for separately processed enhancement copies.
  const currentVersion = db.pragma('user_version', { simple: true });
  if (currentVersion < 2) {
    const columns = db.pragma('table_info(videos)');
    if (!columns.some(column => column.name === 'enhanced_from_id')) {
      db.exec('ALTER TABLE videos ADD COLUMN enhanced_from_id INTEGER');
    }
    db.pragma('user_version = 2');
  }

  const latestVersion = db.pragma('user_version', { simple: true });
  if (latestVersion < 3) {
    const additions = [
      ['media_duration_seconds', 'REAL DEFAULT 0'],
      ['media_width', 'INTEGER DEFAULT 0'],
      ['media_height', 'INTEGER DEFAULT 0'],
      ['media_bitrate', 'INTEGER DEFAULT 0'],
      ['media_mime_type', "TEXT DEFAULT ''"],
      ['media_inspected', 'INTEGER DEFAULT 0']
    ];
    for (const [name, definition] of additions) {
      const currentColumns = db.pragma('table_info(videos)');
      if (!currentColumns.some(column => column.name === name)) {
        db.exec('ALTER TABLE videos ADD COLUMN ' + name + ' ' + definition);
      }
    }
    db.pragma('user_version = 3');
  }
}

module.exports = { migrateDesktopDatabase };
