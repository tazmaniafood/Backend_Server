-- =========================================================
--  MIGRACIÓN 006: memoria del chat y pago en línea
--  - conversaciones y chat_mensajes: lo que se habla con Mi Llave (se borra a los 90 días sin uso)
--  - pedidos: de qué conversación salió y la sesión de pago de Stripe
--  Un pedido con espera_pago = true todavía no se ha pagado: no sale en el panel.
--  Se puede ejecutar varias veces sin dañar nada.
--  Uso: la ejecuta scripts/activar_ia_y_pagos.sh
-- =========================================================
\set ON_ERROR_STOP on
BEGIN;

CREATE TABLE IF NOT EXISTS conversaciones (
    id        UUID         PRIMARY KEY,     -- al azar, la guarda el navegador de la persona
    idioma    VARCHAR(2)   NOT NULL DEFAULT 'es',
    creado_en TIMESTAMPTZ  NOT NULL DEFAULT now(),
    usado_en  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_mensajes (
    id            BIGINT       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversacion  UUID         NOT NULL REFERENCES conversaciones (id) ON DELETE CASCADE,
    quien         VARCHAR(8)   NOT NULL CHECK (quien IN ('cliente', 'ia')),
    texto         TEXT         NOT NULL,
    notas         TEXT         NOT NULL DEFAULT '',   -- qué tarjetas mostró o qué hizo la IA
    tokens        INTEGER      NOT NULL DEFAULT 0,
    creado_en     TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_conversacion ON chat_mensajes (conversacion, id DESC);
CREATE INDEX IF NOT EXISTS idx_chat_creado_en    ON chat_mensajes (creado_en);

ALTER TABLE pedidos
    ADD COLUMN IF NOT EXISTS conversacion   UUID,
    ADD COLUMN IF NOT EXISTS espera_pago    BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS stripe_sesion  TEXT,
    ADD COLUMN IF NOT EXISTS stripe_en      TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_pedidos_espera       ON pedidos (stripe_en) WHERE espera_pago;
CREATE INDEX IF NOT EXISTS idx_pedidos_conversacion ON pedidos (conversacion) WHERE conversacion IS NOT NULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taz_app') THEN
        GRANT SELECT, INSERT, DELETE ON conversaciones, chat_mensajes TO taz_app;
        GRANT UPDATE (usado_en, idioma) ON conversaciones TO taz_app;
        GRANT UPDATE (espera_pago, stripe_sesion, stripe_en) ON pedidos TO taz_app;
    END IF;
END $$;

COMMIT;
\echo '>> Listo: chat y pagos'
