package com.etherealspectrum.mathglass;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;

import java.lang.ref.WeakReference;
import java.util.Locale;

public class MusicPlaybackService extends Service {
    public static final String CHANNEL_ID = "mathglass_music_channel";
    public static final int NOTIFICATION_ID = 4102;
    private static final long SKIP_STEP_MS = 10_000L;

    public static final String ACTION_UPDATE = "com.etherealspectrum.mathglass.music.UPDATE";
    public static final String ACTION_PLAY = "com.etherealspectrum.mathglass.music.PLAY";
    public static final String ACTION_PAUSE = "com.etherealspectrum.mathglass.music.PAUSE";
    public static final String ACTION_PLAY_PAUSE = "com.etherealspectrum.mathglass.music.PLAY_PAUSE";
    public static final String ACTION_PREV = "com.etherealspectrum.mathglass.music.PREV";
    public static final String ACTION_NEXT = "com.etherealspectrum.mathglass.music.NEXT";
    public static final String ACTION_REWIND = "com.etherealspectrum.mathglass.music.REWIND";
    public static final String ACTION_FAST_FORWARD = "com.etherealspectrum.mathglass.music.FAST_FORWARD";
    public static final String ACTION_STOP = "com.etherealspectrum.mathglass.music.STOP";

    public static final String EXTRA_ENABLED = "enabled";
    public static final String EXTRA_PLAYING = "isPlaying";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_POSITION_MS = "positionMs";
    public static final String EXTRA_DURATION_MS = "durationMs";

    private static WeakReference<MainActivity> activityListenerRef = new WeakReference<>(null);

    private MediaSession mediaSession = null;
    private boolean currentEnabled = false;
    private boolean currentPlaying = false;
    private String currentTitle = "MathGlass Ambient";
    private String currentArtist = "MathGlass";
    private String currentAlbum = "MathGlass Ambient Playlist";
    private long currentPositionMs = 0L;
    private long currentDurationMs = 0L;
    private long lastPlaybackStateUpdateElapsed = 0L;
    private long lastPublishedPositionMs = -1L;
    private boolean lastPublishedPlaying = false;
    private String lastMetadataSig = "";
    private String lastNotificationSig = "";

    public static void setActivityListener(MainActivity activity) {
        activityListenerRef = new WeakReference<>(activity);
    }

    private static void dispatchActionToActivity(String jsAction) {
        MainActivity activity = activityListenerRef.get();
        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
            activity.dispatchMusicActionFromNotification(jsAction);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
        ensureMediaSession();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            currentEnabled = false;
            currentPlaying = false;
            lastNotificationSig = "";
            lastMetadataSig = "";
            dispatchActionToActivity("stop");
            stopForegroundCompat(true);
            cancelNotification();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_PLAY.equals(action)) {
            dispatchActionToActivity("play");
            return START_STICKY;
        }
        if (ACTION_PAUSE.equals(action)) {
            dispatchActionToActivity("pause");
            return START_STICKY;
        }
        if (ACTION_PLAY_PAUSE.equals(action)) {
            dispatchActionToActivity("toggle");
            return START_STICKY;
        }
        if (ACTION_PREV.equals(action)) {
            dispatchActionToActivity("prev");
            return START_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            dispatchActionToActivity("next");
            return START_STICKY;
        }
        if (ACTION_REWIND.equals(action)) {
            handleStepSeek(-SKIP_STEP_MS, "rewind");
            return currentPlaying ? START_STICKY : START_NOT_STICKY;
        }
        if (ACTION_FAST_FORWARD.equals(action)) {
            handleStepSeek(SKIP_STEP_MS, "forward");
            return currentPlaying ? START_STICKY : START_NOT_STICKY;
        }

