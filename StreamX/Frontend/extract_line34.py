import json

path = r"C:\Users\Daniyal\.cursor\projects\c-Users-Daniyal-Desktop-New-Website\agent-transcripts\eae3a913-2729-4b5e-aa91-ce8b9481a513\eae3a913-2729-4b5e-aa91-ce8b9481a513.jsonl"

with open(path, "r", encoding="utf-8") as f:
    for i, line in enumerate(f):
        if i == 33:  # line 34 - auth gate implementation
            d = json.loads(line)
            for c in d.get("message", {}).get("content", []):
                if c.get("type") == "tool_use":
                    inp = c.get("input", {})
                    if inp.get("old_string", "").startswith("<body"):
                        with open(r"C:\Users\Daniyal\Desktop\New Website\Frontend\extract_body_line34.txt", "w", encoding="utf-8") as o:
                            o.write(inp.get("new_string", ""))
                        print("len", len(inp.get("new_string", "")))
