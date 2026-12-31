#!/usr/bin/env bash
# =========================================================
#  Crea el usuario del panel (admin.palfilo.com) o le cambia la contraseña.
#  Uso: sudo bash scripts/clave_admin.sh
#  La contraseña se escribe oculta: no queda en pantalla, ni en el historial,
#  ni en ningún archivo. En la base se guarda encriptada (bcrypt).
# =========================================================
set -euo pipefail
BASE="${BASE:-tazmania_db}"
[ "$(id -u)" -eq 0 ] || { echo "!! Ejecútalo con sudo"; exit 1; }

read -rp "Usuario [admin]: " USUARIO
USUARIO="$(printf '%s' "${USUARIO:-admin}" | tr '[:upper:]' '[:lower:]')"
[[ "$USUARIO" =~ ^[a-z0-9._-]{3,50}$ ]] || { echo "!! El usuario lleva de 3 a 50 letras sin tilde, números, punto o guion"; exit 1; }

read -rsp "Contraseña (no se ve al escribir): " CLAVE; echo
# bcrypt solo mira los primeros 72 bytes: más larga daría una falsa seguridad
[ "${#CLAVE}" -ge 12 ] || { echo "!! Mínimo 12 caracteres. No se cambió nada."; exit 1; }
[ "$(printf '%s' "$CLAVE" | wc -c)" -le 72 ] || { echo "!! Máximo 72 caracteres. No se cambió nada."; exit 1; }
read -rsp "Repítela: " OTRA; echo
[ "$CLAVE" = "$OTRA" ] || { echo "!! No coinciden. No se cambió nada."; exit 1; }

export USUARIO CLAVE
runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" <<'SQL'
\getenv usuario USUARIO
\getenv clave CLAVE
INSERT INTO usuarios (usuario, contrasena_hash, tipo_usuario)
VALUES (:'usuario', crypt(:'clave', gen_salt('bf', 12)), 'admin')
ON CONFLICT (usuario) DO UPDATE
    SET contrasena_hash = EXCLUDED.contrasena_hash,
        tipo_usuario    = EXCLUDED.tipo_usuario;
\echo '>> Listo. Usuarios que pueden entrar al panel:'
\pset tuples_only on
SELECT usuario FROM usuarios WHERE tipo_usuario <> 'cliente' ORDER BY usuario;
SQL
