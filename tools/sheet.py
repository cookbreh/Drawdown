"""Contact sheet: python tools/sheet.py out.png columns width file..."""
import sys
from pathlib import Path

from PIL import Image

out, cols, width, *files = sys.argv[1:]
cols, width = int(cols), int(width)
pics = [Image.open(f).convert("RGB") for f in files if Path(f).exists()]
pics = [p.resize((width, round(p.height * width / p.width)), Image.LANCZOS) for p in pics]
h = max(p.height for p in pics)
sheet = Image.new("RGB", (cols * (width + 6), -(-len(pics) // cols) * (h + 6)), "white")
for i, p in enumerate(pics):
    sheet.paste(p, ((i % cols) * (width + 6), (i // cols) * (h + 6)))
sheet.save(out)
