# Server-TAZ

Servidor de Tazmania: Ubuntu + Nginx + PostgreSQL + Node.js + Certbot.

## Estructura

```
server-taz/
├── backend/                         # API en Node.js (Express)
│   ├── src/
│   │   ├── index.js                 # Arranque del servidor
│   │   └── db/pool.js               # Pool de conexiones a PostgreSQL
│   ├── package.json
│   └── .env.example
├── database/
│   ├── crear_db.sql                 # Usuario y base de datos
│   ├── datos/
│   │   └── usuarios_iniciales.sql   # Usuario admin
│   ├── roles/
│   │   └── usuario_app.sql          # Usuario taz_app (permisos mínimos) para el backend
│   ├── schema/                      # Tablas (instalación nueva, en orden)
│   │   ├── 01_funciones.sql
│   │   ├── 02_usuarios.sql
│   │   └── 03_pedidos.sql
│   └── migraciones/                 # Cambios sobre una base ya creada
│       ├── 001_pedidos_numero_secuencial.sql
│       ├── 002_tipo_usuario_cocina.sql
│       ├── 003_un_solo_usuario.sql
│       ├── 004_pedidos_al_panel.sql   # pedidos, entregas y mensajes en el panel
│       ├── 005_avisos.sql             # notificaciones al celular
│       ├── 006_chat_y_pagos.sql       # memoria del chat y pago en línea
│       └── 007_sesiones.sql           # sesiones del panel
├── nginx/
│   ├── snippets/
│   │   ├── taz-ssl.conf             # Certificado y ajustes HTTPS
│   │   └── taz-api.conf             # /api/ -> backend (puerto 3000)
│   └── sites-available/
│       ├── taz-http.conf                     # HTTP -> HTTPS (siempre activo)
│       ├── taz-consumidor.conf               # palfilo.com       -> /var/www/consumidor
│       ├── taz-consumidor-mantenimiento.conf # palfilo.com       -> /var/www/mantenimiento
│       ├── taz-asistente.conf                # asst.palfilo.com -> el chat (asistente.html)
│       ├── taz-enlaces.conf                  # link.palfilo.com -> /var/www/enlaces
│       ├── taz-admin.conf                    # admin.palfilo.com -> /var/www/admin
│       └── taz-admin-mantenimiento.conf      # admin.palfilo.com -> /var/www/mantenimiento
├── scripts/
│   ├── instalar_servidor.sh
│   ├── crear_tablas.sh
│   ├── clave_admin.sh           # Crea el usuario del panel o cambia su contraseña
│   ├── activar_avisos.sh        # Notificaciones de pedidos al celular
│   ├── poner_claves.sh          # Guarda ocultas las claves de la IA y de Stripe
│   ├── activar_ia_y_pagos.sh    # Tablas del chat, los pagos y las sesiones
│   ├── desplegar.sh             # Baja la web de GitHub y la publica
│   ├── instalar_tareas.sh       # Publicación cada 5 min y backup nocturno
│   └── backup.sh
└── README.md
```

## 1. Base de datos

Instalación nueva:

```bash
sudo -u postgres psql -v clave='TuClaveSegura' -f database/crear_db.sql
bash scripts/crear_tablas.sh
```

Usuario del panel (pregunta usuario y contraseña; no quedan en el historial).
El mismo comando sirve para cambiar la contraseña:

```bash
sudo bash scripts/clave_admin.sh
```

Usuario de la app `taz_app` (el que usa el backend). Solo puede leer `usuarios`,
leer/crear `pedidos`, `entregas` y `mensajes`, y cambiar su estado; no puede borrar ni crear tablas:

```bash
 sudo -u postgres psql -d tazmania_db -v clave_app='CLAVE' -f database/roles/usuario_app.sql
```

Volver a ejecutarlo después de crear tablas nuevas o para cambiar la clave.

Si las tablas ya estaban creadas con la versión anterior (numero_pedido aleatorio):

```bash
psql -h localhost -U tazmania -d tazmania_db -f database/migraciones/001_pedidos_numero_secuencial.sql
psql -h localhost -U tazmania -d tazmania_db -f database/migraciones/002_tipo_usuario_cocina.sql
psql -h localhost -U tazmania -d tazmania_db -f database/migraciones/003_un_solo_usuario.sql
```

La 004 va siempre, también en una instalación nueva (después de crear las tablas y antes del usuario `taz_app`):

```bash
psql -h localhost -U tazmania -d tazmania_db -f database/migraciones/004_pedidos_al_panel.sql
```

La 005 (notificaciones) también va siempre; la ejecuta `sudo bash scripts/activar_avisos.sh`.

Claves de la IA del chat y de Stripe (se pegan ocultas, se comprueban y quedan solo en `backend/.env`):

```bash
sudo bash scripts/poner_claves.sh
```

## 2. Backend

```bash
cd backend
npm install --omit=dev
cp .env.example .env      # y poner la contraseña real
pm2 start npm --name taz-api -- start
pm2 save && pm2 startup
```

Comprobar: `curl http://127.0.0.1:3000/api/salud` -> `{"ok":true,"db":"conectada"}`

### Rutas

