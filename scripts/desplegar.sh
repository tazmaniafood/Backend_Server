#!/usr/bin/env bash
# =========================================================
#  Baja la web de GitHub (rama main) y la publica.
#  Uso: sudo bash scripts/desplegar.sh
#  Si la descarga falla o llega incompleta, lo publicado no se toca.
# =========================================================
set -euo pipefail
ORIGEN="${ORIGEN:-https://github.com/tazmaniafood}"
FUENTES="${FUENTES:-/srv/palfilo}"
WWW="${WWW:-/var/www}"

export GIT_TERMINAL_PROMPT=0   # que nunca se quede esperando un usuario
mkdir -p "$FUENTES" "$WWW"
exec 9>"$FUENTES/.candado"
flock -n 9 || { echo ">> Ya hay una publicación en curso"; exit 0; }

publicar() {   # publicar <repositorio> <carpeta en /var/www>
    local repo="$1" destino="$WWW/$2" copia="$FUENTES/$1" version

    if [ -d "$copia/.git" ]; then
        git -C "$copia" fetch -q --depth 1 origin main
        git -C "$copia" reset -q --hard FETCH_HEAD
        git -C "$copia" clean -qfd
    else
        rm -rf "$copia"
        git clone -q --depth 1 --branch main "$ORIGEN/$repo.git" "$copia"
    fi

    [ -s "$copia/index.html" ] || { echo "!! $repo llegó sin index.html: no se publica"; return 1; }

    version="$(git -C "$copia" rev-parse --short HEAD)"
    if [ "$(cat "$FUENTES/.$repo.publicado" 2>/dev/null || true)" = "$version" ] && [ -s "$destino/index.html" ]; then
        return 0
    fi

    mkdir -p "$destino"
    rsync -a --delete --delay-updates --chmod=D755,F644 --exclude='.git*' "$copia/" "$destino/"
    echo "$version" > "$FUENTES/.$repo.publicado"
    echo ">> $repo publicado ($version)"
}

# Uno no frena al otro: si falla la tienda, mantenimiento igual se actualiza.
# (Van en subprocesos sueltos: con "||" bash apagaría el set -e y un error pasaría callado.)
fallo=0
set +e
( set -e; publicar Frontend_consumidor consumidor );        [ $? -eq 0 ] || fallo=1
( set -e; publicar Frontend_admin admin );                 [ $? -eq 0 ] || fallo=1
( set -e; publicar Frontend_mantenimento mantenimiento );   [ $? -eq 0 ] || fallo=1
( set -e; publicar Frontend_linktree enlaces );            [ $? -eq 0 ] || fallo=1
exit "$fallo"
