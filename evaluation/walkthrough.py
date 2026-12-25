"""After running the UI suite with TOUR=1, encode the fifteen-step walkthrough."""

import json
import os
import shutil
import subprocess
from pathlib import Path

frames = Path("test-results/tour")
out = Path("docs")
out.mkdir(exist_ok=True)
ffmpeg = os.getenv("FFMPEG", "ffmpeg")
captions = json.loads((frames / "captions.json").read_text(encoding="utf-8"))
assert len(captions) == 15 and all((frames / f"{i:02}.png").is_file() for i in range(1, 16))
for index, name in [(1, "overview"), (7, "impact"), (12, "dashboard")]:
    shutil.copyfile(frames / f"{index:02}.png", out / f"{name}.png")


def stamp(seconds):
    return f"0:{seconds // 60:02}:{seconds % 60:02}.00"


script = """[Script Info]
ScriptType: v4.00+
PlayResX: 1728
PlayResY: 972
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Arial,30,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,100,100,32,1
Style: Step,Arial,21,&H00E3CCB3,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,2,0,0,0,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
for i, caption in enumerate(captions):
    start, end = stamp(i * 8), stamp((i + 1) * 8)
    script += f"Dialogue: 0,{start},{end},Caption,,0,0,0,,{caption}\n"
    script += f"Dialogue: 0,{start},{end},Step,,0,0,0,,{{\\pos(50,468)}}{i + 1:02}/15\n"
    script += f"Dialogue: 0,{start},{end},Step,,0,0,0,,{{\\an7\\pos(0,967)\\p1}}m 0 0 l {round(1728 * (i + 1) / 15)} 0 {round(1728 * (i + 1) / 15)} 5 0 5\n"
(frames / "tour.ass").write_text(script, encoding="utf-8")
video = out / "walkthrough.mp4"
subprocess.run(
    [
        ffmpeg,
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-framerate",
        "1/8",
        "-i",
        str(frames / "%02d.png"),
        "-vf",
        "fps=12,pad=1728:972:96:12:color=0x18172d,ass=test-results/tour/tour.ass",
        "-vcodec",
        "libx264",
        "-threads",
        "3",
        "-preset",
        "fast",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "16",
        "-movflags",
        "+faststart",
        str(video),
    ],
    check=True,
)
result = subprocess.run(
    [ffmpeg, "-i", str(video), "-f", "null", "-"], capture_output=True, check=True, text=True
)
assert "Duration: 00:02:00" in result.stderr, result.stderr[-800:]
print(f"Verified 120 seconds, {video.stat().st_size:,} bytes")
