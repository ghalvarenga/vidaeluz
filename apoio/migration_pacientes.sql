-- Instituto Vida e Luz | Cadastro de pacientes
-- Execute no SQL Editor do projeto Supabase antes de publicar os arquivos.

ALTER TABLE public.pacientes
  ADD COLUMN IF NOT EXISTS cpf TEXT,
  ADD COLUMN IF NOT EXISTS sexo TEXT;

-- O CPF é opcional. Quando informado, deve ser único.
-- O sistema grava somente os 11 dígitos, sem pontuação.
CREATE UNIQUE INDEX IF NOT EXISTS ux_pacientes_cpf
  ON public.pacientes (cpf)
  WHERE cpf IS NOT NULL AND cpf <> '';

-- Valores permitidos para sexo; NULL representa não informado.
ALTER TABLE public.pacientes
  DROP CONSTRAINT IF EXISTS pacientes_sexo_check;
ALTER TABLE public.pacientes
  ADD CONSTRAINT pacientes_sexo_check
  CHECK (sexo IS NULL OR sexo IN ('feminino', 'masculino', 'outro'));
