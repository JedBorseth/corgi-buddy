"""Pack Corgi's rendered icon art into app/tray icons.

  python3 build/make_icons.py <app.png> <face.png>

Inputs come from tools/blender/render_icon.py (modes "app" and "face").
Writes into build/:
  icon.png  512 px, tight square of the 3/4 box art (Linux window icon, packaging fallback)
  icon.ico  16-256 px; <=32 px use the face crop (legible), >=48 px use the full box
  tray.ico  16-64 px face tile for the Windows notification area (picked per DPI)
  tray.png  32 px face tile for other platforms
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SMALL = (16, 20, 24, 32)
LARGE = (40, 48, 64, 128, 256)


def square_from_alpha(im: Image.Image, margin=0.03) -> Image.Image:
    """Crop to the opaque area and centre it on a transparent square canvas."""
    im = im.convert("RGBA")
    x0, y0, x1, y1 = im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    crop = im.crop((x0, y0, x1, y1))
    side = int(max(crop.size) * (1 + 2 * margin))
    out = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    out.alpha_composite(crop, ((side - crop.width) // 2, (side - crop.height) // 2))
    return out


def rounded_tile(im: Image.Image, radius=0.2) -> Image.Image:
    """Face art is a full-bleed square; give it soft rounded corners (supersampled mask)."""
    im = im.convert("RGBA")
    s = im.width
    big = Image.new("L", (s * 4, s * 4), 0)
    ImageDraw.Draw(big).rounded_rectangle((0, 0, s * 4 - 1, s * 4 - 1), radius=int(s * 4 * radius), fill=255)
    mask = big.resize((s, s), Image.LANCZOS)
    im.putalpha(Image.composite(im.getchannel("A"), Image.new("L", im.size, 0), mask))
    return im


def sized(im: Image.Image, n: int) -> Image.Image:
    r = im.resize((n, n), Image.LANCZOS)
    if n <= 48:  # recover a little crispness lost in heavy downscaling
        rgb = r.convert("RGB").filter(ImageFilter.UnsharpMask(radius=0.6, percent=70, threshold=0))
        rgb.putalpha(r.getchannel("A"))
        r = rgb
    return r


def main(app_path: str, face_path: str):
    app = square_from_alpha(Image.open(app_path))
    face = rounded_tile(Image.open(face_path).convert("RGBA"))

    app.resize((512, 512), Image.LANCZOS).save(os.path.join(HERE, "icon.png"))

    frames = [sized(face, n) for n in SMALL] + [sized(app, n) for n in LARGE]
    base = frames[-1]
    base.save(os.path.join(HERE, "icon.ico"), format="ICO", sizes=[f.size for f in frames], append_images=frames[:-1])

    tray = [sized(face, n) for n in (16, 20, 24, 32, 40, 48, 64)]
    tray[-1].save(os.path.join(HERE, "tray.ico"), format="ICO", sizes=[f.size for f in tray], append_images=tray[:-1])
    sized(face, 32).save(os.path.join(HERE, "tray.png"))

    # sanity: every requested size is present
    for name in ("icon.ico", "tray.ico"):
        with Image.open(os.path.join(HERE, name)) as ico:
            print(name, sorted(ico.info.get("sizes", set())))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
