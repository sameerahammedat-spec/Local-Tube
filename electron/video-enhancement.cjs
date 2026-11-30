const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');

let cachedHardwareEncoder = null;

const RESOLUTIONS = Object.freeze({
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
  '1440p': { width: 2560, height: 1440 },
  '2160p': { width: 3840, height: 2160 }
});

function parseProbeMetadata(payload) {
  const data = typeof payload === 'string' ? JSON.parse(payload) : payload;
  const video = (data.streams || []).find(stream => stream.codec_type === 'video');
  const audio = (data.streams || []).find(stream => stream.codec_type === 'audio');
  if (!video) throw new Error('The selected file does not contain a readable video stream.');
  const duration = Number(data.format?.duration || video.duration || 0);
  const width = Number(video.width || 0);
  const height = Number(video.height || 0);
  const frameRateText = String(video.avg_frame_rate || video.r_frame_rate || '0/1');
  const [numerator, denominator] = frameRateText.split('/').map(Number);
  const frameRate = denominator > 0 ? numerator / denominator : 0;
  return {
    width, height, durationSeconds: Number.isFinite(duration) ? duration : 0,
    frameRate: Number.isFinite(frameRate) ? frameRate : 0,
    videoCodec: String(video.codec_name || 'unknown'),
    audioCodec: String(audio?.codec_name || 'none'),
    colorTransfer: String(video.color_transfer || 'unknown'),
    colorPrimaries: String(video.color_primaries || 'unknown'),
    colorSpace: String(video.color_space || 'unknown'),
    bitrate: Number(data.format?.bit_rate || video.bit_rate || 0),
    sizeBytes: Number(data.format?.size || 0),
    format: String(data.format?.format_name || 'unknown')
  };
}

function buildVideoFilter(options = {}) {
  const resolution = RESOLUTIONS[options.resolution || '1080p'];
  if (!resolution) throw new Error('Choose a supported output resolution.');
  const targetWidth = options.portrait ? resolution.height : resolution.width;
  const targetHeight = options.portrait ? resolution.width : resolution.height;
  const filters = [
    'scale=' + targetWidth + ':' + targetHeight +
      ':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos'
  ];
  if (options.denoise) filters.push('hqdn3d=1.5:1.5:6:6');
  if (options.sharpen) filters.push('unsharp=5:5:0.6:3:3:0.0');
  return filters.join(',');
}

function detectHardwareEncoder() {
  if (cachedHardwareEncoder) return cachedHardwareEncoder;
  const result = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], {
    encoding: 'utf8', windowsHide: true, timeout: 10_000
  });
  if (result.error || result.status !== 0) return (cachedHardwareEncoder = 'libx264');
  const output = String(result.stdout || '') + String(result.stderr || '');
  if (/\bh264_nvenc\b/.test(output)) return (cachedHardwareEncoder = 'h264_nvenc');
  if (/\bh264_qsv\b/.test(output)) return (cachedHardwareEncoder = 'h264_qsv');
  if (/\bh264_amf\b/.test(output)) return (cachedHardwareEncoder = 'h264_amf');
  return (cachedHardwareEncoder = 'libx264');
}

function buildFfmpegArgs(inputPath, outputPath, options = {}) {
  if (!inputPath || !outputPath || inputPath === outputPath) {
    throw new Error('A different output file is required; the original must remain untouched.');
  }
  const encoder = options.encoder || 'libx264';
  let encoderArgs;
  if (encoder === 'h264_nvenc') {
    encoderArgs = ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '19', '-b:v', '0'];
  } else if (encoder === 'h264_qsv') {
    encoderArgs = ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', '23'];
  } else if (encoder === 'h264_amf') {
    encoderArgs = ['-c:v', 'h264_amf', '-quality', 'balanced', '-qp_i', '19', '-qp_p', '21'];
  } else {
    encoderArgs = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '19'];
  }
  return [
    '-hide_banner', '-y', '-i', inputPath,
    '-map', '0:v:0', '-map', '0:a?',
    '-vf', buildVideoFilter(options),
    ...encoderArgs,
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart',
    '-progress', 'pipe:1', '-nostats',
    outputPath
  ];
}

