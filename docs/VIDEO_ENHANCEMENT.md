# LocalTube local video enhancement

## Availability

The first enhancement engine is available in the Windows Electron desktop application. It uses FFmpeg and FFprobe installed on the computer. Android on-device enhancement is not enabled in this release.

Verify both tools are available in PowerShell:

```powershell
ffmpeg -version
ffprobe -version
```

If either command is not found, install a trusted FFmpeg Windows build, add its `bin` directory to the system PATH, and restart LocalTube.

## Processing pipeline

- Reads source resolution, frame rate, duration, codecs, bitrate and color metadata with FFprobe.
- Offers 720p, 1080p, 1440p and 2160p output targets.
- Uses Lanczos scaling and preserves landscape or portrait orientation.
- Optional FFmpeg hqdn3d denoising and unsharp filtering.
- Detects H.264 NVENC, QSV or AMF encoders when listed by FFmpeg.
- Falls back to libx264 software encoding if a detected hardware encoder cannot run.
- Re-encodes audio as AAC for broad MP4 compatibility.
- Estimates output storage, checks free space, reports progress and supports cancellation.
- Validates the output and adds it as a separate library record linked to its original.

The source video is never overwritten. Enhanced files are stored in the LocalTube user-data `Enhanced` folder.

## Quality and limitations

This is conventional video processing, not AI super-resolution. Lanczos scaling interpolates pixels; denoising and sharpening can improve perceived quality but cannot reconstruct detail that was never captured. Output quality depends on the source, bitrate, frame rate, codec and chosen filters.

The current preset is SDR H.264/AAC. HDR transfer functions (PQ / HLG) are detected and rejected instead of being silently converted with incorrect colors. HDR tone mapping, AI super-resolution models, external subtitle remuxing and Android GPU processing are not part of this implementation.

4K encoding can take a long time and consume substantial CPU/GPU power, battery and disk space. Keep the computer ventilated and retain the original until you have checked the enhanced copy.
