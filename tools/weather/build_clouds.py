#!/usr/bin/env python3
"""Draws the cloud pictures: 4 puffs and 4 whole cumulus clouds, 256 px each. usage: build_clouds.py OUT.webp
Red, green: slope of the surface to the right and up (0.5 = none); blue: how open to the sky; alpha: density. Own work, no source picture."""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

N = 256
rng = np.random.default_rng(8)

def noise(cells, octaves=5):
    out = np.zeros((N, N)); amp = 1.0
    for o in range(octaves):
        c = cells * 2 ** o
        if c > N // 2: break
        g = rng.normal(size=(c + 4, c + 4)); z = zoom(g, N / c, order=3); a = int(N / c * 1.5); out += amp * z[a:a + N, a:a + N]; amp *= .55
    return out / out.std()

def picture(balls, flat):
    y, x = np.mgrid[0:N, 0:N] / N * 2 - 1; y = -y
    wx, wy = noise(5) * .028, noise(5) * .028                      # ragged outlines
    depth = np.full((N, N), -9.0); dens = np.zeros((N, N))
    for bx, by, bz, r in balls:
        d2 = (x + wx - bx) ** 2 + (y + wy - by) ** 2
        h = np.where(d2 < r * r, bz + np.sqrt(np.maximum(r * r - d2, 0)), -9)
        depth = np.maximum(depth, h); dens += np.clip(1 - d2 / (r * r), 0, 1) ** 1.0 * r * 6
    a = 1 - np.exp(-1.0 * dens); a *= np.clip(.78 + .30 * noise(7) * (1 - a) * 2.6 + .25, 0, 1)
    if flat is not None: a *= np.clip((y + noise(6, 3) * .018 - flat) / .10, 0, 1) ** 1.2
    edge = np.clip((1 - np.maximum(np.abs(x), np.abs(y))) / .10, 0, 1); a *= edge * edge * (3 - 2 * edge)
    s = np.where(depth > -5, depth, -.35); s = gaussian_filter(s, 5.0) + .010 * gaussian_filter(noise(10), 1.5)
    gy, gx = np.gradient(gaussian_filter(s, 1.0)); k = N / 2 * .75
    nx, ny = -gx * k, gy * k; l = np.sqrt(nx * nx + ny * ny + 1)
    low = y.min() if flat is None else flat
    openness = np.clip(.52 + .30 * (y - low) / (1.2) + .9 * (s - gaussian_filter(s, 14)), 0, 1)
    f = lambda v: (np.clip(v, 0, 1) * 255).astype(np.uint8)
    return np.dstack([f(nx / l * .5 + .5), f(ny / l * .5 + .5), f(openness), f(gaussian_filter(np.clip(a, 0, 1), .6))])

tiles = []
for _ in range(4):
    b = [(0, 0, 0, .56)] + [(np.cos(t) * r, np.sin(t) * r, rng.uniform(-.2, .25), rng.uniform(.16, .34)) for t, r in zip(rng.uniform(0, 6.28, 26), rng.uniform(.10, .50, 26))]
    tiles.append(picture(b, None))
for _ in range(4):
    b = []
    for t in np.linspace(-.72, .72, 9): b.append((t + rng.uniform(-.05, .05), -.45 + rng.uniform(0, .08), 0, .27 * (1.25 - .6 * abs(t))))
    for _k in range(int(rng.integers(4, 6))):
        c, h = rng.uniform(-.48, .48), rng.uniform(-.05, .50)
        for t in np.linspace(0, 1, 9): b.append((c + rng.normal() * .12 * (1.1 - t), -.42 + (h + .42) * t, rng.uniform(-.1, .2), rng.uniform(.17, .28) * (1.25 - .45 * t)))
    tiles.append(picture(b, -.60))
sheet = np.vstack([np.hstack(tiles[:4]), np.hstack(tiles[4:])])
Image.fromarray(sheet, 'RGBA').save(sys.argv[1], quality=88, alpha_quality=95, method=6, exact=True)
