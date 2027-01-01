#!/usr/bin/env bash
# =========================================================
#  Guarda en backend/.env la clave de la IA del chat y la de Stripe.
#  Uso: sudo bash scripts/poner_claves.sh
#       sudo bash scripts/poner_claves.sh --real    (acepta la clave de Stripe que cobra de verdad)
#  La clave se pega oculta: no queda en pantalla, ni en el historial, ni en GitHub.
#  Enter sin escribir nada = esa no se toca. Se puede repetir para cambiar una clave.
# =========================================================
set -euo pipefail
set +x   # que nunca se impriman las claves, aunque se llame con bash -x
DIR="$(cd "$(dirname "$0")/.." && pwd)"; ENV="${ENV_ARCHIVO:-$DIR/backend/.env}"; REAL="${1:-}"
[ "$(id -u)" -eq 0 ] || { echo "!! Ejecútalo con sudo"; exit 1; }
[ -f "$ENV" ] || { echo "!! No existe backend/.env"; exit 1; }
[ -t 0 ] || [ -n "${PRUEBA:-}" ] || { echo "!! Ábrelo en una terminal: las claves las escribe una persona"; exit 1; }

tiene() { grep -qE "^$1=.+" "$ENV" && echo "ya hay una" || echo "falta"; }

# pedir <texto>: deja la clave en $CLAVE, sin espacios ni saltos pegados por error
pedir() {
    read -rsp "$1: " CLAVE || true; echo
    CLAVE="$(printf '%s' "$CLAVE" | tr -d '[:space:]')"
    [ -z "$CLAVE" ] || [[ "$CLAVE" =~ ^[A-Za-z0-9._-]{20,300}$ ]] || { echo "!! Eso no parece una clave completa. No se cambió nada."; exit 1; }
}

# poner <NOMBRE> <valor> [<NOMBRE> <valor>]: cambia solo esas líneas, conserva dueño y queda cerrado a los demás
poner() {
    local nuevo="$ENV.nuevo" patron="^($1${3:+|$3})="
    trap 'rm -f "$ENV.nuevo"' EXIT
    cp -p "$ENV" "$nuevo"; chmod 600 "$nuevo"
    { grep -vE "$patron" "$ENV" || true; printf '%s=%s\n' "$1" "$2"; [ -z "${3:-}" ] || printf '%s=%s\n' "$3" "$4"; } > "$nuevo"
    mv -f "$nuevo" "$ENV"
}

# probar <dirección> <línea de configuración de curl>: la clave va por la entrada, no se ve en la lista de procesos
probar() {
    local r; r="$(printf '%s\n' "$2" | curl -sS -o /dev/null -w '%{http_code}' --max-time 15 -K - "$1" 2>/dev/null)" || r=000
    case "$r" in
        200|403) echo ">> La clave funciona" ;;
        400|401) echo "!! La rechazaron: está incompleta o la borraron. No se guardó."; exit 1 ;;
        *)       echo ">> No se pudo comprobar ahora (respuesta $r), pero se guarda" ;;
    esac
}

echo "Las claves no se ven al pegarlas. Pega y oprime Enter. Para saltar una, solo Enter."; echo
CAMBIO=

pedir "1. Clave de la IA ($(tiene IA_CLAVE))"
if [ -n "$CLAVE" ]; then
    case "$CLAVE" in
        sk-ant-*)  P=claude; echo ">> Es de Claude";  probar https://api.anthropic.com/v1/models "$(printf 'header = "x-api-key: %s"\nheader = "anthropic-version: 2023-06-01"' "$CLAVE")" ;;
        sk_*|rk_*|pk_*|whsec_*) echo "!! Esa es de Stripe, va en la siguiente. No se guardó."; exit 1 ;;
        sk-*)      P=openai; echo ">> Es de OpenAI"; probar https://api.openai.com/v1/models "header = \"Authorization: Bearer $CLAVE\"" ;;
        AIza*)     P=gemini; echo ">> Es de Google Gemini"; probar https://generativelanguage.googleapis.com/v1beta/models "header = \"x-goog-api-key: $CLAVE\"" ;;
        *)         echo "!! No reconozco de qué empresa es (Claude, OpenAI o Gemini). No se guardó."; exit 1 ;;
    esac
    poner IA_PROVEEDOR "$P" IA_CLAVE "$CLAVE"; echo ">> Guardada"; CAMBIO=1
fi
CLAVE=; echo

pedir "2. Clave secreta de Stripe, la que empieza por sk_test_ ($(tiene STRIPE_SECRETA))"
if [ -n "$CLAVE" ]; then
    case "$CLAVE" in
        pk_*)              echo "!! Esa es la publicable. Se necesita la secreta (sk_test_). No se guardó."; exit 1 ;;
        sk_live_*|rk_live_*) [ "$REAL" = --real ] || { echo "!! Esa cobra de verdad. Primero se prueba con sk_test_. No se guardó."; exit 1; } ;;
        sk_test_*|rk_test_*) ;;
        *)                 echo "!! No parece de Stripe. No se guardó."; exit 1 ;;
    esac
    probar https://api.stripe.com/v1/balance "user = \"$CLAVE:\""
    poner STRIPE_SECRETA "$CLAVE"; echo ">> Guardada"; CAMBIO=1
fi
CLAVE=; echo

echo "Así quedó:"; echo "   IA:     $(tiene IA_CLAVE)"; echo "   Stripe: $(tiene STRIPE_SECRETA)"
[ -z "$CAMBIO" ] || echo ">> Listo. Ya puedes cerrar esta ventana."
