-- =========================================================
--  MIGRACIÓN 007: sesiones del panel en la base de datos
--  El navegador guarda un código al azar en una cookie que la página no puede leer.
--  Aquí solo queda la huella (SHA-256) de ese código: quien vea esta tabla no puede entrar con ella.
--  Todas vencen a las 12 de la noche, hora de San José. Cambiar la contraseña las cierra todas.
--  Se puede ejecutar varias veces sin dañar nada.
--  Uso: la ejecuta scripts/activar_ia_y_pagos.sh
-- =========================================================
\set ON_ERROR_STOP on
BEGIN;

CREATE TABLE IF NOT EXISTS sesiones (
    huella      BYTEA        PRIMARY KEY,
    id_usuario  BIGINT       NOT NULL REFERENCES usuarios (id_usuario) ON DELETE CASCADE,
    aparato     VARCHAR(200) NOT NULL DEFAULT '',
    creado_en   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    usado_en    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    vence_en    TIMESTAMPTZ  NOT NULL
                DEFAULT ((date_trunc('day', now() AT TIME ZONE 'America/Los_Angeles') + interval '1 day') AT TIME ZONE 'America/Los_Angeles')
);
CREATE INDEX IF NOT EXISTS idx_sesiones_usuario ON sesiones (id_usuario);
CREATE INDEX IF NOT EXISTS idx_sesiones_vence   ON sesiones (vence_en);

CREATE OR REPLACE FUNCTION cerrar_sesiones() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM sesiones WHERE id_usuario = NEW.id_usuario;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS usuarios_cierra_sesiones ON usuarios;
CREATE TRIGGER usuarios_cierra_sesiones AFTER UPDATE OF contrasena_hash, tipo_usuario ON usuarios
    FOR EACH ROW EXECUTE FUNCTION cerrar_sesiones();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taz_app') THEN
        GRANT SELECT, INSERT, DELETE ON sesiones TO taz_app;
        GRANT UPDATE (usado_en) ON sesiones TO taz_app;
    END IF;
END $$;

COMMIT;
\echo '>> Listo: sesiones'
