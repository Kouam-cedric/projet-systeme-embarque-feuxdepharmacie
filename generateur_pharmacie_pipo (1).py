"""
Générateur d'animation - Enseigne "PHARMACIE DU PIPO" (matrice 16x16 = 4 x 8x8)
4 EPROM 27C64 : memoire_HG.bin, memoire_HD.bin, memoire_BG.bin, memoire_BD.bin

Adressage (identique à votre montage 74HC4040 + 74HC138) :
  A0..A2  = numéro de ligne (0..7)          -> balayage 74HC138
  A3..A11 = numéro de balayage complet      -> défilement des trames
  Le motif se répète toutes les 4096 adresses (12 bits du 74HC4040),
  donc le fichier 8 Ko contient 2 fois la même boucle (A12 sans effet).

Durée de l'animation : NB_TRAMES trames, chacune affichée MAINTIEN balayages.
"""
import math
import random

# ----------------------------- PARAMÈTRES -----------------------------
NOM = "PHARMACIE DU PIPO"
HORAIRES = "OUVERT 7J/7 8H-22H"      # <- à adapter aux vraies heures
NB_TRAMES = 256                      # 256 trames x 2 balayages x 8 lignes = 4096 adresses
MAINTIEN = 2                         # balayages complets par trame (vitesse globale)
TAILLE_EPROM = 8192                  # 27C64 = 8 Ko

