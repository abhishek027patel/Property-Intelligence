"""Says whether pictures are pictures: the right size, neither black nor white, and not one flat colour."""
import sys

import bpy
import numpy as np

for path in sys.argv[1:]:
    image = bpy.data.images.load(path)
    px = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(px)
    light = px.reshape(-1, image.channels)[:, :3].mean(axis=1)
    middle, spread, black = float(np.median(light)), float(light.std()), float((light < 0.01).mean())
    print(path, tuple(image.size), "middle", round(middle, 3), "spread", round(spread, 3), "black", round(black, 3))
    # Seen from above the home stands on a dark page; inside a room there is no black at all.
    if tuple(image.size) != (800, 450) or spread < 0.04 or middle > 0.95 or ("room" in path and (black > 0.1 or middle < 0.15)) or black > 0.8:
        sys.exit(f"{path} does not look like a picture of a home")