function estimateOutputSizeBytes(metadata, options = {}) {
  const resolution = RESOLUTIONS[options.resolution || '1080p'];
  if (!resolution) throw new Error('Choose a supported output resolution.');
  const seconds = Math.max(0, Number(metadata?.durationSeconds) || 0);
  if (!seconds) return 0;
  const sourcePixels = Math.max(1, Number(metadata.width) * Number(metadata.height));
  const targetPixels = resolution.width * resolution.height;
  const sourceBitrate = Math.max(500_000, Number(metadata.bitrate) || 2_000_000);
  const scaledBitrate = Math.min(35_000_000, Math.max(1_500_000,
    sourceBitrate * Math.sqrt(targetPixels / sourcePixels)));
  // Planning estimate only; CRF encoding varies significantly by content.
  return Math.ceil((scaledBitrate * seconds / 8) * 1.15);
}

function runCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', error => {
      if (error.code === 'ENOENT') {
        reject(new Error(command + ' was not found. Install FFmpeg and add its bin folder to PATH.'));
      } else reject(error);
    });
    child.once('close', code => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || command + ' exited with code ' + code));
    });
  });
}

async function inspectMedia(filePath) {
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error('The original video file is missing.');
  }
  const output = await runCapture('ffprobe', [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', filePath
  ]);
  return parseProbeMetadata(output);
}


function extractThumbnail(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', '1', '-i', inputPath,
      '-frames:v', '1',
      '-vf', 'scale=640:360:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos',
      '-q:v', '3', outputPath
    ], { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', error => reject(error));
    child.once('close', code => {
      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        resolve(outputPath);
      } else reject(new Error(stderr.trim() || 'FFmpeg thumbnail extraction failed.'));
    });
  });
}

function startEnhancement(inputPath, outputPath, options, durationSeconds, onProgress) {
  const encoder = options.encoder || 'libx264';
  const args = buildFfmpegArgs(inputPath, outputPath, options);
  const child = spawn('ffmpeg', args, { windowsHide: true });
  let stderr = '';
  let pending = '';
  const startedAt = Date.now();
  child.stdout.on('data', chunk => {
    pending += chunk.toString();
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() || '';
    const values = {};
    for (const line of lines) {
      const split = line.indexOf('=');
      if (split > 0) values[line.slice(0, split)] = line.slice(split + 1);
    }
    const micros = Number(values.out_time_us || values.out_time_ms || 0);
    if (durationSeconds > 0 && Number.isFinite(micros)) {
      const percent = Math.min(99, Math.max(0, micros / 1_000_000 / durationSeconds * 100));
      const elapsedSeconds = (Date.now() - startedAt) / 1000;
      const etaSeconds = percent > 0 ? Math.max(0, elapsedSeconds * (100 - percent) / percent) : null;
      onProgress?.(percent, etaSeconds);
    }
  });
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });
  const promise = new Promise((resolve, reject) => {
    child.once('error', error => {
      if (error.code === 'ENOENT') reject(new Error('FFmpeg was not found. Install FFmpeg and add its bin folder to PATH.'));
      else reject(error);
    });
    child.once('close', code => {
      if (code === 0) {
        onProgress?.(100, 0);
        resolve(outputPath);
      } else reject(new Error(stderr.trim() || 'FFmpeg exited with code ' + code));
    });
  });
  return { child, promise, encoder };
}

module.exports = {
  RESOLUTIONS,
  parseProbeMetadata,
  buildVideoFilter,
  buildFfmpegArgs,
  estimateOutputSizeBytes,
  detectHardwareEncoder,
  inspectMedia,
  extractThumbnail,
  startEnhancement
};
