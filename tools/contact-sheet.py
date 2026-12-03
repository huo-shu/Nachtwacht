# V1 缩略图辨识用：把 v02-thumbs 下六张图打乱拼成一张，文件名不显示
import os
import random
from PIL import Image, ImageDraw

root = os.path.join(os.path.dirname(__file__), '..', 'docs', 'shots', 'v02-thumbs')
out = os.path.join(os.path.dirname(__file__), '..', 'docs', 'shots', 'v02-contact-sheet.png')
files = sorted(f for f in os.listdir(root) if f.endswith('.png'))
if not files:
    raise SystemExit('no thumbnails found')
random.seed(20261203)
random.shuffle(files)

w, h = 200, 356
cols = 3
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w + 40, rows * (h + 34) + 30), '#111318')
d = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    x = 10 + (i % cols) * w
    y = 10 + (i // cols) * (h + 34)
    im = Image.open(os.path.join(root, f)).convert('RGB').resize((w, h))
    sheet.paste(im, (x, y))
    d.text((x + 4, y + h + 8), str(i + 1), fill='#d8d9de')
sheet.save(out)
print('saved', out, 'order:', ', '.join(files))
