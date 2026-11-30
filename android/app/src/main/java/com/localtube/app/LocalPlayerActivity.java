package com.localtube.app;

import android.app.AlertDialog;
import android.app.PictureInPictureParams;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.view.Gravity;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.HorizontalScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.media3.common.MediaItem;
import androidx.media3.common.C;
import androidx.media3.ui.TrackSelectionDialogBuilder;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import com.google.common.util.concurrent.ListenableFuture;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;

public class LocalPlayerActivity extends AppCompatActivity {
    private static final String PREFS = "localtube_playback";
    private static final long SEEK_INTERVAL_MS = 10_000L;
    private static final float[] SPEEDS = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f};

    private PlayerView playerView;
    private View controlBar;
    private TextView unlockButton;
    private boolean controlsLocked = false;
    private boolean gesturesEnabled = true;
    private boolean forceLandscape = false;
    private float speedBeforeBoost = 1f;
    private ListenableFuture<MediaController> future;
    private MediaController controller;
    private GestureDetector gestureDetector;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private String videoId;
    private boolean resultSent = false;
    private boolean inPictureInPicture = false;
    private long lastPositionMs = 0L;
    private long lastDurationMs = 0L;
    private long pointA = -1L;
    private long pointB = -1L;
    private long sleepTimerMs = 0L;
    private float brightness = -1f;
    private int aspectMode = AspectRatioFrameLayout.RESIZE_MODE_FIT;
    private float touchDownX;
    private float touchDownY;

    private final Runnable sleepRunnable = () -> {
        if (controller != null) controller.pause();
        Toast.makeText(this, "Sleep timer finished", Toast.LENGTH_SHORT).show();
        sleepTimerMs = 0L;
    };

    private final Runnable abRepeatRunnable = new Runnable() {
        @Override public void run() {
            if (controller != null && pointA >= 0L && pointB > pointA &&
                controller.getCurrentPosition() >= pointB) {
                controller.seekTo(pointA);
            }
            if (pointA >= 0L && pointB > pointA) {
                handler.postDelayed(this, 200L);
            }
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        String path = getIntent().getStringExtra("videoPath");
        String title = getIntent().getStringExtra("videoTitle");
        videoId = getIntent().getStringExtra("videoId");
        long resume = getIntent().getLongExtra("resumePositionMs", 0L);
        gesturesEnabled = getSharedPreferences("localtube_player_settings", MODE_PRIVATE)
            .getBoolean("gestures_enabled", true);

        if (path == null || path.trim().isEmpty() || videoId == null) {
            setResult(RESULT_CANCELED);
            finish();
            return;
        }

        File file = new File(path);
        if (!file.exists() || !file.isFile() || !file.canRead()) {
            setResult(RESULT_CANCELED);
            finish();
            return;
        }

        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);
        // Keep the display awake while the user is actively watching.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        playerView = new PlayerView(this);
        playerView.setUseController(true);
        playerView.setControllerAutoShow(true);
        playerView.setControllerShowTimeoutMs(4_000);
        playerView.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        root.addView(playerView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        controlBar = createAdvancedControls();
        FrameLayout.LayoutParams controlsParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.CENTER_HORIZONTAL
        );
        controlsParams.topMargin = dp(16);
        root.addView(controlBar, controlsParams);

        unlockButton = new TextView(this);
        unlockButton.setText("UNLOCK");
        unlockButton.setTextColor(0xFFF1F8FF);
        unlockButton.setTextSize(11);
        unlockButton.setGravity(Gravity.CENTER);
        unlockButton.setPadding(dp(13), dp(10), dp(13), dp(10));
        GradientDrawable unlockBackground = new GradientDrawable();
        unlockBackground.setColor(0xDD0B1725);
        unlockBackground.setCornerRadius(dp(14));
        unlockBackground.setStroke(dp(1), 0x887FC8F2);
        unlockButton.setBackground(unlockBackground);
        unlockButton.setVisibility(View.GONE);
        FrameLayout.LayoutParams unlockParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.END
        );
        unlockParams.topMargin = dp(16);
        unlockParams.rightMargin = dp(16);
        root.addView(unlockButton, unlockParams);
        unlockButton.setOnClickListener(view -> toggleControlsLock());

        setContentView(root);
        setTitle(title == null ? "LocalTube" : title);
        configureGestures();

        SessionToken token = new SessionToken(
            this,
            new ComponentName(this, LocalPlaybackService.class)
        );
        future = new MediaController.Builder(this, token).buildAsync();
        future.addListener(() -> {
            try {
                if (isFinishing() || isDestroyed()) return;
                controller = future.get();
                playerView.setPlayer(controller);

                ArrayList<Bundle> queue = getIntent().getParcelableArrayListExtra("queue");
                List<MediaItem> mediaItems = new ArrayList<>();
                int queueIndex = getIntent().getIntExtra("queueIndex", 0);

                if (queue != null && !queue.isEmpty()) {
                    for (Bundle entry : queue) {
                        String entryPath = entry.getString("path", "");
                        String entryId = entry.getString("videoId", "");
                        File entryFile = new File(entryPath);
                        if (entryId.isEmpty() || !entryFile.isFile() || !entryFile.canRead()) continue;
                        MediaMetadata metadata = new MediaMetadata.Builder()
                            .setTitle(entry.getString("title", "LocalTube"))
                            .build();
                        mediaItems.add(new MediaItem.Builder()
                            .setMediaId(entryId)
                            .setUri(Uri.fromFile(entryFile))
                            .setMediaMetadata(metadata)
                            .build());
                    }
                }

                if (mediaItems.isEmpty()) {
                    MediaMetadata metadata = new MediaMetadata.Builder()
                        .setTitle(title == null ? "LocalTube" : title)
                        .build();
                    mediaItems.add(new MediaItem.Builder()
                        .setMediaId(videoId)
                        .setUri(Uri.fromFile(file))
                        .setMediaMetadata(metadata)
                        .build());
                    queueIndex = 0;
                } else {
                    queueIndex = Math.max(0, Math.min(queueIndex, mediaItems.size() - 1));
                    videoId = mediaItems.get(queueIndex).mediaId;
                }

                controller.addListener(new Player.Listener() {
                    @Override public void onMediaItemTransition(MediaItem mediaItem, int reason) {
                        if (mediaItem != null && mediaItem.mediaId != null) {
                            videoId = mediaItem.mediaId;
                            CharSequence mediaTitle = mediaItem.mediaMetadata.title;
                            if (mediaTitle != null) setTitle(mediaTitle);
                            applySavedSpeed(videoId);
                        }
                        saveCheckpoint();
                    }
                });

                controller.setMediaItems(mediaItems, queueIndex, Math.max(0L, resume));
                controller.prepare();
                applySavedSpeed(videoId);
                controller.play();
                controller.addListener(new Player.Listener() {
                    @Override public void onPlayerError(androidx.media3.common.PlaybackException error) {
                        Toast.makeText(
                            LocalPlayerActivity.this,
                            "Playback error: " + error.getErrorCodeName(),
                            Toast.LENGTH_LONG
                        ).show();
                    }
                });
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                finish();
            } catch (ExecutionException error) {
                Toast.makeText(this, "Could not connect to the playback service.", Toast.LENGTH_LONG).show();
                finish();
            }
        }, Runnable::run);
    }

    private View createAdvancedControls() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER);
        bar.setPadding(dp(7), dp(6), dp(7), dp(6));
        GradientDrawable background = new GradientDrawable();
        background.setColor(0xCC0B1725);
        background.setCornerRadius(dp(18));
        background.setStroke(dp(1), 0x557FC8F2);
        bar.setBackground(background);
        bar.setElevation(dp(8));

        addControl(bar, "−10s", () -> seekBy(-SEEK_INTERVAL_MS));
        TextView speedControl = addControl(bar, "1.0×", this::cycleSpeed);
        speedControl.setTag("speed");
        speedControl.setOnLongClickListener(view -> { boostSpeedTemporarily(); return true; });
        addControl(bar, "FIT", this::cycleAspect).setTag("aspect");
        addControl(bar, "+1F", () -> seekBy(40L));
        addControl(bar, "A–B", this::setAbRepeat);
        addControl(bar, "ROTATE", this::toggleOrientation);
        addControl(bar, "AUDIO", this::showAudioTracks);
        addControl(bar, "SUBS", this::showSubtitleTracks);
        addControl(bar, "SLEEP", this::showSleepTimer);
        addControl(bar, "GESTURE", this::toggleGestures);
        addControl(bar, "LOCK", this::toggleControlsLock);
        HorizontalScrollView scroller = new HorizontalScrollView(this);
        scroller.setHorizontalScrollBarEnabled(false);
        scroller.setFillViewport(false);
        scroller.addView(bar, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        return scroller;
    }

    private TextView addControl(LinearLayout parent, String label, Runnable action) {
        TextView control = new TextView(this);
        control.setText(label);
        control.setTextColor(0xFFF1F8FF);
        control.setTextSize(12);
        control.setGravity(Gravity.CENTER);
        control.setPadding(dp(11), dp(9), dp(11), dp(9));
        control.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(0xFF1B3047);
        shape.setCornerRadius(dp(12));
        control.setBackground(shape);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            dp(38)
        );
        params.setMargins(dp(3), 0, dp(3), 0);
        parent.addView(control, params);
        control.setOnClickListener(view -> action.run());
        return control;
    }

    private void toggleGestures() {
        gesturesEnabled = !gesturesEnabled;
        getSharedPreferences("localtube_player_settings", MODE_PRIVATE).edit()
            .putBoolean("gestures_enabled", gesturesEnabled).apply();
        Toast.makeText(this, gesturesEnabled ? "Player gestures enabled" : "Player gestures disabled", Toast.LENGTH_SHORT).show();
    }

    private void toggleControlsLock() {
        controlsLocked = !controlsLocked;
        if (playerView != null) playerView.setUseController(!controlsLocked);
        if (controlBar != null) controlBar.setVisibility(controlsLocked ? View.GONE : View.VISIBLE);
        if (unlockButton != null) unlockButton.setVisibility(controlsLocked ? View.VISIBLE : View.GONE);
        Toast.makeText(this, controlsLocked ? "Player controls locked" : "Player controls unlocked", Toast.LENGTH_SHORT).show();
    }

    private void seekBy(long deltaMs) {
        if (controller == null) return;
        long duration = Math.max(0L, controller.getDuration());
        long target = Math.max(0L, controller.getCurrentPosition() + deltaMs);
        if (duration > 0L) target = Math.min(target, duration);
        controller.seekTo(target);
    }

    private void applySavedSpeed(String id) {
        if (controller == null || id == null) return;
        float speed = getSharedPreferences("localtube_player_settings", MODE_PRIVATE)
            .getFloat("speed_" + id, 1f);
        if (speed < 0.25f || speed > 3f) speed = 1f;
        controller.setPlaybackParameters(new PlaybackParameters(speed));
        TextView button = controlBar == null ? null : controlBar.findViewWithTag("speed");
        if (button != null) button.setText(String.format(java.util.Locale.US, "%.2g×", speed));
    }

    private void boostSpeedTemporarily() {
        if (controller == null) return;
        speedBeforeBoost = controller.getPlaybackParameters().speed;
        controller.setPlaybackParameters(new PlaybackParameters(2f));
        Toast.makeText(this, "2× speed boost for 5 seconds", Toast.LENGTH_SHORT).show();
        handler.removeCallbacks(speedBoostRestore);
        handler.postDelayed(speedBoostRestore, 5_000L);
    }

    private final Runnable speedBoostRestore = () -> {
        if (controller != null) {
            controller.setPlaybackParameters(new PlaybackParameters(speedBeforeBoost));
            applySavedSpeed(videoId);
        }
    };

    private void cycleSpeed() {
        if (controller == null) return;
        float current = controller.getPlaybackParameters().speed;
        int next = 0;
        for (int i = 0; i < SPEEDS.length; i++) {
            if (Math.abs(SPEEDS[i] - current) < 0.02f) {
                next = (i + 1) % SPEEDS.length;
                break;
            }
        }
        controller.setPlaybackParameters(new PlaybackParameters(SPEEDS[next]));
        getSharedPreferences("localtube_player_settings", MODE_PRIVATE).edit()
            .putFloat("speed_" + videoId, SPEEDS[next]).apply();
        TextView button = controlBar.findViewWithTag("speed");
        if (button != null) button.setText(String.format(java.util.Locale.US, "%.2g×", SPEEDS[next]));
    }

    private void cycleAspect() {
        if (playerView == null) return;
        int next;
        String label;
        if (aspectMode == AspectRatioFrameLayout.RESIZE_MODE_FIT) {
            next = AspectRatioFrameLayout.RESIZE_MODE_ZOOM;
            label = "CROP";
        } else if (aspectMode == AspectRatioFrameLayout.RESIZE_MODE_ZOOM) {
            next = AspectRatioFrameLayout.RESIZE_MODE_FILL;
            label = "FILL";
        } else {
            next = AspectRatioFrameLayout.RESIZE_MODE_FIT;
            label = "FIT";
        }
        aspectMode = next;
        playerView.setResizeMode(next);
        TextView button = controlBar.findViewWithTag("aspect");
        if (button != null) button.setText(label);
    }

    private void toggleOrientation() {
        forceLandscape = !forceLandscape;
        setRequestedOrientation(forceLandscape
            ? ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            : ActivityInfo.SCREEN_ORIENTATION_SENSOR);
    }

    private void setAbRepeat() {
        if (controller == null) return;
        long now = Math.max(0L, controller.getCurrentPosition());
        if (pointA < 0L) {
            pointA = now;
            pointB = -1L;
            Toast.makeText(this, "A point set. Tap A–B again to set B.", Toast.LENGTH_SHORT).show();
        } else if (pointB < 0L && now > pointA) {
            pointB = now;
            handler.removeCallbacks(abRepeatRunnable);
            handler.post(abRepeatRunnable);
            Toast.makeText(this, "A–B repeat enabled.", Toast.LENGTH_SHORT).show();
        } else {
            pointA = -1L;
            pointB = -1L;
            handler.removeCallbacks(abRepeatRunnable);
            Toast.makeText(this, "A–B repeat cleared.", Toast.LENGTH_SHORT).show();
        }
    }

    private void showAudioTracks() {
        if (controller == null) return;
        new TrackSelectionDialogBuilder(this, "Audio tracks", controller, C.TRACK_TYPE_AUDIO)
            .build().show();
    }

    private void showSubtitleTracks() {
        if (controller == null) return;
        new TrackSelectionDialogBuilder(this, "Subtitles", controller, C.TRACK_TYPE_TEXT)
            .build().show();
    }

    private void showSleepTimer() {
        String[] options = {"Off", "15 minutes", "30 minutes", "45 minutes", "60 minutes"};
        long[] durations = {0L, 15L, 30L, 45L, 60L};
        new AlertDialog.Builder(this)
            .setTitle("Sleep timer")
            .setItems(options, (dialog, which) -> {
                handler.removeCallbacks(sleepRunnable);
                sleepTimerMs = durations[which] * 60_000L;
                if (sleepTimerMs > 0L) {
                    handler.postDelayed(sleepRunnable, sleepTimerMs);
                    Toast.makeText(this, options[which] + " sleep timer set.", Toast.LENGTH_SHORT).show();
                } else {
                    Toast.makeText(this, "Sleep timer off.", Toast.LENGTH_SHORT).show();
                }
            })
            .show();
    }

    private void configureGestures() {
        gestureDetector = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDoubleTap(MotionEvent event) {
                if (playerView == null || controlsLocked || !gesturesEnabled) return false;
                seekBy(event.getX() < playerView.getWidth() / 2f
                    ? -SEEK_INTERVAL_MS : SEEK_INTERVAL_MS);
                return true;
            }
        });

        playerView.setOnTouchListener((view, event) -> {
            if (controlsLocked || !gesturesEnabled) return false;
            gestureDetector.onTouchEvent(event);
            if (event.getAction() == MotionEvent.ACTION_DOWN) {
                touchDownX = event.getX();
                touchDownY = event.getY();
            } else if (event.getAction() == MotionEvent.ACTION_UP) {
                float dx = event.getX() - touchDownX;
                float dy = event.getY() - touchDownY;
                if (Math.abs(dy) > dp(55) && Math.abs(dy) > Math.abs(dx) * 1.25f) {
                    adjustBrightnessAndVolume(touchDownX, dy);
                }
            }
            return false; // Let PlayerView retain its native single-tap/controller handling.
        });
    }

    private void adjustBrightnessAndVolume(float x, float deltaY) {
        if (playerView == null) return;
        float fraction = Math.min(1f, Math.max(0f, x / Math.max(1f, playerView.getWidth())));
        float adjustment = Math.min(.25f, Math.abs(deltaY) / Math.max(1f, playerView.getHeight()));
        if (fraction < .5f) {
            WindowManager.LayoutParams params = getWindow().getAttributes();
            float current = params.screenBrightness < 0 ? .65f : params.screenBrightness;
            brightness = Math.max(.05f, Math.min(1f, current + (deltaY < 0 ? adjustment : -adjustment)));
            params.screenBrightness = brightness;
            getWindow().setAttributes(params);
            Toast.makeText(this, "Brightness " + Math.round(brightness * 100) + "%", Toast.LENGTH_SHORT).show();
        } else {
            AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int current = audio.getStreamVolume(AudioManager.STREAM_MUSIC);
            int step = Math.max(1, Math.round(max * adjustment));
            int next = Math.max(0, Math.min(max, current + (deltaY < 0 ? step : -step)));
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, next, 0);
            Toast.makeText(this, "Volume " + Math.round(next * 100f / Math.max(1, max)) + "%", Toast.LENGTH_SHORT).show();
        }
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void saveCheckpoint() {
        if (controller != null) {
            lastPositionMs = Math.max(0L, controller.getCurrentPosition());
            lastDurationMs = Math.max(0L, controller.getDuration());
            MediaItem current = controller.getCurrentMediaItem();
            if (current != null && current.mediaId != null) videoId = current.mediaId;
        }
        if (videoId == null) return;
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
            .putLong("position_" + videoId, PlaybackProgress.safeResumePosition(lastPositionMs, lastDurationMs))
            .putLong("duration_" + videoId, lastDurationMs)
            .putBoolean("completed_" + videoId, PlaybackProgress.isCompleted(lastPositionMs, lastDurationMs))
            .apply();
    }

    private void returnPlaybackResult() {
        if (resultSent) return;
        saveCheckpoint();
        resultSent = true;
        Intent result = new Intent();
        result.putExtra("videoId", videoId);
        result.putExtra("positionMs", lastPositionMs);
        result.putExtra("durationMs", lastDurationMs);
        setResult(RESULT_OK, result);
    }

    @Override protected void onPause() {
        saveCheckpoint();
        super.onPause();
    }

    @Override public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            controller != null && controller.isPlaying() && !isInPictureInPictureMode()) {
            enterPictureInPictureMode(new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(16, 9))
                .build());
        }
    }

    @Override public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        inPictureInPicture = isInPictureInPictureMode;
        if (controlBar != null) {
            controlBar.setVisibility(isInPictureInPictureMode || controlsLocked ? View.GONE : View.VISIBLE);
        }
        if (unlockButton != null) {
            unlockButton.setVisibility(isInPictureInPictureMode || !controlsLocked ? View.GONE : View.VISIBLE);
        }
        if (playerView != null) {
            playerView.setUseController(!isInPictureInPictureMode);
        }
    }

    @Override public void finish() {
        returnPlaybackResult();
        super.finish();
    }

    @Override protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        returnPlaybackResult();
        if (playerView != null) playerView.setPlayer(null);
        if (future != null) {
            MediaController.releaseFuture(future);
            future = null;
        }
        controller = null;
        super.onDestroy();
    }
}
