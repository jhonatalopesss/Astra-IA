"""Gera os arquivos-fonte do ícone e da splash (rodar só se quiser redesenhar)."""
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import math, os
BG=(7,6,10); P=(139,92,246)
def star(size, scale, color=(255,255,255,255)):
    s=size*4; im=Image.new("RGBA",(s,s),(0,0,0,0)); d=ImageDraw.Draw(im)
    cx=cy=s/2; R=s*scale/2; r=R*0.2; pts=[]
    for i in range(8):
        a=math.pi/4*i-math.pi/2; rad=R if i%2==0 else r
        pts.append((cx+rad*math.cos(a), cy+rad*math.sin(a)))
    d.polygon(pts,fill=color)
    return im.resize((size,size),Image.LANCZOS)
def glow(size):
    im=Image.new("RGB",(size,size),BG)
    g=Image.new("RGBA",(size,size),(0,0,0,0)); d=ImageDraw.Draw(g)
    d.ellipse([size*.22,size*.22,size*.78,size*.78],fill=P+(150,))
    g=g.filter(ImageFilter.GaussianBlur(size*.14))
    im.paste(g,(0,0),g); return im
def save(im,name): im.save(f"assets/{name}.png"); print(name)
os.makedirs("assets",exist_ok=True)
# ícone completo
ic=glow(1024).convert("RGBA"); ic.alpha_composite(star(1024,.56)); save(ic.convert("RGB"),"icon-only")
# ícone adaptativo (Android): frente transparente na zona segura + fundo
save(star(1024,.42),"icon-foreground"); save(glow(1024),"icon-background")
# splash
for name in ("splash","splash-dark"):
    sp=glow(2732).convert("RGBA"); sp.alpha_composite(star(2732,.16).transpose(Image.FLIP_TOP_BOTTOM).transpose(Image.FLIP_TOP_BOTTOM),(0,-120))
    d=ImageDraw.Draw(sp)
    for f in ("/usr/share/fonts/opentype/inter/Inter-Bold.otf","/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if os.path.exists(f): font=ImageFont.truetype(f,150); break
    txt="A S T R A   A I"; w=d.textlength(txt,font=font)
    d.text(((2732-w)/2,1560),txt,font=font,fill=(255,255,255,255))
    save(sp.convert("RGB"),name)
