"""Carte d'ombre d'une illustration de scène (pour scene.js).

Usage : python3 tools/build_shade_map.py assets/scenes/marche_fer.webp
Affiche une chaîne base64 (112 × 63 octets) : 0 = sol au soleil, 255 = sol à l'ombre.
scene.js l'utilise pour assombrir les véhicules et piétons qui passent dans l'ombre
des bâtiments. Valable seulement sur la chaussée (là où circulent les sprites).
"""
import base64, sys
import numpy as np
from PIL import Image, ImageFilter

GW, GH = 112, 63
SUN = 178.0  # luminance typique de la chaussée au soleil

im = Image.open(sys.argv[1]).convert('L').resize((GW, GH), Image.BOX).filter(ImageFilter.MedianFilter(3))
a = np.asarray(im).astype(float)
shade = np.clip((SUN - a) / SUN * 1.5, 0, 1)
print(base64.b64encode((shade * 255).round().astype(np.uint8).tobytes()).decode())
