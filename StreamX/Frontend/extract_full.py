import json

path = r"C:\Users\Daniyal\.cursor\projects\c-Users-Daniyal-Desktop-New-Website\agent-transcripts\eae3a913-2729-4b5e-aa91-ce8b9481a513\eae3a913-2729-4b5e-aa91-ce8b9481a513.jsonl"

best = None
best_len = 0

with open(path, "r", encoding="utf-8") as f:
    for line in f:
        if "app-shell" not in line or "index.html" not in line:
            continue
        d = json.loads(line)
        for c in d.get("message", {}).get("content", []):
            if c.get("type") != "tool_use":
                continue
            inp = c.get("input", {})
            if "index.html" not in inp.get("path", ""):
                continue
            text = inp.get("new_string", "")
            if "app-shell" in text and len(text) > best_len:
                best = text
                best_len = len(text)

if best:
    out = r"C:\Users\Daniyal\Desktop\New Website\Frontend\extract_full_body.txt"
    with open(out, "w", encoding="utf-8") as o:
        o.write(best)
    print("Wrote", out, best_len)
else:
    print("Not found")
