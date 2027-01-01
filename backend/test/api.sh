#!/usr/bin/env bash
# Prueba completa contra una base de datos temporal. No toca la real.
#   Uso: bash backend/test/api.sh     (necesita PostgreSQL instalado y ejecutarse como root)
set -euo pipefail
DIR="$(cd "$(dirname "$0")/../.." && pwd)"; BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"; T="$(mktemp -d)"; chown postgres "$T"; chmod 755 "$T"
trap 'kill ${API:-} ${FALSOS:-} 2>/dev/null || true; su postgres -c "$BIN/pg_ctl -D $T/d stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$T"' EXIT
su postgres -c "$BIN/initdb -D $T/d -A trust >/dev/null && $BIN/pg_ctl -D $T/d -o '-p 5499 -k $T' -w start >/dev/null"
S() { PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5499 "$@" >/dev/null; }
S -U postgres -c "CREATE ROLE tazmania LOGIN SUPERUSER" ; S -U postgres -c "CREATE DATABASE tazmania_db OWNER tazmania"; S -U postgres -c "CREATE ROLE taz_app LOGIN"
for f in "$DIR"/database/schema/*.sql; do S -U tazmania -d tazmania_db -f "$f"; done
S -U tazmania -d tazmania_db -c "GRANT SELECT ON usuarios TO taz_app"
S -U tazmania -d tazmania_db -c "INSERT INTO pedidos (orden,nombre,celular,monto_total,medio_pago) VALUES ('1 pizza','Viejo','4085550100',10,'efectivo')"
M="$DIR/database/migraciones/004_pedidos_al_panel.sql"; S -U tazmania -d tazmania_db -f "$M"; S -U tazmania -d tazmania_db -f "$M"
A="$DIR/database/migraciones/005_avisos.sql"; S -U tazmania -d tazmania_db -f "$A"; S -U tazmania -d tazmania_db -f "$A"
for C in 006_chat_y_pagos 006_chat_y_pagos 007_sesiones 007_sesiones; do S -U tazmania -d tazmania_db -f "$DIR/database/migraciones/$C.sql"; done
S -U tazmania -d tazmania_db -v clave_admin='clave de prueba' -f "$DIR/database/datos/usuarios_iniciales.sql"
cd "$DIR/backend"; export PUSH_LOG="$T/push.txt"; touch "$PUSH_LOG"
export $(node -e 'const k=require("web-push").generateVAPIDKeys();console.log(`VAPID_PUBLICA=${k.publicKey} VAPID_PRIVADA=${k.privateKey}`)')
# Los precios salen de la tienda: se usa la copia que esté al lado de este repositorio
export TIENDA_DIR="${TIENDA_DIR:-$DIR/../Frontend_consumidor}" IA_PROVEEDOR=gemini IA_CLAVE=AIza-falsa-para-pruebas IA_API=http://127.0.0.1:3998 STRIPE_API=http://127.0.0.1:3998 STRIPE_SECRETA=sk_test_falsa STRIPE_CADA_MS=300
node test/falsos.mjs & FALSOS=$!
arranca() { PORT=3999 DATABASE_URL=postgresql://taz_app@127.0.0.1:5499/tazmania_db node -r ./test/push-falso.cjs src/index.js & API=$!; sleep 1.5; }
export PRUEBA_DB=postgresql://tazmania@127.0.0.1:5499/tazmania_db
arranca; node test/api.mjs
kill $API; wait $API || true; arranca; node test/ia.mjs   # de nuevo, para que los frenos por visitante empiecen en cero
