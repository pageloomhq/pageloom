# Makes the image corpus for the cleaning pipeline tests (adr/0142). Run: python3 scripts/make-asset-corpus.py
# Needs Pillow. The files are small and committed; run again only to change them.
import io, struct, zlib
from pathlib import Path
from PIL import Image

out = Path(__file__).resolve().parent.parent / 'test-files' / 'assets'
out.mkdir(parents=True, exist_ok=True)

def gradient(w, h, mode='RGB'):
    img = Image.new('RGB', (w, h))
    img.putdata([(x * 255 // w, y * 255 // h, 128) for y in range(h) for x in range(w)])
    return img.convert(mode)

# A photo stored on its side with EXIF orientation 6 (turn 90° clockwise) and a GPS position.
photo = gradient(40, 20)
exif = Image.Exif()
exif[0x0112] = 6
exif[0x010F] = 'TestCam'
gps = {1: 'N', 2: (12.0, 34.0, 56.0), 3: 'E', 4: (76.0, 54.0, 32.0)}
exif[0x8825] = gps
photo.save(out / 'rotated-gps.jpg', quality=90, exif=exif.tobytes())
gradient(64, 48).save(out / 'progressive.jpg', quality=85, progressive=True)
gradient(32, 32, 'CMYK').save(out / 'cmyk.jpg', quality=90)
plain = gradient(30, 20)
plain.info['comment'] = b'secret comment'
plain.save(out / 'plain.jpg', quality=90, comment=b'secret comment')

# PNGs: 16-bit grey, palette, interlaced, with transparency, with a text chunk.
Image.new('I;16', (20, 10), 40000).save(out / 'grey16.png')
gradient(24, 24).convert('P', palette=Image.ADAPTIVE, colors=16).save(out / 'palette.png')
gradient(33, 17).save(out / 'interlaced.png', interlace=1)
rgba = gradient(20, 20, 'RGBA')
rgba.putalpha(Image.new('L', (20, 20), 100))
rgba.save(out / 'transparent.png')
from PIL import PngImagePlugin
meta = PngImagePlugin.PngInfo()
meta.add_text('Author', 'someone@example.com')
gradient(10, 10).save(out / 'text.png', pnginfo=meta)

# A decompression bomb: 30,000 by 30,000 pixels (900 megapixels) claimed in a tiny file.
def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
ihdr = struct.pack('>IIBBBBB', 30000, 30000, 8, 0, 0, 0, 0)
row = b'\0' + b'\0' * 30000
raw = zlib.compress(row * 64, 9)
(out / 'bomb.png').write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', raw) + chunk(b'IEND', b''))

# Not images, or damaged.
(out / 'page.html').write_text('<!doctype html><html><body>hello</body></html>')
(out / 'drawing.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>')
good = (out / 'progressive.jpg').read_bytes()
(out / 'truncated.jpg').write_bytes(good[: len(good) // 3])
