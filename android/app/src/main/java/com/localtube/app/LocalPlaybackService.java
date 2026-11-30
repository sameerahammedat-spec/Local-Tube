package com.localtube.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/**
 * Owns the local player independently of the Activity so playback can continue
 * while the UI is backgrounded or the display is turned off.
 */
public class LocalPlaybackService extends MediaSessionService {
    static final String PREFS = "localtube_playback";
    private static final long CHECKPOINT_INTERVAL_MS = 5_000L;

    private ExoPlayer player;
    private MediaSession session;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private final Runnable checkpoint = new Runnable() {
        @Override public void run() {
            saveCheckpoint();
            if (player != null && player.isPlaying()) {
                handler.postDelayed(this, CHECKPOINT_INTERVAL_MS);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build();

        player = new ExoPlayer.Builder(this)
            // Keep the CPU awake during playback when the display sleeps.
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build();
        player.setAudioAttributes(audioAttributes, true);
        player.setHandleAudioBecomingNoisy(true);

        session = new MediaSession.Builder(this, player).build();

        player.addListener(new Player.Listener() {
            @Override public void onIsPlayingChanged(boolean playing) {
                handler.removeCallbacks(checkpoint);
                if (playing) {
                    handler.post(checkpoint);
                } else {
                    saveCheckpoint();
                }
            }

            @Override public void onPlaybackStateChanged(int state) {
                saveCheckpoint();
            }

            @Override public void onMediaItemTransition(
                androidx.media3.common.MediaItem mediaItem,
                int reason
            ) {
                saveCheckpoint();
            }
        });
    }

    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    private void saveCheckpoint() {
        if (player == null || player.getCurrentMediaItem() == null) return;

        String id = player.getCurrentMediaItem().mediaId;
        if (id == null || id.isEmpty()) return;

        long position = Math.max(0L, player.getCurrentPosition());
        long duration = Math.max(0L, player.getDuration());
        long safePosition = PlaybackProgress.safeResumePosition(position, duration);

        getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putLong("position_" + id, safePosition)
            .putLong("duration_" + id, duration)
            .putBoolean("completed_" + id, PlaybackProgress.isCompleted(position, duration))
            .apply();
    }

    @Override
    public void onTaskRemoved(android.content.Intent rootIntent) {
        // Do not stop a playing session when the user dismisses the app task.
        if (player == null || !player.isPlaying()) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        saveCheckpoint();

        if (session != null) {
            session.release();
            session = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
