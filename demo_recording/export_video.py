"""Encode the recorded English walkthrough as a shareable H.264 MP4."""
import json
import subprocess
from pathlib import Path

folder = Path(__file__).resolve().parent
result = json.loads((folder / 'result_en.json').read_text())
if result.get('error'):
    raise SystemExit(result['error'])
source = Path(result['video'])
probe = json.loads(subprocess.check_output([
    'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', str(source)
]))
duration = float(probe['format']['duration'])
chapters = result['chapters']
metadata = [';FFMETADATA1', 'title=Route Lab 3D - English Demonstration',
            'comment=Actual application recording with English on-screen explanations.']
for index, chapter in enumerate(chapters):
    end = chapters[index + 1]['seconds'] if index + 1 < len(chapters) else duration
    start_ms = int(chapter['seconds'] * 1000)
    end_ms = min(int(end * 1000), int(duration * 1000))
    if end_ms <= start_ms:
        continue
    metadata.extend(['[CHAPTER]', 'TIMEBASE=1/1000', f'START={start_ms}', f'END={end_ms}', f'title={chapter["name"]}'])
metadata_path = folder / 'chapters_en.txt'
metadata_path.write_text('\n'.join(metadata) + '\n')
output = folder.parent / 'Route_Lab_3D_Demo_English.mp4'
subprocess.run([
    'ffmpeg', '-hide_banner', '-loglevel', 'warning', '-y', '-i', str(source),
    '-f', 'ffmetadata', '-i', str(metadata_path), '-map', '0:v:0', '-map_metadata', '1',
    '-map_chapters', '1', '-an', '-vf', 'fps=30,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-movflags', '+faststart', str(output)
], check=True)
print(json.dumps({'video': str(output), 'seconds': duration, 'megabytes': round(output.stat().st_size / 1_000_000, 2)}), flush=True)
