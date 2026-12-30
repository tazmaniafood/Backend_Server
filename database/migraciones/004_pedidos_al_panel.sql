-- =========================================================
--  MIGRACIÓN 004: los pedidos de la tienda llegan al panel
--  - pedidos: qué lleva, a dónde va, en qué estado está y quién lo prepara
--  - entregas: la foto de cada entrega
--  - mensajes: cotizaciones de catering y preguntas del chat
--  Se puede ejecutar varias veces sin dañar nada.
--  Uso:
--    psql -h localhost -U tazmania -d tazmania_db -f database/migraciones/004_pedidos_al_panel.sql
-- =========================================================
\set ON_ERROR_STOP on
BEGIN;

ALTER TABLE pedidos
    ADD COLUMN IF NOT EXISTS clave        UUID UNIQUE,                 -- la pone la tienda: reintentar no repite el pedido
    ADD COLUMN IF NOT EXISTS items        JSONB        NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS tipo         VARCHAR(12)  NOT NULL DEFAULT 'domicilio',
    ADD COLUMN IF NOT EXISTS direccion    TEXT         NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS nota         TEXT         NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS idioma       VARCHAR(2)   NOT NULL DEFAULT 'es',
    ADD COLUMN IF NOT EXISTS estado       VARCHAR(12)  NOT NULL DEFAULT 'nuevo',
    ADD COLUMN IF NOT EXISTS cocinero     SMALLINT,
    ADD COLUMN IF NOT EXISTS entregado_en TIMESTAMPTZ;

ALTER TABLE pedidos DROP CONSTRAINT IF EXISTS pedidos_medio_pago_check;
ALTER TABLE pedidos ADD  CONSTRAINT pedidos_medio_pago_check
    CHECK (medio_pago IN ('efectivo', 'stripe', 'tarjeta', 'transferencia', 'nequi', 'daviplata'));
ALTER TABLE pedidos DROP CONSTRAINT IF EXISTS pedidos_tipo_check;
ALTER TABLE pedidos ADD  CONSTRAINT pedidos_tipo_check CHECK (tipo IN ('domicilio', 'llevar'));
ALTER TABLE pedidos DROP CONSTRAINT IF EXISTS pedidos_estado_check;
ALTER TABLE pedidos ADD  CONSTRAINT pedidos_estado_check
    CHECK (estado IN ('nuevo', 'cocina1', 'cocina2', 'listo', 'entregado', 'cancelado'));

CREATE TABLE IF NOT EXISTS entregas (
    numero_pedido  BIGINT       PRIMARY KEY REFERENCES pedidos (numero_pedido),
    foto           BYTEA        NOT NULL,
    creado_en      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mensajes (
    id_mensaje  BIGINT        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    clave       UUID          UNIQUE,
    tipo        VARCHAR(12)   NOT NULL CHECK (tipo IN ('catering', 'pregunta')),
    nombre      VARCHAR(100)  NOT NULL DEFAULT '',
    celular     VARCHAR(20)   NOT NULL,
    datos       JSONB         NOT NULL DEFAULT '{}',
    atendido    BOOLEAN       NOT NULL DEFAULT false,
    creado_en   TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mensajes_creado_en ON mensajes (creado_en DESC);

-- Permisos mínimos para el backend (taz_app): nunca puede borrar.
-- En una instalación nueva taz_app todavía no existe: los pone database/roles/usuario_app.sql
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taz_app') THEN
        GRANT SELECT, INSERT ON pedidos, entregas, mensajes TO taz_app;
        GRANT UPDATE (estado, cocinero, pago_confirmado, entregado_en) ON pedidos TO taz_app;
        GRANT UPDATE (foto, creado_en) ON entregas TO taz_app;
        GRANT UPDATE (atendido) ON mensajes TO taz_app;
    END IF;
END $$;

COMMIT;
\echo '>> Listo: pedidos, entregas y mensajes'
