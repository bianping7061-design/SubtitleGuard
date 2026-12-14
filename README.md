# SubtitleGuard

**Check subtitle translations before they reach the screen.** Compare a translated SRT or WebVTT with its source, or check a single track. Runs locally in a browser, in Node.js, or as a GitHub Action. No API keys, accounts or runtime dependencies.

[简体中文使用说明](README.zh-CN.md) · [Download v0.1.0](https://github.com/bianping7061-design/SubtitleGuard/releases/tag/v0.1.0) · [Report a problem](https://github.com/bianping7061-design/SubtitleGuard/issues)

## Try it in a minute

1. Download the source ZIP and extract it. Open **index.html** in a modern browser. Keep **guard.js** beside it. Alternatively open the single-file **SubtitleGuard.html** from the release.
2. The built-in train-station scene has 7 translated cues and 8 source cues. Click **English** to switch the interface, then select the marker at **00:00:12.450**. Both boundaries are 450 ms late.
3. Drop your target file on the left and the optional original on the right, or paste timed text. The first real file clears both demo tracks. Select the expected writing system if useful.
4. Click findings to inspect source lines, timestamps and repair suggestions. The timeline follows the current filter and page (50 findings per page). Export JSON includes all findings and flagged text, even when filtered. Review it before sharing.

The local viewer reads only the files you select and never edits them. It makes no network requests. **Clear** resets the loaded tracks. A local check does not require publishing your subtitles.

## What the demo catches

| Time | Rule | Why it matters |
| --- | --- | --- |
| 00:04 | API | A service error was copied into the subtitles. |
| 00:08 | MISSING | A line disappeared. Later cues were renumbered. |
| 00:12.450 | DRIFT | A cue starts and ends 450 ms late. |
| 00:20 | REPEAT | Someone says the same thing twice. Listen before deleting it. |
| 00:24 | ANCHOR | Platform 12 became 13, the number in the next cue. Check both lines. |

## Command line

Use Node.js 20 or newer in the extracted directory. No install step.

```sh
node cli.js sample.en.srt
node cli.js sample.zh.srt --reference sample.en.srt --language zh --tolerance 200
node cli.js sample.zh.srt --reference sample.en.srt --json > report.json
node --test guard.test.js
```

The paired example deliberately exits **1** with two errors and three warnings. **0** means no blocking findings. **1** means errors (or warnings with `--strict`). **2** means a usage, input or file error. Malformed subtitle blocks are findings. JSON includes the version, summary, and findings with severity, code, time in milliseconds, track, target cue, reference cue and any timing deltas. Line numbers start at 1 and refer to timing rows for parsed cues.

## Use as a GitHub Action

In your repository, save a workflow such as `.github/workflows/subtitles.yml`. Adjust both paths. The runner needs Bash and Node.js 20+. Only supply paths to files you intend to check.

```yaml
name: Subtitle checks
on: [pull_request]
permissions:
  contents: read
jobs:
  subtitles:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - uses: bianping7061-design/SubtitleGuard@v0.1.0
        with:
          target: captions/zh.srt
          reference: captions/en.srt
          language: zh
          tolerance: '200'
          strict: 'false'
```

Only `target` is required. The default action log lists codes, line numbers and times without the subtitle text. Running on GitHub uses your checked-out repository on the runner.

## Rules and limits

- UTF-8 SRT or WebVTT, up to 4 MiB per file and 20,000 parsed entries including malformed blocks. Both comma and dot milliseconds are accepted. Cue styling and placement are not validated.
- Errors include unreadable blocks, blank tracks, empty cues, identical duplicate blocks, reversed ranges, backwards start times, recognizable service errors and missing counterparts.
- Warnings include overlaps, consecutive repeats, durations over 10 s, gaps over 30 s, placeholders, extra cues, unchanged text, neighboring numbers and timing differences over 200 ms. Choose `--language zh` or `en` for script hints. Default `auto` skips script checks.
- Pairing uses matching start times and ordered, nearest-boundary comparisons between anchors. It assumes roughly one-to-one translation. Merges, splits, musical overlaps, reordering and major retiming can mislead it. A missing counterpart can indicate an intentional merge.
- Script and number checks are heuristics. The tool does not listen to audio, translate, grade meaning, detect every shifted sentence, or fix source files. A clean report is not a guarantee of sync or accuracy.

## Contributing

For a false positive or missed issue, share a **minimal, invented** pair of timed snippets, the command or viewer options, the actual rule code and the expected result. Avoid private footage, transcripts and API responses. Add a regression test to `guard.test.js` and run `npm test`. Changes to detection belong in `guard.js` so both interfaces stay in sync.

[License](LICENSE) · Copyright 2026 bianping7061-design
