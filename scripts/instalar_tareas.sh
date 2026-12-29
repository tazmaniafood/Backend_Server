#!/usr/bin/env bash
# =========================================================
#  Deja automáticas dos tareas (systemd):
#    palfilo-web     publica la web desde GitHub cada 5 minutos
#    palfilo-backup  copia de la base de datos cada noche a las 3 am
#  Uso: sudo bash scripts/instalar_tareas.sh   (repetir si cambian los scripts)
# =========================================================
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"

install -o root -g root -m 755 "$DIR/desplegar.sh" /usr/local/bin/palfilo-desplegar
install -o root -g root -m 755 "$DIR/backup.sh"    /usr/local/bin/palfilo-backup

cat > /etc/systemd/system/palfilo-web.service <<'U'
[Unit]
Description=Publica la web de Pa'l Filo desde GitHub
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/palfilo-desplegar
U
cat > /etc/systemd/system/palfilo-web.timer <<'U'
[Unit]
Description=Busca cambios de la web cada 5 minutos

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
U
cat > /etc/systemd/system/palfilo-backup.service <<'U'
[Unit]
Description=Backup de la base de datos de Pa'l Filo

[Service]
Type=oneshot
ExecStart=/usr/local/bin/palfilo-backup
U
cat > /etc/systemd/system/palfilo-backup.timer <<'U'
[Unit]
Description=Backup nocturno de la base de datos

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true

[Install]
WantedBy=timers.target
U

systemctl daemon-reload
systemctl start palfilo-web.service
systemctl enable --now palfilo-web.timer palfilo-backup.timer
systemctl list-timers 'palfilo-*' --no-pager
