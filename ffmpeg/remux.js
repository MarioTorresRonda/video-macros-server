import ffmpeg from 'fluent-ffmpeg';
import fs from 'node:fs';
import path from 'node:path';

export default function remuxVideo(sourcePath, videoName, callback, onProgress) {
    const inputFile = path.join(sourcePath, videoName);

    if (!fs.existsSync(inputFile)) {
        return callback(new Error(`Input file not found: ${inputFile}`));
    }
    const outputName = path.parse(videoName).name + '.mp4';
    const outputFile = path.join(sourcePath, outputName);

    // Inspect the source first so we know how many audio streams to map/convert.
    ffmpeg.ffprobe(inputFile, (probeErr, metadata) => {
        if (probeErr) {
            return callback(new Error(`ffprobe failed: ${probeErr.message}`));
        }

        const audioStreams = metadata.streams.filter((s) => s.codec_type === 'audio');
        const videoStreams = metadata.streams.filter((s) => s.codec_type === 'video');


        if (videoStreams.length === 0) {
            return callback(new Error('No video stream found in source file'));
        }

        const audioStreamsMetadata =  []
        audioStreams.forEach( (stream, index) => {
            audioStreamsMetadata.push(`-metadata:s:a:${index} title="${stream.tags.title}"`)
            audioStreamsMetadata.push(`-metadata:s:a:${index} handler_name="${stream.tags.title}"`)
            audioStreamsMetadata.push(`-metadata:s:a:${index} language="${stream.tags.title}"`)
        });
        console.log( audioStreamsMetadata );

        const command = ffmpeg(inputFile)
            .videoCodec('libsvtav1')
            .outputOptions([
                '-map 0:v:0',
                '-map 0:a?',
                // --- Video: SVT-AV1 CPU encoding, optimized for quality/size on i7-4770K (3 cores max) ---
                '-preset 8',              // Slowest preset (0-13, higher = better quality/compression)
                '-crf 32',                // Constant Rate Factor: 30-35 for AV1 (lower = better quality, larger)
                '-svtav1-params',         // SVT-AV1 specific parameters
                'threads=3:tile_columns=1:tile_rows=0:enable_overlays=1:film_grain=8',
                // --- Audio: copy original audio streams (preserve quality, no re-encode) ---
                '-c:a copy',
                '-movflags +faststart',
                ...audioStreamsMetadata
            ]);

        command
            .format('mp4')
            .on('start', (cmdLine) => {
                console.log(`[remuxVideo] started: ${videoName}`);
                console.log(`[remuxVideo] ffmpeg command: ${cmdLine}`);
            })
            .on('progress', (progress) => {
                if (typeof onProgress === 'function') {
                    onProgress(progress);
                } else {
                    const pct = progress.percent ? progress.percent.toFixed(1) : '?';
                    console.log(`[remuxVideo] ${videoName}: ${pct}%`);
                }
            })
            .on('stderr', (line) => {
                // Useful for debugging NVENC/CUDA init failures; comment out if too noisy.
                // console.log(`[ffmpeg] ${line}`);
            })
            .on('error', (err, _stdout, stderr) => {
                console.error(`[remuxVideo] failed on ${videoName}: ${err.message}`);
                callback(new Error(`${err.message}\n${stderr || ''}`));
            })
            .on('end', () => {
                console.log(`[remuxVideo] finished: ${outputFile}`);
                callback(null, outputFile);
            })
            .save(outputFile);
    });
}