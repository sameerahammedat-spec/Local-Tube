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
}

module.exports = { migrateDesktopDatabase };