# ------------------------------- POLICE 5x7 ---------------------------
FONTE = {
    " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "C": [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
    "D": ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    "E": ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    "G": [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
    "H": ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "I": [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "J": ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
    "L": ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
    "M": ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
    "N": ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
    "O": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "P": ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    "R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    "S": [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    "T": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    "U": ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "V": ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
    "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
    "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
    "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
    "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
    "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
    "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
    ":": [".....", "..#..", "..#..", ".....", "..#..", "..#..", "....."],
}


# ----------------------------- OUTILS GRILLE --------------------------
def vide():
    return [[0] * 16 for _ in range(16)]


def plein():
    return [[1] * 16 for _ in range(16)]


def inverse(g):
    return [[1 - v for v in ligne] for ligne in g]


def croix():
    """Grande croix de pharmacie : bras de 4 pixels, de bord à bord."""
    g = vide()
    for y in range(16):
        for x in range(16):
            if 6 <= x <= 9 or 6 <= y <= 9:
                g[y][x] = 1
    return g


def parcourir(sommets):
    """Liste ordonnée des pixels le long d'un polygone à côtés horizontaux/verticaux."""
    pts = []
    for i, (x0, y0) in enumerate(sommets):
        x1, y1 = sommets[(i + 1) % len(sommets)]
        n = max(abs(x1 - x0), abs(y1 - y0))
        dx = (x1 > x0) - (x1 < x0)
        dy = (y1 > y0) - (y1 < y0)
        for k in range(n):
            pts.append((x0 + dx * k, y0 + dy * k))
    return pts


def chemin_anneau():
    """Anneau de 60 pixels autour de la croix, séparé d'elle par 1 pixel noir."""
    return parcourir([(4, 0), (11, 0), (11, 4), (15, 4), (15, 11), (11, 11),
                      (11, 15), (4, 15), (4, 11), (0, 11), (0, 4), (4, 4)])


def croix_serpent():
    """Croix centrale (bras de 4 px, de 2 à 13) entourée par l'anneau des serpents."""
    g = vide()
    for y in range(2, 14):
        for x in range(2, 14):
            if 6 <= x <= 9 or 6 <= y <= 9:
                g[y][x] = 1
    return g


ANNEAU = chemin_anneau()
VITESSE_SERPENT = 1        # pixels par trame (1 = bien lisible, 2 = rapide)
CROIX = croix()


def texte_colonnes(s):
    """Texte -> liste de colonnes (7 bits chacune), 1 colonne vide entre lettres."""
    cols = []
    for idx, c in enumerate(s):
        glyphe = FONTE[c]
        for cx in range(5):
            cols.append([1 if glyphe[r][cx] == "#" else 0 for r in range(7)])
        if idx != len(s) - 1:
            cols.append([0] * 7)
    return cols


# ------------------------------- SCÈNES -------------------------------
def scene_intro():
    """32 trames : flash, damier, ondes concentriques, éclosion de la croix."""
    trames = []
    for t in range(8):                       # 1) stroboscope plein / noir
        trames.append(plein() if t % 2 == 0 else vide())
    for t in range(8):                       # 2) damier qui s'inverse
        trames.append([[(x + y + t) & 1 for x in range(16)] for y in range(16)])
    for t in range(8):                       # 3) carrés concentriques sortants
        g = vide()
        for y in range(16):
            for x in range(16):
                d = int(max(abs(x - 7.5), abs(y - 7.5)))
                if (d - t) % 3 == 0:
                    g[y][x] = 1
        trames.append(g)
    for t in range(8):                       # 4) la croix pousse depuis le centre
        g = vide()
        hw = 0.5 if t < 4 else 1.5
        longueur = 1.5 + t
        for y in range(16):
            for x in range(16):
                dx, dy = abs(x - 7.5), abs(y - 7.5)
                if (dx <= hw and dy <= longueur) or (dy <= hw and dx <= longueur):
                    g[y][x] = 1
        trames.append(g)
    return trames


def scene_serpents():
    """Croix fixe + 2 serpents (caducée) qui courent sur l'anneau qui l'entoure."""
    n = len(ANNEAU)
    nb = n // VITESSE_SERPENT              # boucle parfaite : le serpent revient à son point de départ
    base = croix_serpent()
    trames = []
    for t in range(nb):
        g = [ligne[:] for ligne in base]
        if t % 16 == 15:                   # petit clignotement de la croix
            g = vide()
        for tete in (t * VITESSE_SERPENT, t * VITESSE_SERPENT + n // 2):
            for i in range(16):            # corps de 16 pixels, queue en pointillé
                if i >= 10 and i % 2:
                    continue
                x, y = ANNEAU[(tete - i) % n]
                g[y][x] = 1
            x, y = ANNEAU[(tete + 1) % n]  # la langue qui frétille devant la tête
            g[y][x] = 1 if t % 2 == 0 else 0
        trames.append(g)
    return trames


def scene_defilement(texte, vitesse, haut_bas="marche"):
    """Texte qui défile de droite à gauche, bordures en marche."""
    cols = texte_colonnes(texte)
    largeur = len(cols)
    nb = math.ceil((16 + largeur) / vitesse)
    trames = []
    for t in range(nb):
        g = vide()
        decalage = 16 - vitesse * t
        for x in range(16):
            c = x - decalage
            if 0 <= c < largeur:
                for r in range(7):
                    g[4 + r][x] = cols[c][r]
        for x in range(16):                  # bordures animées en sens opposés
            if (x + t) % 4 < 2:
                g[1][x] = 1
            if (x - t) % 4 < 2:
                g[14][x] = 1
        trames.append(g)
    return trames


def scene_finale(n):
    """Finale de n trames : strobe positif/négatif, radar, dissolution."""
    a = n // 3
    b = a
    c = n - a - b
    trames = []
    for t in range(a):                       # strobe croix / négatif
        trames.append(CROIX if t % 2 == 0 else inverse(CROIX))
    for t in range(b):                       # faisceau radar qui tourne dans la croix
        g = vide()
        angle_faisceau = 2 * (2 * math.pi) * t / b
        for y in range(16):
            for x in range(16):
                if not CROIX[y][x]:
                    continue
                ang = math.atan2(y - 7.5, x - 7.5)
                ecart = (ang - angle_faisceau + math.pi) % (2 * math.pi) - math.pi
                if -1.2 <= ecart <= 0.2 or (6 <= x <= 9 and 6 <= y <= 9):
                    g[y][x] = 1
        trames.append(g)
    rnd = random.Random(42)
    alea = [[rnd.random() for _ in range(16)] for _ in range(16)]
    for t in range(c):                       # dissolution -> noir avant le flash
        seuil = (t + 1) / c
        trames.append([[1 if CROIX[y][x] and alea[y][x] >= seuil else 0
                        for x in range(16)] for y in range(16)])
    return trames


def construire_animation():
    for vitesse in (2, 3, 4):
        debut = scene_intro()
        serpents = scene_serpents()
        nom = scene_defilement(NOM, vitesse)
        horaires = scene_defilement(HORAIRES, vitesse)
        reste = NB_TRAMES - (len(debut) + len(serpents) + len(nom) + len(horaires))
        if reste >= 15:
            return debut + serpents + nom + horaires + scene_finale(reste)
    raise ValueError("Textes trop longs pour NB_TRAMES : raccourcissez-les ou augmentez NB_TRAMES.")


# --------------------------- ÉCRITURE DES .BIN ------------------------
def extraire_octets_quadrant(g16, quadrant, actif_haut=True):
    x0 = 8 if quadrant.endswith("D") else 0
    y0 = 8 if quadrant.startswith("B") else 0
    octets = []
    for dy in range(8):
        val = 0
        for dx in range(8):
            if g16[y0 + dy][x0 + dx]:
                val |= (1 << dx)
        if not actif_haut:
            val = ~val & 0xFF
        octets.append(val)
    return octets


def generer_tous_les_bin(actif_haut=True):
    trames = construire_animation()
    assert len(trames) == NB_TRAMES, len(trames)
    for q in ("HG", "HD", "BG", "BD"):
        octets_trames = [extraire_octets_quadrant(g, q, actif_haut) for g in trames]
        buf = bytearray(TAILLE_EPROM)
        for addr in range(TAILLE_EPROM):
            ligne = addr & 0x07
            idx = ((addr >> 3) // MAINTIEN) % NB_TRAMES
            buf[addr] = octets_trames[idx][ligne]
        nom = f"memoire_{q}.bin"
        with open(nom, "wb") as f:
            f.write(buf)
        print(f"{nom} généré ({TAILLE_EPROM} octets).")
    return trames


# ------------------------------- APERÇU -------------------------------
def apercu_depuis_bin(actif_haut=True, fichier="apercu_pharmacie_pipo.gif"):
    """Relit les 4 .bin (comme le ferait le matériel) et crée un GIF d'aperçu."""
    from PIL import Image, ImageDraw
    mem = {q: open(f"memoire_{q}.bin", "rb").read() for q in ("HG", "HD", "BG", "BD")}
    images = []
    pas = 14
    for k in range(NB_TRAMES):
        img = Image.new("RGB", (16 * pas, 16 * pas), (8, 14, 10))
        d = ImageDraw.Draw(img)
        for q, (ox, oy) in {"HG": (0, 0), "HD": (8, 0), "BG": (0, 8), "BD": (8, 8)}.items():
            for dy in range(8):
                octet = mem[q][(k * MAINTIEN) * 8 + dy]
                if not actif_haut:
                    octet = ~octet & 0xFF
                for dx in range(8):
                    on = (octet >> dx) & 1
                    cx, cy = (ox + dx) * pas, (oy + dy) * pas
                    couleur = (60, 255, 110) if on else (14, 40, 22)
                    d.ellipse((cx + 2, cy + 2, cx + pas - 3, cy + pas - 3), fill=couleur)
        images.append(img)
    images[0].save(fichier, save_all=True, append_images=images[1:], duration=70, loop=0)
    print(f"{fichier} généré.")
    return images


if __name__ == "__main__":
    # actif_haut=False si vos LEDs / lignes / colonnes sont actives à l'état bas
    generer_tous_les_bin(actif_haut=True)
    try:
        apercu_depuis_bin(actif_haut=True)
    except ImportError:
        print("Pillow absent : aperçu GIF ignoré (pip install pillow).")
