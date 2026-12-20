"""Composite transparent overlay captures onto a mock desktop for visual review."""
import sys, glob, os
from PIL import Image, ImageDraw, ImageFilter
d = sys.argv[1]
W, H, TB = 760, 720, 48
def wallpaper():
    bg = Image.new("RGB", (W, H), (60, 84, 120))
    g = ImageDraw.Draw(bg)
    for y in range(H):
        t = y / H
        g.line([(0, y), (W, y)], fill=(int(70 + 90 * t), int(98 + 40 * t), int(140 - 20 * t)))
    blobs = Image.new("RGBA", (W, H), (0, 0, 0, 0)); b = ImageDraw.Draw(blobs)
    b.ellipse((-120, 80, 380, 520), fill=(240, 170, 120, 120)); b.ellipse((420, -80, 900, 360), fill=(120, 200, 220, 110))
    bg = Image.alpha_composite(bg.convert("RGBA"), blobs.filter(ImageFilter.GaussianBlur(90)))
    # a fake app window to show overlay over content
    win = ImageDraw.Draw(bg)
    win.rounded_rectangle((40, 60, 470, 520), 10, fill=(250, 250, 252, 255))
    win.rectangle((40, 60, 470, 96), fill=(236, 238, 242, 255))
    for i, w in enumerate((300, 340, 260, 320, 200, 330, 280)):
        win.rounded_rectangle((70, 130 + i * 34, 70 + w, 142 + i * 34), 4, fill=(214, 218, 226, 255))
    win.rectangle((0, H - TB, W, H), fill=(32, 36, 44, 245))
    for i in range(6): win.rounded_rectangle((W // 2 - 140 + i * 48, H - TB + 9, W // 2 - 110 + i * 48, H - 9), 6, fill=(80, 88, 104, 255))
    return bg
base = wallpaper()
outs = []
for f in sorted(glob.glob(os.path.join(d, "*.png"))):
    if f.endswith("_comp.png") or f.endswith("sheet.png"): continue
    cap = Image.open(f).convert("RGBA")
    k = cap.height / 640
    im = base.resize((int(W * k), int(H * k)), Image.LANCZOS) if k != 1 else base.copy()
    x = im.width - cap.width if "left" not in os.path.basename(f) else 0
    im.alpha_composite(cap, (x, im.height - int(TB * k) - cap.height))
    o = f[:-4] + "_comp.png"; im.convert("RGB").save(o); outs.append(o)
print("\n".join(outs))
