package com.localtube.app;

import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "YouTubePlayer")
public class YouTubePlayerPlugin extends Plugin {

    @PluginMethod
    public void play(PluginCall call) {
        String videoId = call.getString("videoId");
        String title = call.getString("title", "LocalTube");
        double startPositionSeconds = Math.max(0, call.getDouble("startPositionSeconds", 0.0));

        if (videoId == null ||
            !videoId.matches("[a-zA-Z0-9_-]{11}")) {
            call.reject("Invalid YouTube video ID.");
            return;
        }

        Intent intent = new Intent(
            getActivity(),
            YouTubePlayerActivity.class
        );

        intent.putExtra("videoId", videoId);
        intent.putExtra("title", title);
        intent.putExtra("startPositionSeconds", startPositionSeconds);

        startActivityForResult(
            call,
            intent,
            "handleYouTubePlayerResult"
        );
    }


    @PluginMethod
    public void getCheckpoint(PluginCall call) {
        String videoId = call.getString("videoId");
        if (videoId == null || !videoId.matches("[a-zA-Z0-9_-]{11}")) {
            call.reject("Invalid YouTube video ID.");
            return;
        }
        android.content.SharedPreferences prefs = getContext().getSharedPreferences(
            "localtube_youtube_playback", android.content.Context.MODE_PRIVATE
        );
        long positionMs = prefs.getLong("position_" + videoId, 0L);
        long durationMs = prefs.getLong("duration_" + videoId, 0L);
        boolean completed = prefs.getBoolean(
            "completed_" + videoId,
            durationMs > 0L && positionMs >= durationMs * 0.9
        );
        if (completed) positionMs = 0L;

        JSObject response = new JSObject();
        response.put("positionSeconds", positionMs / 1000.0);
        response.put("durationSeconds", durationMs / 1000.0);
        response.put("completed", completed);
        call.resolve(response);
    }

    @PluginMethod
    public void clearCheckpoint(PluginCall call) {
        String videoId = call.getString("videoId");
        if (videoId == null || !videoId.matches("[a-zA-Z0-9_-]{11}")) {
            call.reject("Invalid YouTube video ID.");
            return;
        }
        getContext().getSharedPreferences(
            "localtube_youtube_playback", android.content.Context.MODE_PRIVATE
        ).edit()
            .remove("position_" + videoId)
            .remove("duration_" + videoId)
            .remove("completed_" + videoId)
            .apply();
        call.resolve();
    }

    @ActivityCallback
    private void handleYouTubePlayerResult(
        PluginCall call,
        ActivityResult result
    ) {
        if (call == null) return;

        Intent data = result.getData();

        if (result.getResultCode() != android.app.Activity.RESULT_OK ||
            data == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        JSObject response = new JSObject();

        response.put(
            "videoId",
            data.getStringExtra("videoId")
        );

        response.put(
            "positionSeconds",
            data.getDoubleExtra("positionSeconds", 0)
        );

        response.put(
            "durationSeconds",
            data.getDoubleExtra("durationSeconds", 0)
        );

        response.put(
            "completed",
            data.getBooleanExtra("completed", false)
        );

        response.put("cancelled", false);

        call.resolve(response);
    }
}