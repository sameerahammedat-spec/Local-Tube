export function formatTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  const pad = value => String(value).padStart(2, '0');
  return hours > 0
    ? `[${pad(hours)}:${pad(minutes)}:${pad(remainder)}]`
    : `[${pad(minutes)}:${pad(remainder)}]`;
}

export function isPlaybackCompleted(positionSeconds, durationSeconds, threshold = 0.9) {
  const position = Number(positionSeconds);
  const duration = Number(durationSeconds);
  const ratio = Number(threshold);
  if (!Number.isFinite(position) || !Number.isFinite(duration) ||
      !Number.isFinite(ratio) || duration <= 0 || ratio <= 0 || ratio > 1) {
    return false;
  }
  return position / duration >= ratio;
}

export function isValidYouTubeId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(value);
}

export function normalizeFocusSettings(value = {}) {
  const defaults = {
    enabled: true,
    hideYouTube: true,
    hideRecommendations: true,
    hideShorts: true
  };
  const result = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (typeof value?.[key] === 'boolean') result[key] = value[key];
  }
  return result;
}

export function appendTimestamp(notes, seconds) {
  const timestamp = formatTimestamp(seconds);
  const current = String(notes || '');
  const separator = current && !current.endsWith('\n') ? '\n' : '';
  return `${current}${separator}${timestamp} `;
}


export function filterVideosForFocus(videos, settings = {}) {
  const rows = Array.isArray(videos) ? videos : [];
  if (!settings.enabled || !settings.hideYouTube) return rows;
  return rows.filter(video => Boolean(video?.isLocal || video?.file_path));
}

export function shouldShowRecommendations(settings = {}) {
  return !(Boolean(settings.enabled) && Boolean(settings.hideRecommendations));
}

export function normalizeProgressSample(positionSeconds, durationSeconds) {
  const position = Number(positionSeconds);
  const duration = Number(durationSeconds);
  if (!Number.isFinite(position) || !Number.isFinite(duration) || position < 0 || duration <= 0) return null;
  const safePosition = Math.min(position, duration);
  return { positionSeconds: safePosition, durationSeconds: duration, completed: safePosition / duration >= 0.9 };
}


/** Prefer the saved title; retain numeric local filenames but avoid exposing numeric YouTube record IDs. */
export function getDisplayVideoTitle(video = {}) {
  const title = String(video.title || '').trim();
  const isLocal = Boolean(video.isLocal || video.file_path);

  // Older imports sometimes stored the SQLite row ID as the title.
  // Recover the human-readable filename from the actual copied media path.
  if (isLocal && (!title || /^\d{6,}$/.test(title))) {
    const rawPath = String(video.file_path || '').split(/[?#]/, 1)[0];
    let decodedPath = rawPath;
    try { decodedPath = decodeURIComponent(rawPath); } catch { /* keep original path */ }
    const fileName = decodedPath.split(/[\\/]/).filter(Boolean).pop() || '';
    const withoutExtension = fileName.replace(/\.[^.]+$/, '').trim();
    if (withoutExtension) return withoutExtension.replace(/_/g, ' ');
  }

  const channel = String(video.channel_title || '').trim();
  // Older YouTube catalogue rows may contain the numeric database ID as title.
  // Prefer the channel name rather than showing an internal-looking identifier.
  if (!isLocal && /^\d{6,}$/.test(title) && channel) return channel;
  if (title) return title;
  if (channel) return channel;
  return isLocal ? 'Untitled local video' : 'YouTube video';
}

/** Native Android file pickers report user dismissal as a rejected promise on some versions. */
export function isUserCancelledPicker(error) {
  const message = String(error?.message || error || '').toLowerCase();
  const code = String(error?.code || '').toLowerCase();
  return /pickfiles?\s+cancel(?:l)?ed|cancel(?:l)?ed by user|user cancel(?:l)?ed|operation cancel(?:l)?ed/.test(message) ||
    /cancel(?:l)?ed/.test(code);
}
