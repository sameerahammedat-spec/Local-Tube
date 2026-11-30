import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('focus preferences are connected to library shelves and channel discovery', () => {
  const app = read('../src/main.jsx');
  assert.match(app, /filterVideosForFocus/);
  assert.match(app, /shouldShowRecommendations/);
  assert.match(app, /hideYouTube/);
  assert.match(app, /showRecommendations &&/);
});

test('notes are autosaved after debounce and flushed when the editor loses focus', () => {
  const app = read('../src/main.jsx');
  assert.match(app, /persistNotesDraft\(videoId, title, content\)/);
  assert.match(app, /onBlur=\{\(\) =>/);
  assert.match(app, /api\.exportNotes/);
});

test('Android watch history rejects transient zero-duration progress samples', () => {
  const platform = read('../src/platform/index.js');
  assert.match(platform, /normalizeProgressSample\(positionSeconds, durationSeconds\)/);
  assert.match(platform, /if \(!sample\)/);
});

test('Android continue-watching excludes completed and untouched videos', () => {
  const platform = read('../src/platform/index.js');
  assert.match(platform, /WHERE h\.completed = 0\s+AND h\.position_seconds > 0/);
});

test('Android YouTube player waits for the final JavaScript progress callback before finishing', () => {
  const activity = read('../android/app/src/main/java/com/localtube/app/YouTubePlayerActivity.java');
  const backHandler = activity.slice(activity.indexOf('public void onBackPressed()'), activity.indexOf('protected void onSaveInstanceState'));
  assert.match(backHandler, /evaluateJavascript\([\s\S]*?value ->/);
  assert.match(backHandler, /value -> \{[\s\S]*?finishWithProgress\(\)/);
});

test('Android library migration uses non-unique lookup indexes to preserve legacy duplicate rows', () => {
  const platform = read('../src/platform/index.js');
  assert.match(platform, /DROP INDEX IF EXISTS videos_unique_source_uri/);
  assert.match(platform, /CREATE INDEX IF NOT EXISTS videos_source_uri_lookup/);
});

test('desktop notes read bridge only reads paths saved by LocalTube', () => {
  const main = read('../electron/main.cjs');
  assert.match(main, /Only read note files previously selected through LocalTube/);
  assert.match(main, /path\.resolve\(row\.value\) === path\.resolve\(requestedPath\)/);
});


test('Android local videos generate and reuse persistent image posters', () => {
  const platform = read('../src/platform/index.js');
  const nativeMedia = read('../android/app/src/main/java/com/localtube/app/LocalMediaPlugin.java');
  const app = read('../src/main.jsx');
  assert.match(platform, /LocalMedia\.createThumbnail/);
  assert.match(platform, /Capacitor\.convertFileSrc\(thumbnail\.path\)/);
  assert.match(nativeMedia, /MediaMetadataRetriever/);
  assert.match(nativeMedia, /getFilesDir\(\)/);
  assert.match(nativeMedia, /outputFile\.isFile\(\)\s*&&\s*outputFile\.length\(\)\s*>\s*0/);
  assert.match(app, /src=\{video\.thumbnail_url\}/);
});

test('Android mobile layout uses document scrolling and keeps horizontal shelves swipeable', () => {
  const css = read('../src/style.css');
  assert.match(css, /overflow-y:\s*auto\s*!important/);
  assert.match(css, /\.main-area[\s\S]*?overflow:\s*visible\s*!important/);
  assert.match(css, /touch-action:\s*pan-x pan-y/);
});

test('Android launches with the branded splash screen before Capacitor starts', () => {
  const activity = read('../android/app/src/main/java/com/localtube/app/MainActivity.java');
  const styles = read('../android/app/src/main/res/values/styles.xml');
  assert.match(activity, /SplashScreen\.installSplashScreen\(this\)/);
  assert.match(styles, /windowSplashScreenAnimatedIcon/);
  assert.match(styles, /postSplashScreenTheme/);
});


test('Android import removes a copied file when it is not inserted into the library', () => {
  const platform = read('../src/platform/index.js');
  assert.ok(platform.includes('let stored = false'));
  assert.ok(platform.includes('LocalMedia.deleteVideoCopy'));
  assert.ok(platform.includes('stored = true'));
});

test('native cleanup only deletes managed files in the private video directory', () => {
  const nativeMedia = read('../android/app/src/main/java/com/localtube/app/LocalMediaPlugin.java');
  assert.ok(nativeMedia.includes('getFilesDir(), "LocalTube/videos"'));
  assert.ok(nativeMedia.includes('videoDirectory.equals(target.getParentFile())'));
});

test('desktop FTS index rebuild is not performed on every startup', () => {
  const main = read('../electron/main.cjs');
  const migrations = read('../electron/database-migrations.cjs');
  assert.ok(main.includes('migrateDesktopDatabase(db)'));
  assert.ok(migrations.includes("db.pragma('user_version', { simple: true })"));
  assert.ok(migrations.includes('if (initialVersion < 1)'));
  assert.ok(migrations.includes("db.pragma('user_version = 2')"));
});


test('YouTube progress is checkpointed natively and can be recovered after process death', () => {
  const activity = read('../android/app/src/main/java/com/localtube/app/YouTubePlayerActivity.java');
  const plugin = read('../android/app/src/main/java/com/localtube/app/YouTubePlayerPlugin.java');
  const platform = read('../src/platform/index.js');
  assert.ok(activity.includes('persistCheckpointLocked()'));
  assert.ok(activity.includes('localtube_youtube_playback'));
  assert.ok(plugin.includes('public void getCheckpoint(PluginCall call)'));
  assert.ok(plugin.includes('durationMs > 0L && positionMs >= durationMs * 0.9'));
  assert.ok(platform.includes('YouTubePlayer.getCheckpoint'));
  assert.ok(platform.includes('YouTubePlayer.clearCheckpoint'));
});

test('Media3 service configures audio focus and CPU wake during local playback', () => {
  const service = read('../android/app/src/main/java/com/localtube/app/LocalPlaybackService.java');
  const manifest = read('../android/app/src/main/AndroidManifest.xml');
  assert.ok(service.includes('setAudioAttributes(audioAttributes, true)'));
  assert.ok(service.includes('setWakeMode(C.WAKE_MODE_LOCAL)'));
  assert.ok(manifest.includes('android.permission.WAKE_LOCK'));
  assert.ok(manifest.includes('android.permission.MODIFY_AUDIO_SETTINGS'));
});

test('native local player exposes seek, speed, aspect, A-B repeat, sleep timer and PiP', () => {
  const activity = read('../android/app/src/main/java/com/localtube/app/LocalPlayerActivity.java');
  const manifest = read('../android/app/src/main/AndroidManifest.xml');
  for (const feature of ['SEEK_INTERVAL_MS', 'PlaybackParameters', 'RESIZE_MODE_ZOOM', 'setAbRepeat', 'showSleepTimer', 'enterPictureInPictureMode', 'toggleControlsLock', 'toggleGestures', 'gestures_enabled', 'boostSpeedTemporarily', '5_000L', 'showAudioTracks', 'showSubtitleTracks', 'TrackSelectionDialogBuilder']) {
    assert.ok(activity.includes(feature), `Missing player capability: ${feature}`);
  }
  assert.ok(manifest.includes('android:supportsPictureInPicture="true"'));
});


test('desktop local imports preserve the original filename instead of rewriting punctuation', () => {
  const main = read('../electron/main.cjs');
  assert.ok(main.includes('path.basename(\n        filePath,\n        path.extname(filePath)\n      );'));
  assert.ok(!main.includes(".replace(/[._-]+/g, ' ');"));
});


test('desktop enhancement preserves the original and registers a separate library copy', () => {
  const main = read('../electron/main.cjs');
  const engine = read('../electron/video-enhancement.cjs');
  const preload = read('../electron/preload.cjs');
  assert.ok(main.includes("path.join(dataDir, 'Enhanced')"));
  assert.ok(main.includes('enhanced_from_id'));
  assert.ok(main.includes("ipcMain.handle('enhancement:cancel'"));
  assert.ok(engine.includes('force_original_aspect_ratio=decrease'));
  assert.ok(engine.includes("'-c:v', 'libx264'"));
  assert.ok(preload.includes("ipcRenderer.invoke('enhancement:start', payload)"));
});

test('Android enhancement lineage migration is additive', () => {
  const platform = read('../src/platform/index.js');
  assert.ok(platform.includes('ALTER TABLE videos ADD COLUMN enhanced_from_id INTEGER'));
});


test('Android local playback supplies a bounded playlist for native previous and next controls', () => {
  const platform = read('../src/platform/index.js');
  const plugin = read('../android/app/src/main/java/com/localtube/app/LocalPlayerPlugin.java');
  const activity = read('../android/app/src/main/java/com/localtube/app/LocalPlayerActivity.java');
  assert.ok(platform.includes('LIMIT 300'));
  assert.ok(platform.includes('    queue\n  });'));
  assert.ok(plugin.includes('putParcelableArrayListExtra("queue", queueItems)'));
  assert.ok(activity.includes('controller.setMediaItems(mediaItems, queueIndex'));
});


test('Android local library caches video metadata for duration and resolution', () => {
  const nativeMedia = read('../android/app/src/main/java/com/localtube/app/LocalMediaPlugin.java');
  const platform = read('../src/platform/index.js');
  const app = read('../src/main.jsx');
  assert.ok(nativeMedia.includes('public void inspectVideo(PluginCall call)'));
  assert.ok(nativeMedia.includes('METADATA_KEY_DURATION'));
  assert.ok(platform.includes('LocalMedia.inspectVideo'));
  assert.ok(platform.includes('media_duration_seconds'));
  assert.ok(platform.includes('media_inspected = 1'));
  assert.ok(app.includes("sortBy === 'duration'"));
  assert.ok(app.includes('Longest first'));
});


test('desktop local library creates cached posters with bounded FFmpeg concurrency', () => {
  const main = read('../electron/main.cjs');
  const engine = read('../electron/video-enhancement.cjs');
  const preload = read('../electron/preload.cjs');
  assert.ok(main.includes('Math.min(2, rows.length)'));
  assert.ok(main.includes('scheduleMissingDesktopThumbnails()'));
  assert.ok(engine.includes('function extractThumbnail(inputPath, outputPath)'));
  assert.ok(preload.includes("subscribe('library:thumbnailUpdated', callback)"));
});


test('local player remembers playback speed per video', () => {
  const activity = read('../android/app/src/main/java/com/localtube/app/LocalPlayerActivity.java');
  assert.ok(activity.includes('getFloat("speed_" + id, 1f)'));
  assert.ok(activity.includes('applySavedSpeed(videoId)'));
  assert.ok(activity.includes('putFloat("speed_" + videoId'));
});


test('Electron CSP allows only the local file image source needed by generated poster cache', () => {
  const html = read('../index.html');
  assert.ok(html.includes("img-src 'self' data: https: file:"));
});


test('desktop caches probed video metadata and reuses poster cache with bounded workers', () => {
  const main = read('../electron/main.cjs');
  const migrations = read('../electron/database-migrations.cjs');
  assert.ok(main.includes('inspectDesktopVideo(video)'));
  assert.ok(main.includes('media_duration_seconds = ?'));
  assert.ok(main.includes('Math.min(2, rows.length)'));
  assert.ok(migrations.includes("['media_duration_seconds', 'REAL DEFAULT 0']"));
});


test('YouTube player flushes a final progress sample when Android backgrounds the Activity', () => {
  const activity = read('../android/app/src/main/java/com/localtube/app/YouTubePlayerActivity.java');
  assert.ok(activity.includes('protected void onPause()'));
  assert.ok(activity.includes('LocalTubeBridge.onProgress(player.getCurrentTime()'));
  assert.ok(activity.includes('persistCheckpointLocked();'));
});


test('recovered completed playback checkpoints are reconciled into SQLite history', () => {
  const platform = read('../src/platform/index.js');
  const service = read('../android/app/src/main/java/com/localtube/app/LocalPlaybackService.java');
  const plugin = read('../android/app/src/main/java/com/localtube/app/LocalPlayerPlugin.java');
  assert.ok(service.includes('putBoolean("completed_" + id'));
  assert.ok(plugin.includes('response.put("completed", completed)'));
  assert.ok(platform.includes('checkpoint?.completed && checkpointDuration > 0'));
  assert.ok(platform.includes('positionSeconds: checkpointDuration * 0.9'));
});
