"""Makes the start page's pictures ready for the web from what `start-page` wrote: python3 layers.py <from> <to> (needs Pillow).

A picture with pieces in front becomes two: the room, where what stands in front is replaced by what is behind it, and the
pieces alone with a clear background. The page moves the second a little more than the first, as a camera would see it.
"""
import os
import sys

from PIL import Image, ImageFilter

source, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
for file in sorted(f for f in os.listdir(source) if f.endswith(".jpg")):
    name = file[:-4]
    whole = Image.open(os.path.join(source, file)).convert("RGB")
    if name == "home":
        # The page is black; the dark around the home must not show as a grey box.
        whole = whole.point(lambda v: max(0, v - 8))
    if os.path.exists(os.path.join(source, f"{name}-near.png")):
        shape = Image.open(os.path.join(source, f"{name}-near.png")).convert("RGBA").split()[3]
        near = whole.copy()
        near.putalpha(shape)
        near.save(os.path.join(out, f"{name}-near.webp"), quality=78, alpha_quality=85, method=6)
        behind = Image.open(os.path.join(source, f"{name}-back.png")).convert("RGB")
        # A little more than the pieces themselves, so that no edge of them stays behind.
        whole.paste(behind, (0, 0), shape.point(lambda v: 255 if v > 2 else 0).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(1.5)))
    whole.save(os.path.join(out, f"{name}.webp"), quality=80, method=6)
