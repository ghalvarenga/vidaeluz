-- Instituto Vida e Luz - atualização do perfil do administrador
-- Execute este script no SQL Editor do Supabase antes de usar Minha conta.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS telefone TEXT,
  ADD COLUMN IF NOT EXISTS foto_path TEXT;

-- Permite que o administrador atualize somente os campos pessoais da própria conta.
GRANT UPDATE (nome, telefone, foto_path) ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS "profiles_admin_update_own" ON public.profiles;
CREATE POLICY "profiles_admin_update_own"
ON public.profiles
FOR UPDATE
TO authenticated
USING (user_id = auth.uid() AND public.is_admin())
WITH CHECK (user_id = auth.uid() AND public.is_admin());

-- Bucket privado exclusivo para fotos de perfil (não reutiliza o bucket de fotos de pacientes).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profiles-fotos',
  'profiles-fotos',
  FALSE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id)
DO UPDATE SET
  public = FALSE,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "profiles_fotos_select_own_admin" ON storage.objects;
CREATE POLICY "profiles_fotos_select_own_admin"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'profiles-fotos'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.is_admin()
);

DROP POLICY IF EXISTS "profiles_fotos_insert_own_admin" ON storage.objects;
CREATE POLICY "profiles_fotos_insert_own_admin"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'profiles-fotos'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.is_admin()
);

DROP POLICY IF EXISTS "profiles_fotos_update_own_admin" ON storage.objects;
CREATE POLICY "profiles_fotos_update_own_admin"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'profiles-fotos'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.is_admin()
)
WITH CHECK (
  bucket_id = 'profiles-fotos'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.is_admin()
);

DROP POLICY IF EXISTS "profiles_fotos_delete_own_admin" ON storage.objects;
CREATE POLICY "profiles_fotos_delete_own_admin"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'profiles-fotos'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.is_admin()
);
