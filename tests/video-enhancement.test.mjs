import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseProbeMetadata,
  buildVideoFilter,
  buildFfmpegArgs,
  estimateOutputSizeBytes
} from '../electron/video-enhancement.cjs';

const probe = {
  streams: [
    { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30000/1001', bit_rate: '4000000', color_transfer: 'bt709', color_primaries: 'bt709', color_space: 'bt709' },
    { codec_type: 'audio', codec_name: 'aac' }
  ],
  format: { duration: '120', size: '60000000', bit_rate: '4200000', format_name: 'mov,mp4' }
};

test('probe metadata extracts resolution, duration, frame rate and codecs', () => {
  const result = parseProbeMetadata(probe);
  assert.equal(result.width, 1920);
  assert.equal(result.height, 1080);
  assert.equal(result.durationSeconds, 120);
  assert.ok(Math.abs(result.frameRate - 29.97) < 0.02);
  assert.equal(result.videoCodec, 'h264');
  assert.equal(result.audioCodec, 'aac');
  assert.equal(result.colorTransfer, 'bt709');
});

test('probe metadata rejects files without a video stream', () => {
  assert.throws(() => parseProbeMetadata({ streams: [] }), /video stream/);
});

test('Lanczos scaling preserves aspect ratio and only enables requested filters', () => {
  assert.equal(
    buildVideoFilter({ resolution: '2160p', denoise: true, sharpen: true }),
    'scale=3840:2160:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,hqdn3d=1.5:1.5:6:6,unsharp=5:5:0.6:3:3:0.0'
  );
  assert.throws(() => buildVideoFilter({ resolution: '8k' }), /supported output resolution/);
});

test('FFmpeg writes to a separate output and converts audio to AAC', () => {
  const args = buildFfmpegArgs('source.mp4', 'enhanced.mp4', { resolution: '1080p' });
  assert.ok(args.includes('source.mp4'));
  assert.ok(args.includes('enhanced.mp4'));
  assert.ok(args.includes('0:a?'));
  assert.ok(args.includes('libx264'));
  assert.ok(args.includes('aac'));
  assert.ok(args.includes('192k'));
  assert.throws(() => buildFfmpegArgs('same.mp4', 'same.mp4'), /original must remain untouched/);
});

test('output size estimate is positive and increases with duration', () => {
  const short = estimateOutputSizeBytes({ width: 1280, height: 720, durationSeconds: 60, bitrate: 2000000 }, { resolution: '2160p' });
  const long = estimateOutputSizeBytes({ width: 1280, height: 720, durationSeconds: 120, bitrate: 2000000 }, { resolution: '2160p' });
  assert.ok(short > 0);
  assert.equal(long, short * 2);
});


test('portrait sources receive portrait-oriented 4K output dimensions', () => {
  assert.ok(buildVideoFilter({ resolution: '2160p', portrait: true }).startsWith('scale=2160:3840:'));
});


test('hardware encoder presets are supported with software fallback available', () => {
  const nvenc = buildFfmpegArgs('in.mp4', 'out.mp4', { resolution: '1080p', encoder: 'h264_nvenc' });
  const qsv = buildFfmpegArgs('in.mp4', 'out.mp4', { resolution: '1080p', encoder: 'h264_qsv' });
  const software = buildFfmpegArgs('in.mp4', 'out.mp4', { resolution: '1080p', encoder: 'libx264' });
  assert.ok(nvenc.includes('h264_nvenc'));
  assert.ok(qsv.includes('h264_qsv'));
  assert.ok(software.includes('libx264'));
});
