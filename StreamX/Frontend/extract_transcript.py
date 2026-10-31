import json
import re

path = r"C:\Users\Daniyal\.cursor\projects\c-Users-Daniyal-Desktop-New-Website\agent-transcripts\eae3a913-2729-4b5e-aa91-ce8b9481a513\eae3a913-2729-4b5e-aa91-ce8b9481a513.jsonl"

keywords = [
    "stars-featured-hero",
    "watch-shell",
    "login-home",
    "app-shell",
]

with open(path, "r", encoding="utf-8") as f:
    for i, line in enumerate(f):
        for kw in keywords:
            if kw in line and "index.html" in line:
                d = json.loads(line)
                for c in d.get("message", {}).get("content", []):
                    if c.get("type") == "tool_use":
                        inp = c.get("input", {})
                        if "index.html" in inp.get("path", ""):
                            text = inp.get("new_string", "")
                            if kw in text:
                                out = rf"C:\Users\Daniyal\Desktop\New Website\Frontend\extract_{kw}.txt"
                                with open(out, "w", encoding="utf-8") as o:
                                    o.write(text)
                                print("Wrote", out, len(text))
