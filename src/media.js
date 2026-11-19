import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";

export const SUPPORTED_TRANSITIONS = Object.freeze([
  "none",
  "fade",
  "dissolve",
  "wipeleft",
  "wiperight",
  "slideleft",
  "slideright",
  "smoothleft",
]);

function getFfmpegBinary(customBinary) {
  const bin = customBinary || ffmpegPath;
  if (!bin || !fs.existsSync(bin)) {
    throw new Error("ffmpeg binary not found. Run npm install ffmpeg-static first.");
  }
  return bin;
}

function runFfmpeg(args, { binary } = {}) {
  const bin = getFfmpegBinary(binary);
  const res = spawnSync(bin, ["-hide_banner", ...args], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (res.error) {
    throw res.error;
  }
  return res;
}

/**
 * Probe duration, dimensions, and audio presence of a video file using ffmpeg stderr output.
 */
export function probeVideo(videoPath, options = {}) {
  if (!fs.existsSync(videoPath)) {
    throw new Error(`Video file not found: ${videoPath}`);
  }
  const res = runFfmpeg(["-i", videoPath], options);
  const info = res.stderr || "";

  const durationMatch = info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const durationSec = durationMatch
    ? Number(durationMatch[1]) * 3600 +
      Number(durationMatch[2]) * 60 +
      Number(durationMatch[3])
    : 0;

  const videoMatch = info.match(/Video:\s*[^\n]*?,\s*(\d{2,5})x(\d{2,5})/);
  const width = videoMatch ? Number(videoMatch[1]) : 0;
  const height = videoMatch ? Number(videoMatch[2]) : 0;
  const hasAudio = /Stream\s+#\d+:\d+[^\n]*Audio:/.test(info);

  return {
    videoPath,
    durationSec: Number(durationSec.toFixed(3)),
    width,
    height,
    hasAudio,
  };
}

/**
 * Extract either the first or last frame of a video as a still reference image.
 */
export function extractFrame(
  videoPath,
  outputPath,
  { position = "last", binary } = {}
) {
  if (position !== "first" && position !== "last") {
    throw new Error(`Invalid frame position "${position}". Expected "first" or "last".`);
  }
  const meta = probeVideo(videoPath, { binary });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const seekSec = position === "first" ? 0 : Math.max(0, meta.durationSec - 0.12);
  const args = [
    "-y",
    "-ss",
    seekSec.toFixed(3),
    "-i",
    videoPath,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    outputPath,
  ];
  const res = runFfmpeg(args, { binary });
  if (res.status !== 0 || !fs.existsSync(outputPath)) {
    throw new Error(`Failed to extract ${position} frame from ${videoPath}: ${res.stderr}`);
  }
  return { outputPath, position, seekSec, sourceDurationSec: meta.durationSec };
}

/**
 * Stitch multiple video clips into a single normalized MP4 with optional xfade transitions.
 */
export function stitchVideos(
  inputPaths,
  outputPath,
  {
    transition = "none",
    transitionDuration = 0.5,
    width = 1920,
    height = 1080,
    fps = 24,
    binary,
  } = {}
) {
  if (!Array.isArray(inputPaths) || inputPaths.length === 0) {
    throw new Error("At least one input video is required for stitching.");
  }
  if (!SUPPORTED_TRANSITIONS.includes(transition)) {
    throw new Error(
      `Unsupported transition "${transition}". Allowed: ${SUPPORTED_TRANSITIONS.join(", ")}`
    );
  }
  if (transition !== "none" && (transitionDuration <= 0 || transitionDuration > 3)) {
    throw new Error("transitionDuration must be between 0 and 3 seconds.");
  }

  const probes = inputPaths.map((p) => probeVideo(p, { binary }));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  if (probes.length === 1) {
    const res = runFfmpeg(
      [
        "-y",
        "-i",
        probes[0].videoPath,
        "-vf",
        buildVideoNormalizeFilter(width, height, fps),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        ...(probes[0].hasAudio ? ["-c:a", "aac", "-ar", "48000", "-ac", "2"] : []),
        outputPath,
      ],
      { binary }
    );
    if (res.status !== 0) {
      throw new Error(`ffmpeg single-clip export failed: ${res.stderr}`);
    }
    return { outputPath, clipCount: 1, transition: "none", estimatedDurationSec: probes[0].durationSec };
  }

  const { args, estimatedDurationSec } = buildStitchCommandArgs(probes, outputPath, {
    transition,
    transitionDuration,
    width,
    height,
    fps,
  });

  const res = runFfmpeg(args, { binary });
  if (res.status !== 0 || !fs.existsSync(outputPath)) {
    throw new Error(`ffmpeg stitch failed: ${res.stderr}`);
  }
  return {
    outputPath,
    clipCount: probes.length,
    transition,
    estimatedDurationSec: Number(estimatedDurationSec.toFixed(2)),
  };
}

function buildVideoNormalizeFilter(width, height, fps) {
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${fps},format=yuv420p`;
}

function buildStitchCommandArgs(probes, outputPath, { transition, transitionDuration, width, height, fps }) {
  const inputArgs = [];
  const filterParts = [];

  probes.forEach((probe, idx) => {
    inputArgs.push("-i", probe.videoPath);
    filterParts.push(
      `[${idx}:v]${buildVideoNormalizeFilter(width, height, fps)},setpts=PTS-STARTPTS[v${idx}]`
    );
    if (probe.hasAudio) {
      filterParts.push(
        `[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${idx}]`
      );
    } else {
      filterParts.push(
        `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${probe.durationSec.toFixed(3)}[a${idx}]`
      );
    }
  });

  let estimatedDurationSec = probes.reduce((sum, p) => sum + p.durationSec, 0);

  if (transition === "none") {
    const concatInputs = probes.map((_, idx) => `[v${idx}][a${idx}]`).join("");
    filterParts.push(`${concatInputs}concat=n=${probes.length}:v=1:a=1[vout][aout]`);
  } else {
    let prevVideoLabel = "v0";
    let prevAudioLabel = "a0";
    let cumulativeDuration = probes[0].durationSec;

    for (let i = 1; i < probes.length; i += 1) {
      const clipDuration = probes[i].durationSec;
      if (cumulativeDuration <= transitionDuration || clipDuration <= transitionDuration) {
        throw new Error(
          `Clips are too short for transitionDuration=${transitionDuration}s (clip ${i - 1}: ${cumulativeDuration}s, clip ${i}: ${clipDuration}s).`
        );
      }
      const offset = Number((cumulativeDuration - transitionDuration).toFixed(3));
      const nextVideoLabel = i === probes.length - 1 ? "vout" : `vx${i}`;
      const nextAudioLabel = i === probes.length - 1 ? "aout" : `ax${i}`;

      filterParts.push(
        `[${prevVideoLabel}][v${i}]xfade=transition=${transition}:duration=${transitionDuration}:offset=${offset}[${nextVideoLabel}]`
      );
      filterParts.push(
        `[${prevAudioLabel}][a${i}]acrossfade=d=${transitionDuration}[${nextAudioLabel}]`
      );

      prevVideoLabel = nextVideoLabel;
      prevAudioLabel = nextAudioLabel;
      cumulativeDuration = offset + clipDuration;
    }
    estimatedDurationSec = cumulativeDuration;
  }

  return {
    estimatedDurationSec,
    args: [
      "-y",
      ...inputArgs,
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[vout]",
      "-map",
      "[aout]",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-ar",
      "48000",
      "-ac",
      "2",
      outputPath,
    ],
  };
}
