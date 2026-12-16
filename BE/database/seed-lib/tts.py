"""Đọc lời giảng bằng Piper (chạy offline trên máy). Gọi từ lesson-video.js:
    python tts.py <voice.onnx> < jobs.json
jobs: [{ "out": "lesson.wav", "items": [{ "text": "...", "pause": 0.35 }] }]
Mỗi job xong in ra 1 dòng JSON: thời lượng (giây, gồm cả khoảng lặng) của từng câu.
"""
import json
import sys
import wave

try:
    from piper_tts import PiperVoice, SynthesisConfig
except ImportError:
    from piper import PiperVoice, SynthesisConfig

sys.stdin.reconfigure(encoding="utf-8")
voice = PiperVoice.load(sys.argv[1])
config = SynthesisConfig(length_scale=1.08)
rate = voice.config.sample_rate

for job in json.load(sys.stdin):
    durations = []
    with wave.open(job["out"], "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(rate)
        for item in job["items"]:
            audio = b"".join(chunk.audio_int16_bytes for chunk in voice.synthesize(item["text"], config))
            audio += b"\x00\x00" * int(rate * item["pause"])
            out.writeframes(audio)
            durations.append(len(audio) / 2 / rate)
    print(json.dumps(durations), flush=True)
