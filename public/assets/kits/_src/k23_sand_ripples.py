# SHADDAI Kit 23 - desert sand ripple maps (owner ref 2026-10-15: desert pod-flyer video, rippled dunes).
# Plain Python + numpy + Pillow (no Blender needed; Blender only previews them). Everything is PERIODIC so the tiles
# repeat seamlessly: integer frequencies + FFT-filtered noise.
#   sand_ripple_h.png  height (R) - wind ripples: asymmetric (gentle windward face, steep lee), wandering + forking via a
#                      low-frequency phase warp, amplitude patches, and fine grain
#   sand_ripple_n.png  tangent-space normal map from that height (RGB, +Y up = OpenGL convention, three.js default)
# One tile = 6 m of ground in the game (shader: world xz / (6 * U)); ~26 ripples per tile = ~23 cm wavelength... scaled
# up to read from a fast ship: 14 ripples per tile = ~43 cm.
import numpy as np, os, sys
from PIL import Image

N = 1024
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "terrain")
rng = np.random.default_rng(23)


def pnoise(n, cutoff, seed):
    """periodic smooth noise in [-1, 1]: white noise low-passed in the frequency domain"""
    r = np.random.default_rng(seed).standard_normal((n, n))
    f = np.fft.fftfreq(n) * n; kx, ky = np.meshgrid(f, f); k = np.hypot(kx, ky)
    F = np.fft.fft2(r) * np.exp(-(k / cutoff) ** 2)
    o = np.real(np.fft.ifft2(F)); o -= o.mean(); return o / (np.abs(o).max() + 1e-9)


y, x = np.mgrid[0:N, 0:N] / N                                    # 0..1 (periodic)
warp = pnoise(N, 1.6, 1) * 0.7 + pnoise(N, 5, 2) * 0.12          # wandering ripple lines (in ripple periods)
K1 = 22                                                           # ripples per tile across x (wind blows along +x)
ph1 = 2 * np.pi * (K1 * x + 1 * y + warp)                         # slight diagonal: integer (14, 1) keeps it periodic
skew = lambda p: np.sin(p + 0.55 * np.sin(p))                     # asymmetric profile: long gentle stoss, short steep lee
r1 = skew(ph1)
ph2 = 2 * np.pi * (19 * x - 2 * y + pnoise(N, 2.0, 3) * 0.6)      # a second, weaker set crossing at an angle (forks)
r2 = skew(ph2)
amp = 0.65 + 0.35 * pnoise(N, 3.0, 4)                             # ripple strength patches
mix2 = np.clip(pnoise(N, 2.0, 5) * 0.8 + 0.1, 0, 1) * 0.3
h = amp * ((1 - mix2) * r1 + mix2 * r2)
h += 0.07 * pnoise(N, 90, 6) + 0.035 * pnoise(N, 260, 7)          # grain
h = (h - h.min()) / (h.max() - h.min())

# normal map (periodic gradient via roll); strength tuned so the lee faces read dark under a low sun
S = 1.5
dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * N / 64 * S
dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * N / 64 * S
nrm = np.dstack([-dx, dy, np.ones_like(h)]); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
os.makedirs(OUT, exist_ok=True)
Image.fromarray((h * 255).astype(np.uint8), "L").save(os.path.join(OUT, "sand_ripple_h.png"), optimize=True)
Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8), "RGB").save(os.path.join(OUT, "sand_ripple_n.png"), optimize=True)
print("ok", OUT, h.shape)