| Ruta | Quién | Qué hace |
|---|---|---|
| `POST /api/pedidos` | la tienda | Crea el pedido. Con la misma `clave` no se repite |
| `POST /api/mensajes` | la tienda | Cotización de catering o pregunta que el chat no resolvió (con `celular` o `correo`, y `datos.resumen`) |
| `POST /api/entrar`, `POST /api/salir`, `GET /api/sesion` | el panel | Sesión en una cookie firmada (12 h) |
| `GET /api/pedidos`, `PATCH /api/pedidos/:n` | el panel | Ver pedidos y cambiar estado o pago |
| `POST` y `GET /api/pedidos/:n/entrega` | el panel | Foto de la entrega |
| `GET /api/mensajes`, `PATCH /api/mensajes/:n` | el panel | Página Respuestas: verlos y marcarlos atendidos |

| `POST /api/chat`, `POST /api/chat/borrar` | el chat | Mi Llave con IA (Gemini). Guarda la charla y la borra a los 90 días sin uso |
| `POST /api/chat/audio` | el chat | Nota de voz a texto (Gemini). El audio no se guarda |
| `GET /api/opciones` | la tienda | Si la IA y el pago en línea están prendidos |
| `GET /api/pagos/:clave` | la tienda | Al volver de Stripe: si quedó pago |

Los precios los pone el servidor leyendo las páginas publicadas de la tienda (`src/menu.js`). Con
`STRIPE_SECRETA=sk_test_…` se paga sin cobrar y el pedido entra marcado PRUEBA; con `sk_live_…` se cobra de verdad.
Un pedido que espera pago no aparece en el panel hasta que Stripe lo confirma.

La sesión del panel vive en la tabla `sesiones` (solo la huella del código) y vence a medianoche de San José.

Prueba completa con una base temporal: `sudo bash backend/test/api.sh`

## 3. Nginx

Los archivos ya vienen con `palfilo.com`, `www.palfilo.com`, `admin.palfilo.com`, `asst.palfilo.com` y `link.palfilo.com`.

Carpetas de las páginas:

```bash
mkdir -p /var/www/consumidor /var/www/admin /var/www/mantenimiento /var/www/enlaces
```

Certificado (uno para los cinco nombres; los DNS ya deben apuntar al servidor):

```bash
certbot certonly --nginx -d palfilo.com -d www.palfilo.com -d admin.palfilo.com -d asst.palfilo.com -d link.palfilo.com --cert-name palfilo.com --expand
```

Copiar configuración y activar:

```bash
cp nginx/snippets/*.conf /etc/nginx/snippets/
cp nginx/sites-available/*.conf /etc/nginx/sites-available/
rm -f /etc/nginx/sites-enabled/default
ln -s /etc/nginx/sites-available/taz-http.conf       /etc/nginx/sites-enabled/
ln -s /etc/nginx/sites-available/taz-consumidor.conf /etc/nginx/sites-enabled/
ln -s /etc/nginx/sites-available/taz-admin.conf      /etc/nginx/sites-enabled/
ln -s /etc/nginx/sites-available/taz-asistente.conf  /etc/nginx/sites-enabled/
ln -s /etc/nginx/sites-available/taz-enlaces.conf    /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

## 4. Modo mantenimiento

Cada sitio tiene su versión normal y su versión de mantenimiento. **Solo una de las
dos puede estar activa a la vez.** La página va en `/var/www/mantenimiento/index.html`
(sus archivos en `Styles/`, `IMG/` y `JS/`).

Activar mantenimiento en la tienda:

```bash
rm /etc/nginx/sites-enabled/taz-consumidor.conf
ln -s /etc/nginx/sites-available/taz-consumidor-mantenimiento.conf /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

Volver a normal:

```bash
rm /etc/nginx/sites-enabled/taz-consumidor-mantenimiento.conf
ln -s /etc/nginx/sites-available/taz-consumidor.conf /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

Para el admin es igual, con `taz-admin.conf` / `taz-admin-mantenimiento.conf`.

## 5. Publicar cambios de la web

El servidor baja la tienda y la página de mantenimiento directo de GitHub (rama `main`):

```bash
sudo bash scripts/desplegar.sh          # publicar ahora
sudo bash scripts/instalar_tareas.sh    # dejarlo automático: web cada 5 min, backup a las 3 am
journalctl -u palfilo-web -n 30         # ver las últimas publicaciones
```

`instalar_tareas.sh` copia los scripts a `/usr/local/bin`. Si cambian en el repo, hay que
volver a ejecutarlo: así un push nunca ejecuta código nuevo como root.

El panel (`Frontend_admin`) se publica igual: ya no lleva contraseña en el código, entra por `/api/entrar`.

## Tablas

**usuarios**: `id_usuario` (aleatorio 6 dígitos), `usuario` (único), `contrasena_hash`,
`tipo_usuario` (admin | cocina | repartidor | cliente), `creado_en`.

**entregas**: `numero_pedido`, `foto`. **mensajes**: `tipo` (catering | pregunta), `celular`, `datos`, `atendido`.

**pedidos**: `numero_pedido` (secuencial 1, 2, 3...), `clave`, `items`, `estado`, `cocinero`, `direccion`, `nota`, `orden`, `nombre`, `celular`,
`monto_total`, `medio_pago`, `pago_confirmado`, `creado_en`.
