export class LocalFormValidationError extends Error {}

export function formErrorMessage(error: unknown) {
  if (error instanceof LocalFormValidationError) return error.message;
  const candidate = error as { response?: { data?: { detail?: unknown }; status?: number } };
  const detail = candidate?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    return detail.map(item => typeof item === 'object' && item && 'msg' in item ? String(item.msg) : String(item)).join(' ');
  }
  if (candidate?.response?.status === 409) return 'Os dados foram alterados por outra operação. O estado atual foi recarregado; revise os valores e tente novamente.';
  if (candidate?.response?.status === 401) return 'Sua sessão expirou. Entre novamente.';
  if (candidate?.response?.status === 503) return 'O serviço está temporariamente indisponível. Tente novamente.';
  if (candidate?.response?.status === 403) return 'Você não possui autorização para esta operação.';
  if (candidate?.response?.status === 422) return 'Revise os campos obrigatórios e os valores informados.';
  return 'Não foi possível concluir a operação.';
}
