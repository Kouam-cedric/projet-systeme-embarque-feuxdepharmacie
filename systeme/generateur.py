import math


def construire_grande_croix_16x16(pulsation: float = 0.0) -> list[list[int]]:
    """Retourne une grille 16x16 [y][x] (0 ou 1) pour une grande croix de pharmacie."""
    grille = [[0] * 16 for _ in range(16)]
    epaisseur_ext = 3 if math.sin(pulsation) >= 0 else 2

    for y in range(16):
        for x in range(16):
            # Bras horizontal et bras vertical centrés autour de (7.5, 7.5)
            bras_h = (8 - epaisseur_ext) <= y <= (7 + epaisseur_ext) and 1 <= x <= 14
            bras_v = (8 - epaisseur_ext) <= x <= (7 + epaisseur_ext) and 1 <= y <= 14
            # Coeur renforcé de la croix
            coeur = 6 <= x <= 9 and 6 <= y <= 9
            if bras_h or bras_v or coeur:
                grille[y][x] = 1

    return grille


def trame_16x16(phase: float, longueur_serpent: int = 14) -> list[list[int]]:
    """Génère une trame 16x16 avec la croix de pharmacie et un serpent ondulant."""
    grille = construire_grande_croix_16x16(pulsation=phase * 1.5)

    # Trajectoire continue qui ondule autour de la grande croix sur tout le 16x16
    for i in range(longueur_serpent):
        t = phase - i * 0.24
        x = int(round(7.5 + 6.4 * math.cos(t)))
        y = int(round(7.5 + 6.4 * math.sin(t) * math.cos(0.5 * t)))

        if 0 <= x < 16 and 0 <= y < 16:
            grille[y][x] = 1
            # Tête du serpent légèrement plus large pour bien la distinguer
            if i == 0:
                for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < 16 and 0 <= ny < 16:
                        grille[ny][nx] = 1

    return grille


def extraire_octets_quadrant(
    grille_16x16: list[list[int]],
    quadrant: str,
    actif_haut: bool = True,
) -> list[int]:
    """Extrait les 8 octets d'une sous-matrice 8x8 (HG, HD, BG, BD)."""
    x0 = 8 if quadrant.endswith("D") else 0
    y0 = 8 if quadrant.startswith("B") else 0

    octets = []
    for dy in range(8):
        val = 0
        for dx in range(8):
            bit = grille_16x16[y0 + dy][x0 + dx]
            if bit:
                val |= (1 << dx)
        if not actif_haut:
            val = ~val & 0xFF
        octets.append(val)
    return octets


def generer_tous_les_bin(actif_haut: bool = True, pas_vitesse: int = 3) -> None:
    taille = 8192  # 27C64 : 8 Ko
    nb_trames = 64
    quadrants = ["HG", "HD", "BG", "BD"]

    # Pré-calcule toutes les trames pour les 4 quadrants
    trames_par_quadrant = {q: [] for q in quadrants}
    for k in range(nb_trames):
        phase = (2.0 * math.pi * k) / nb_trames
        g16 = trame_16x16(phase, longueur_serpent=14)
        for q in quadrants:
            trames_par_quadrant[q].append(extraire_octets_quadrant(g16, q, actif_haut=actif_haut))

    for q in quadrants:
        buf = bytearray(taille)
        trames = trames_par_quadrant[q]
        for addr in range(taille):
            ligne = addr & 0x07
            idx_trame = ((addr >> 3) >> pas_vitesse) % nb_trames
            buf[addr] = trames[idx_trame][ligne]

        nom_fichier = f"memoire_{q}.bin"
        with open(nom_fichier, "wb") as f:
            f.write(buf)
        print(f"{nom_fichier} généré (8192 octets).")


if __name__ == "__main__":
    # Passez actif_haut=False si vos LEDs / lignes / colonnes sont actives à l'état bas (0)
    generer_tous_les_bin(actif_haut=True, pas_vitesse=3)
