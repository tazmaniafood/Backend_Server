#!/usr/bin/env bash
# =========================================================
#  Activa las notificaciones al celular del panel:
#    1. crea la tabla avisos   2. instala web-push   3. pone las llaves en backend/.env
#  Uso: sudo bash scripts/activar_avisos.sh      (y después reiniciar la API con pm2)
#  Se puede repetir: no cambia las llaves si ya existen. Nunca las muestra.
# =========================================================
set -euo pipefail
BASE="${BASE:-tazmania_db}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"; ENV="$DIR/backend/.env"
[ "$(id -u)" -eq 0 ] || { echo "!! Ejecútalo con sudo"; exit 1; }
[ -f "$ENV" ] || { echo "!! No existe backend/.env"; exit 1; }

# La tabla queda a nombre de tazmania, como las demás
{ echo 'SET ROLE tazmania;'; cat "$DIR/database/migraciones/005_avisos.sql"; } | runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 -d "$BASE"

# npm corre como el dueño de la carpeta, para no dejar archivos de root
DUENO="$(stat -c %U "$DIR/backend")"
if [ "$DUENO" = root ]; then (cd "$DIR/backend" && npm ci --omit=dev --no-audit --no-fund); else runuser -u "$DUENO" -- bash -c 'cd "$1" && npm ci --omit=dev --no-audit --no-fund' _ "$DIR/backend"; fi

if grep -qE '^VAPID_PUBLICA=.+' "$ENV" && grep -qE '^VAPID_PRIVADA=.+' "$ENV"; then
    echo ">> Las llaves ya estaban: no se cambian"
else
    LLAVES="$(cd "$DIR/backend" && node -e 'const k=require("web-push").generateVAPIDKeys();console.log(`VAPID_PUBLICA=${k.publicKey}\nVAPID_PRIVADA=${k.privateKey}`)')"
    cp -p "$ENV" "$ENV.antes"                       # conserva dueño y permisos
    { grep -vE '^VAPID_(PUBLICA|PRIVADA)=' "$ENV.antes" || true; printf '\n%s\n' "$LLAVES"; } > "$ENV"
    rm -f "$ENV.antes"; echo ">> Llaves creadas en backend/.env"
fi
echo ">> Falta reiniciar la API: pm2 restart taz-api"
