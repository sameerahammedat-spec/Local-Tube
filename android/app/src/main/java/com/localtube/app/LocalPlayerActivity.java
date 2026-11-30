package com.localtube.app;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.graphics.Color;
import androidx.appcompat.app.AppCompatActivity;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.media3.ui.PlayerView;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.File;
import java.util.concurrent.ExecutionException;
public class LocalPlayerActivity extends AppCompatActivity {
 private static final String PREFS="localtube_playback";
 private PlayerView playerView; private ListenableFuture<MediaController> future; private MediaController controller;
 private String videoId; private boolean resultSent=false; private long lastPositionMs=0L,lastDurationMs=0L;
 @Override protected void onCreate(Bundle state){super.onCreate(state);String path=getIntent().getStringExtra("videoPath");String title=getIntent().getStringExtra("videoTitle");videoId=getIntent().getStringExtra("videoId");long resume=getIntent().getLongExtra("resumePositionMs",0L);
  if(path==null||path.trim().isEmpty()||videoId==null){setResult(RESULT_CANCELED);finish();return;}File file=new File(path);if(!file.exists()||!file.isFile()){setResult(RESULT_CANCELED);finish();return;}
  getWindow().setStatusBarColor(Color.BLACK);getWindow().setNavigationBarColor(Color.BLACK);getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.BLACK);playerView=new PlayerView(this);playerView.setUseController(true);playerView.setControllerAutoShow(true);playerView.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);root.addView(playerView,new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));setContentView(root);setTitle(title==null?"LocalTube":title);
  SessionToken token=new SessionToken(this,new android.content.ComponentName(this,LocalPlaybackService.class));future=new MediaController.Builder(this,token).buildAsync();future.addListener(()->{try{if(isFinishing()||isDestroyed())return;controller=future.get();playerView.setPlayer(controller);MediaMetadata metadata=new MediaMetadata.Builder().setTitle(title==null?"LocalTube":title).build();MediaItem item=new MediaItem.Builder().setMediaId(videoId).setUri(Uri.fromFile(file)).setMediaMetadata(metadata).build();controller.setMediaItem(item,Math.max(0L,resume));controller.prepare();controller.play();}catch(InterruptedException e){Thread.currentThread().interrupt();finish();}catch(ExecutionException e){finish();}},Runnable::run);
 }
 private void saveCheckpoint(){if(controller!=null){lastPositionMs=Math.max(0L,controller.getCurrentPosition());lastDurationMs=Math.max(0L,controller.getDuration());}if(videoId==null)return;getSharedPreferences(PREFS,MODE_PRIVATE).edit().putLong("position_"+videoId,PlaybackProgress.safeResumePosition(lastPositionMs,lastDurationMs)).putLong("duration_"+videoId,lastDurationMs).apply();}
 private void returnPlaybackResult(){if(resultSent)return;saveCheckpoint();resultSent=true;Intent result=new Intent();result.putExtra("videoId",videoId);result.putExtra("positionMs",lastPositionMs);result.putExtra("durationMs",lastDurationMs);setResult(RESULT_OK,result);}
 @Override protected void onPause(){saveCheckpoint();super.onPause();} // Do not pause: service owns playback across screen lock/background.
 @Override public void finish(){returnPlaybackResult();super.finish();}
 @Override protected void onDestroy(){returnPlaybackResult();if(playerView!=null)playerView.setPlayer(null);if(future!=null){MediaController.releaseFuture(future);future=null;}controller=null;super.onDestroy();}
}