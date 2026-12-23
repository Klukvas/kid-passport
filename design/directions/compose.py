# Quantizes the screen PNGs to keep the repository small and builds overview.png.
import glob, os, sys
from PIL import Image, ImageDraw, ImageFont

out = sys.argv[1]
fonts = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts')
label = ImageFont.truetype(os.path.join(fonts, 'onest', 'Onest_600SemiBold.ttf'), 18)
files = sorted(f for f in glob.glob(os.path.join(out, '*.png')) if not f.endswith('overview.png'))
for f in files:
    Image.open(f).convert('RGB').quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(f, optimize=True)

W, GAP = 390, 32

def load(f, width):
    im = Image.open(f).convert('RGB')
    return im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)

phones = [f for f in files if '-1440' not in f and 'landing-390' not in f and 'components' not in f]
webs = [(f, 760) for f in files if '-1440' in f] + [(f, 390) for f in files if 'landing-390' in f] + [(f, 760) for f in files if 'components' in f]
rows, cols = [phones[:5], phones[5:]], 5
tiles, y = [], GAP
for row in rows:
    ims = [(f, load(f, W)) for f in row]
    for i, (f, im) in enumerate(ims):
        tiles.append((GAP + i * (W + GAP), y, f, im))
    y += max(im.height for _, im in ims) + GAP + 28
x, height = GAP, 0
for f, width in webs:
    im = load(f, width)
    tiles.append((x, y, f, im))
    x += width + GAP
    height = max(height, im.height)
sheet = Image.new('RGB', (max(GAP + cols * (W + GAP), x), y + height + GAP + 28), '#8d9096')
draw = ImageDraw.Draw(sheet)
for x, y, f, im in tiles:
    draw.text((x, y), os.path.basename(f)[:-4], font=label, fill='#000000')
    sheet.paste(im, (x, y + 28))
sheet.quantize(256, dither=Image.Dither.NONE).save(os.path.join(out, 'overview.png'), optimize=True)
