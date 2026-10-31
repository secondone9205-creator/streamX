import re

path_in = r"C:\Users\Daniyal\Desktop\New Website\Frontend\dist\index.html"
path_out = r"C:\Users\Daniyal\Desktop\New Website\Frontend\index.html"

with open(path_in, "r", encoding="utf-8") as f:
    html = f.read()

html = re.sub(r'  <script type="module" crossorigin src="/assets/[^"]+"></script>\n', "", html)
html = re.sub(r'  <link rel="stylesheet" crossorigin href="/assets/[^"]+">\n', "", html)

if "/src/style.css" not in html:
    html = html.replace("<head>", '<head>\n    <link rel="stylesheet" href="/src/style.css">', 1)

if "/src/main.js" not in html:
    html = html.replace("</body>", '    <script type="module" src="/src/main.js"></script>\n</body>')

with open(path_out, "w", encoding="utf-8") as f:
    f.write(html)

print("restored", len(html))