        if (intent != null && (ACTION_UPDATE.equals(action) || intent.hasExtra(EXTRA_TITLE))) {
            currentEnabled = intent.getBooleanExtra(EXTRA_ENABLED, true);
            currentPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false);
            String title = intent.getStringExtra(EXTRA_TITLE);
            String artist = intent.getStringExtra(EXTRA_ARTIST);
            String album = intent.getStringExtra(EXTRA_ALBUM);
            if (title != null && !title.trim().isEmpty()) currentTitle = title.trim();
            if (artist != null && !artist.trim().isEmpty()) currentArtist = artist.trim();
            if (album != null && !album.trim().isEmpty()) currentAlbum = album.trim();
            currentPositionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
            currentDurationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION_MS, 0L));
            refreshMediaSessionAndNotification();
        }
        return currentPlaying ? START_STICKY : START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        lastNotificationSig = "";
        lastMetadataSig = "";
        stopForegroundCompat(true);
        cancelNotification();
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        lastNotificationSig = "";
        lastMetadataSig = "";
        stopForegroundCompat(true);
        cancelNotification();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) { }
            mediaSession = null;
        }
        super.onDestroy();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Μουσική Περιβάλλοντος",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Έλεγχος αναπαραγωγής μουσικής του MathGlass");
        ch.setShowBadge(false);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    private long getEstimatedPositionMs() {
        long base = Math.max(0L, currentPositionMs);
        if (lastPublishedPositionMs >= 0L && lastPlaybackStateUpdateElapsed > 0L) {
            if (lastPublishedPlaying) {
                long elapsed = Math.max(0L, SystemClock.elapsedRealtime() - lastPlaybackStateUpdateElapsed);
                base = lastPublishedPositionMs + elapsed;
            } else {
                base = lastPublishedPositionMs;
            }
        }
        if (currentDurationMs > 0L) {
            return Math.min(currentDurationMs, Math.max(0L, base));
        }
        return Math.max(0L, base);
    }

    private void handleSeekToMs(long rawPosMs) {
        long clamped = Math.max(0L, rawPosMs);
        if (currentDurationMs > 0L) {
            clamped = Math.min(currentDurationMs, clamped);
        }
        currentPositionMs = clamped;
        publishPlaybackState(true);
        String secStr = String.format(Locale.ROOT, "%.3f", clamped / 1000.0d);
        dispatchActionToActivity("seek:" + secStr);
    }

    private void handleStepSeek(long deltaMs, String fallbackAction) {
        long base = getEstimatedPositionMs();
        long target = Math.max(0L, base + deltaMs);
        if (currentDurationMs > 0L) {
            target = Math.min(currentDurationMs, target);
        }
        currentPositionMs = target;
        publishPlaybackState(true);
        dispatchActionToActivity(fallbackAction);
    }

    private void ensureMediaSession() {
        if (mediaSession != null) return;
        mediaSession = new MediaSession(this, "MathGlassAmbientMusic");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                dispatchActionToActivity("play");
            }

            @Override
            public void onPause() {
                dispatchActionToActivity("pause");
            }

            @Override
            public void onSkipToPrevious() {
                dispatchActionToActivity("prev");
            }

            @Override
            public void onSkipToNext() {
                dispatchActionToActivity("next");
            }

            @Override
            public void onSeekTo(long pos) {
                handleSeekToMs(pos);
            }

            @Override
            public void onRewind() {
                handleStepSeek(-SKIP_STEP_MS, "rewind");
            }

            @Override
            public void onFastForward() {
                handleStepSeek(SKIP_STEP_MS, "forward");
            }

            @Override
            public void onStop() {
                currentEnabled = false;
                currentPlaying = false;
                lastNotificationSig = "";
                lastMetadataSig = "";
                dispatchActionToActivity("stop");
                stopForegroundCompat(true);
                cancelNotification();
                stopSelf();
            }
        });
        mediaSession.setActive(true);
    }

    private void publishPlaybackState(boolean force) {
        if (mediaSession == null) return;
        long nowElapsed = SystemClock.elapsedRealtime();
        long predictedMs = lastPublishedPositionMs >= 0L
            ? (lastPublishedPlaying ? lastPublishedPositionMs + Math.max(0L, nowElapsed - lastPlaybackStateUpdateElapsed) : lastPublishedPositionMs)
            : -1L;
        boolean stateChanged = force || lastPublishedPlaying != currentPlaying || lastPublishedPositionMs < 0L;
        boolean drifted = predictedMs >= 0L && Math.abs(currentPositionMs - predictedMs) >= 1500L;
        if (!stateChanged && !drifted) {
            return;
        }

        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_SEEK_TO
            | PlaybackState.ACTION_REWIND
            | PlaybackState.ACTION_FAST_FORWARD
            | PlaybackState.ACTION_STOP;
        int stateCode = currentPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        PlaybackState state = new PlaybackState.Builder()
            .setActions(actions)
            .setState(stateCode, currentPositionMs, currentPlaying ? 1.0f : 0.0f, nowElapsed)
            .build();
        mediaSession.setPlaybackState(state);
        mediaSession.setActive(currentPlaying || currentEnabled);
        lastPlaybackStateUpdateElapsed = nowElapsed;
        lastPublishedPositionMs = currentPositionMs;
        lastPublishedPlaying = currentPlaying;
    }

    private PendingIntent serviceActionPendingIntent(String action, int requestCode) {
        Intent i = new Intent(this, MusicPlaybackService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getService(this, requestCode, i, flags);
    }

    private PendingIntent openAppPendingIntent() {
        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(this, 100, launch, flags);
    }

    private void refreshMediaSessionAndNotification() {
        ensureNotificationChannel();
        ensureMediaSession();

        if (!currentEnabled && !currentPlaying) {
            lastNotificationSig = "";
            lastMetadataSig = "";
            lastPublishedPositionMs = -1L;
            mediaSession.setActive(false);
            stopForegroundCompat(true);
            cancelNotification();
            stopSelf();
            return;
        }

        String nextMetadataSig = currentTitle + "\n" + currentArtist + "\n" + currentAlbum + "\n" + currentDurationMs;
        if (!nextMetadataSig.equals(lastMetadataSig)) {
            lastMetadataSig = nextMetadataSig;
            MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum);
            if (currentDurationMs > 0L) {
                meta.putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs);
            }
            mediaSession.setMetadata(meta.build());
        }

        publishPlaybackState(false);

        String nextNotifSig = (currentEnabled ? "1" : "0") + "|" + (currentPlaying ? "1" : "0")
            + "|" + currentTitle + "|" + currentArtist + "|" + currentAlbum;
        if (nextNotifSig.equals(lastNotificationSig)) {
            return;
        }
        lastNotificationSig = nextNotifSig;

        Notification.Action rewindAction = new Notification.Action.Builder(
            R.drawable.ic_media_replay_10,
            "-10 δευτ.",
            serviceActionPendingIntent(ACTION_REWIND, 105)
        ).build();

        Notification.Action prevAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_previous,
            "Προηγούμενο",
            serviceActionPendingIntent(ACTION_PREV, 101)
        ).build();

        Notification.Action toggleAction = new Notification.Action.Builder(
            currentPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
            currentPlaying ? "Παύση" : "Αναπαραγωγή",
            serviceActionPendingIntent(currentPlaying ? ACTION_PAUSE : ACTION_PLAY, 102)
        ).build();

        Notification.Action nextAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_next,
            "Επόμενο",
            serviceActionPendingIntent(ACTION_NEXT, 103)
        ).build();

        Notification.Action forwardAction = new Notification.Action.Builder(
            R.drawable.ic_media_forward_10,
            "+10 δευτ.",
            serviceActionPendingIntent(ACTION_FAST_FORWARD, 106)
        ).build();

        Notification.MediaStyle style = new Notification.MediaStyle()
            .setMediaSession(mediaSession.getSessionToken())
            .setShowActionsInCompactView(1, 2, 3);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        builder
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum)
            .setContentIntent(openAppPendingIntent())
            .setDeleteIntent(serviceActionPendingIntent(ACTION_STOP, 104))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(currentPlaying)
            .addAction(rewindAction)
            .addAction(prevAction)
            .addAction(toggleAction)
            .addAction(nextAction)
            .addAction(forwardAction)
            .setStyle(style);

        Notification notification = builder.build();
        if (currentPlaying) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            } catch (Exception ignored) {
                notifyCompat(notification);
            }
        } else {
            stopForegroundCompat(false);
            notifyCompat(notification);
        }
    }

    private void notifyCompat(Notification notification) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) {
            try { nm.notify(NOTIFICATION_ID, notification); } catch (Exception ignored) { }
        }
    }

    private void stopForegroundCompat(boolean removeNotification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(removeNotification ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH);
            } else {
                stopForeground(removeNotification);
            }
        } catch (Exception ignored) { }
    }

    private void cancelNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) {
            try { nm.cancel(NOTIFICATION_ID); } catch (Exception ignored) { }
        }
    }
}
