-- GK Mídias — Pix direto com conferência manual (04/12/2026), parte 1 de 2.
-- Novas situações de pagamento. Ficam numa migração separada porque o Postgres só deixa usar um valor novo
-- de enum depois que a transação que o criou termina.
--   under_review = cliente enviou o comprovante; aguardando conferência do responsável
--   rejected     = o responsável conferiu e não encontrou o pagamento (ou o comprovante não confere)
alter type public.payment_status add value if not exists 'under_review';
alter type public.payment_status add value if not exists 'rejected';
