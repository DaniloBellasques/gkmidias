/** Ciclo do pedido (espelha o enum gk.order_status no banco). */
export const ORDER_STATUSES = [
  "requested",        // solicitação enviada, orçamento calculado
  "awaiting_deposit", // GK confirmou a data, link do sinal enviado
  "confirmed",        // sinal confirmado pelo provedor: data travada
  "completed",        // material entregue e saldo quitado
  "declined",         // GK recusou / data indisponível
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  requested: "Solicitação recebida",
  awaiting_deposit: "Aguardando sinal",
  confirmed: "Confirmado",
  completed: "Concluído",
  declined: "Recusado",
  cancelled: "Cancelado",
};

const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  requested: ["awaiting_deposit", "declined", "cancelled"],
  awaiting_deposit: ["confirmed", "requested", "cancelled"],
  // "confirmed" só é atingido via webhook do provedor (ver payments)
  confirmed: ["completed", "cancelled"],
  completed: [],
  declined: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/** Etapas de produção e entrega (briefing, seção 11). */
export const PRODUCTION_STAGES = [
  "contract_confirmed",
  "event_scheduled",
  "event_done",
  "in_production",
  "in_editing",
  "finished",
  "ready_for_delivery",
  "delivered",
] as const;
export type ProductionStage = (typeof PRODUCTION_STAGES)[number];

export const PRODUCTION_STAGE_LABEL: Record<ProductionStage, string> = {
  contract_confirmed: "Contratação confirmada",
  event_scheduled: "Evento agendado",
  event_done: "Evento realizado",
  in_production: "Material em produção",
  in_editing: "Material em edição",
  finished: "Material finalizado",
  ready_for_delivery: "Disponível para entrega",
  delivered: "Entregue",
};

/** Produção só avança uma etapa por vez (ou volta, para correções). */
export function canMoveStage(from: ProductionStage, to: ProductionStage): boolean {
  const a = PRODUCTION_STAGES.indexOf(from);
  const b = PRODUCTION_STAGES.indexOf(to);
  return Math.abs(a - b) === 1;
}
