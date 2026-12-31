-- =========================================================
--  MIGRACIÓN 005: avisos en el celular
--  avisos: los aparatos del panel que reciben notificaciones de pedidos y mensajes.
--  Es lo único que taz_app puede borrar: al salir, o cuando el aparato ya no existe.
--  Se puede ejecutar varias veces sin dañar nada.
--  Uso: la ejecuta scripts/activar_avisos.sh
-- =========================================================
\set ON_ERROR_STOP on
BEGIN;

CREATE TABLE IF NOT EXISTS avisos (
    destino    TEXT         PRIMARY KEY,   -- dirección que da el navegador (Google, Apple, Mozilla o Microsoft)
    p256dh     TEXT         NOT NULL,      -- llaves del aparato: con ellas el aviso viaja encriptado
    auth       TEXT         NOT NULL,
    usuario    VARCHAR(50)  NOT NULL,
    creado_en  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taz_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON avisos TO taz_app;
    END IF;
END $$;

COMMIT;
\echo '>> Listo: avisos'
