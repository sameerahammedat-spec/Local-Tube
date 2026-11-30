package com.localtube.app;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
public class LocalPlaybackService extends MediaSessionService {
 static final String PREFS="localtube_playback";
 private ExoPlayer player; private MediaSession session;
 private final Handler handler=new Handler(Looper.getMainLooper());
 private final Runnable checkpoint=new Runnable(){public void run(){saveCheckpoint();if(player!=null&&player.isPlaying())handler.postDelayed(this,5000L);}};
 @Override public void onCreate(){super.onCreate();player=new ExoPlayer.Builder(this).build();session=new MediaSession.Builder(this,player).build();player.addListener(new Player.Listener(){
  @Override public void onIsPlayingChanged(boolean playing){handler.removeCallbacks(checkpoint);if(playing)handler.post(checkpoint);else saveCheckpoint();}
  @Override public void onPlaybackStateChanged(int state){saveCheckpoint();}
 });}
 @Override public MediaSession onGetSession(MediaSession.ControllerInfo info){return session;}
 private void saveCheckpoint(){if(player==null||player.getCurrentMediaItem()==null)return;String id=player.getCurrentMediaItem().mediaId;if(id==null||id.isEmpty())return;long p=Math.max(0L,player.getCurrentPosition()),d=Math.max(0L,player.getDuration());getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putLong("position_"+id,PlaybackProgress.safeResumePosition(p,d)).putLong("duration_"+id,d).apply();}
 @Override public void onTaskRemoved(android.content.Intent intent){if(player!=null&&!player.isPlaying())stopSelf();}
 @Override public void onDestroy(){handler.removeCallbacksAndMessages(null);saveCheckpoint();if(session!=null){session.release();session=null;}if(player!=null){player.release();player=null;}super.onDestroy();}
}