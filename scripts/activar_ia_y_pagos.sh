#!/usr/bin/env bash
# =========================================================
#  Prepara el chat con IA, el pago con tarjeta y las sesiones del panel: crea las tablas
#  y revisa que todo esté puesto.
#  Uso: sudo bash scripts/activar_ia_y_pagos.sh      (y después: pm2 restart taz-api)
#  Se puede repetir. Nunca muestra las claves: solo dice si están.
# =========================================================
set -euo pipefail
set +x
BASE="${BASE:-tazmania_db}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"; ENV="$DIR/backend/.env"
[ "$(id -u)" -eq 0 ] || { echo "!! Ejecútalo con sudo"; exit 1; }
[ -f "$ENV" ] || { echo "!! No existe backend/.env"; exit 1; }

{ echo 'SET ROLE tazmania;'; cat "$DIR/database/migraciones/006_chat_y_pagos.sql" "$DIR/database/migraciones/007_sesiones.sql"; } | runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 -d "$BASE"

mirar() { if grep -qE "$2" "$ENV"; then echo ">> $1: sí"; else echo "!! $1: NO"; fi; }
mirar "Clave de la IA"                     '^IA_CLAVE=.+'
mirar "La IA es Gemini"                    '^IA_PROVEEDOR=gemini$'
mirar "Clave de Stripe"                    '^STRIPE_SECRETA=.+'
mirar "Stripe en modo de prueba"           '^STRIPE_SECRETA=(sk|rk)_test_'
TIENDA="$(sed -n 's/^TIENDA_DIR=//p' "$ENV" | tail -1)"; TIENDA="${TIENDA:-/var/www/consumidor}"
DUENO="$(stat -c %U "$DIR/backend")"
if runuser -u "$DUENO" -- test -r "$TIENDA/Pages/pizza.html"; then echo ">> El servidor puede leer el menú de la tienda: sí"; else echo "!! El servidor NO puede leer $TIENDA/Pages/pizza.html"; fi
echo ">> Falta reiniciar la API: pm2 restart taz-api"
