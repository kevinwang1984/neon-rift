"""生成 Blender 模型用到的程序化贴图（纯自绘，无外部素材）。
用法：<bundled python> blender/gen_textures.py
"""
import os
import random
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "textures")
os.makedirs(OUT, exist_ok=True)
random.seed(20261217)


def make_windows():
    size = 256
    cell = 64
    img = Image.new("RGB", (size, size), (6, 8, 18))
    px = img.load()
    # 墙面颗粒
    for y in range(size):
        for x in range(size):
            n = random.randint(-3, 3)
            r, g, b = px[x, y]
            px[x, y] = (
                max(0, min(255, r + n)),
                max(0, min(255, g + n)),
                max(0, min(255, b + n)),
            )
    d = ImageDraw.Draw(img)
    # 结构竖缝
    for x in range(0, size, cell):
        d.line([(x, 0), (x, size - 1)], fill=(3, 4, 9), width=2)
    for y in range(0, size, cell):
        d.line([(0, y), (size - 1, y)], fill=(3, 4, 9), width=2)

    palette = [
        (190, 225, 255),
        (53, 242, 255),
        (255, 63, 216),
        (255, 179, 71),
        (120, 150, 255),
    ]
    weights = [34, 22, 12, 16, 16]
    for gy in range(4):
        floor_lit_bias = random.uniform(0.22, 0.48)
        for gx in range(4):
            x0 = gx * cell + 13
            y0 = gy * cell + 15
            x1 = gx * cell + 51
            y1 = gy * cell + 49
            # 窗框
            d.rectangle([x0 - 2, y0 - 2, x1 + 2, y1 + 2], fill=(12, 16, 30))
            if random.random() < floor_lit_bias:
                base = random.choices(palette, weights=weights, k=1)[0]
                k = random.uniform(0.72, 1.0)
                col = tuple(int(c * k) for c in base)
                d.rectangle([x0, y0, x1, y1], fill=col)
                # 百叶/隔断
                d.line([(x0, y0 + 11), (x1, y0 + 11)], fill=tuple(int(c * 0.55) for c in col), width=2)
                d.line([(x0 + 18, y0), (x0 + 18, y1)], fill=tuple(int(c * 0.62) for c in col), width=1)
                if random.random() < 0.4:
                    d.rectangle([x0 + 3, y0 + 3, x0 + 9, y0 + 9], fill=(250, 252, 255))
            else:
                d.rectangle([x0, y0, x1, y1], fill=(14, 20, 38))
                d.rectangle([x0 + 2, y0 + 2, x1 - 14, y0 + 5], fill=(26, 38, 66))
    # 暖色光晕
    glow = img.filter(ImageFilter.GaussianBlur(1.2))
    img = Image.blend(img, glow, 0.35)
    img.save(os.path.join(OUT, "windows.png"))


def make_roof():
    size = 512
    img = Image.new("RGB", (size, size), (18, 22, 34))
    px = img.load()
    for y in range(size):
        for x in range(size):
            base = 18 + 5 * ((y // 96) % 2) + random.randint(-4, 4)
            r = base
            g = base + 4 + random.randint(-3, 3)
            b = base + 14 + random.randint(-4, 5)
            px[x, y] = (max(0, r), max(0, g), max(0, b))
    d = ImageDraw.Draw(img)
    # 大块面板接缝
    for pos in (0, 256):
        d.line([(pos, 0), (pos, size - 1)], fill=(7, 9, 16), width=5)
        d.line([(0, pos), (size - 1, pos)], fill=(7, 9, 16), width=5)
        d.line([(pos + 5, 0), (pos + 5, size - 1)], fill=(34, 41, 62), width=1)
        d.line([(0, pos + 5), (size - 1, pos + 5)], fill=(34, 41, 62), width=1)
    # 细缝
    for pos in range(64, size, 128):
        d.line([(pos, 0), (pos, size - 1)], fill=(12, 15, 25), width=1)
        d.line([(0, pos), (size - 1, pos)], fill=(12, 15, 25), width=1)
    # 铆钉
    for bx in range(26, size, 128):
        for by in range(26, size, 128):
            d.ellipse([bx - 3, by - 3, bx + 3, by + 3], fill=(48, 57, 84))
            d.ellipse([bx - 1, by - 1, bx + 1, by + 1], fill=(9, 11, 18))
    # 水渍与反光
    for _ in range(16):
        x = random.randint(0, size - 1)
        y = random.randint(0, size - 1)
        w = random.randint(20, 90)
        h = random.randint(8, 30)
        col = random.choice([(24, 44, 66), (40, 26, 60), (26, 36, 48)])
        layer = Image.new("RGB", (w, h), col)
        mask = Image.new("L", (w, h), 0)
        md = ImageDraw.Draw(mask)
        md.ellipse([0, 0, w - 1, h - 1], fill=70)
        img.paste(layer, (x, y), mask)
    # 划痕
    for _ in range(30):
        x = random.randint(0, size)
        y = random.randint(0, size)
        ln = random.randint(10, 50)
        ang = random.choice([0, 45, 90, 135])
        dx = [ln, ln, 0, -ln][ang // 45]
        dy = [0, -ln, -ln, -ln][ang // 45]
        d.line([(x, y), (x + dx, y + dy)], fill=(11, 13, 22), width=1)
    img = img.filter(ImageFilter.GaussianBlur(0.4))
    img.save(os.path.join(OUT, "roof.png"))


def make_grate():
    size = 128
    img = Image.new("RGB", (size, size), (22, 26, 38))
    d = ImageDraw.Draw(img)
    for y in range(8, size, 16):
        d.line([(6, y), (size - 6, y)], fill=(5, 7, 12), width=5)
    for x in range(4, size, 32):
        d.line([(x, 4), (x, size - 4)], fill=(38, 45, 66), width=2)
    img.save(os.path.join(OUT, "grate.png"))


if __name__ == "__main__":
    make_windows()
    make_roof()
    make_grate()
    print("textures written to", OUT)
