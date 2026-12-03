from pathlib import Path
from PIL import Image
import cairosvg
import io

root = Path("android/app/src/main/res")
svg = Path("public/brand/portada.svg")
if not svg.exists():
    svg = Path("dist/brand/portada.svg")
if not svg.exists():
    raise SystemExit("No se encontró la portada oficial")

source = svg.read_bytes()
targets = list(root.rglob("splash.png"))
if not targets:
    raise SystemExit("No se encontraron splash.png generados por Capacitor")

for target in targets:
    with Image.open(target) as old:
        width, height = old.size
    landscape = "land" in target.parent.name.lower() or width > height
    if landscape:
        scale = min(width / 900, height / 1350)
        poster_w, poster_h = max(1, round(900 * scale)), max(1, round(1350 * scale))
        png = cairosvg.svg2png(bytestring=source, output_width=poster_w, output_height=poster_h)
        poster = Image.open(io.BytesIO(png)).convert("RGB")
        canvas = Image.new("RGB", (width, height), "#EAF4FF")
        canvas.paste(poster, ((width-poster_w)//2, (height-poster_h)//2))
    else:
        png = cairosvg.svg2png(bytestring=source, output_width=width, output_height=height)
        canvas = Image.open(io.BytesIO(png)).convert("RGB")
    canvas.save(target, format="PNG", optimize=True)
    print(f"Portada oficial aplicada: {target} ({width}x{height})")

portrait = next((p for p in targets if "port" in p.parent.name.lower()), None)
if portrait is None:
    raise SystemExit("No existe splash vertical")
with Image.open(portrait) as im:
    if len(im.convert("RGB").resize((30,30)).getcolors(900) or []) < 20:
        raise SystemExit("La portada no se generó correctamente")
print("OK: portada oficial aplicada a todos los splash nativos.")
