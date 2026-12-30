/// <reference types="vite/client" />

export type BudgetPeriod = 'monthly' | 'yearly';

export interface UtilityAllocation {
  utilityType: string;
  allocatedAmount: number;
  percentage?: number;
}

export interface BudgetRecord {
  _id: string;
  user: string;
  name: string;
  description: string;
  amount: number;
  currency: string;
  period: BudgetPeriod;
  startDate: string;
  endDate: string;
  allocations: UtilityAllocation[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UtilityUtilizationItem {
  utilityType: string;
  allocatedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  utilizationPercentage: number;
}

export interface BudgetWarningItem {
  key: string;
  budgetId: string;
  budgetName: string;
  scope: 'overall' | 'utility';
  utilityType?: string;
  threshold: number;
  level: 'approaching_limit' | 'nearly_exhausted' | 'exceeded';
  message: string;
  allocatedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  utilizationPercentage: number;
}

export interface BudgetUtilizationData {
  budgetId: string;
  currency: string;
  allocatedBudget: number;
  totalSpent: number;
  remainingBudget: number;
  utilizationPercentage: number;
  utilities: UtilityUtilizationItem[];
  warnings?: BudgetWarningItem[];
}

export interface BudgetPaginationMeta {
  totalRecords: number;
  currentPage: number;
  totalPages: number;
  limit: number;
}

export interface ListBudgetsResponse {
  success: boolean;
  message: string;
  data: BudgetRecord[];
  pagination: BudgetPaginationMeta;
}

export interface BudgetMutationResponse {
  success: boolean;
  message: string;
  data: BudgetRecord;
}

export interface BudgetUtilizationResponse {
  success: boolean;
  message: string;
  data: BudgetUtilizationData;
}

export interface ListBudgetsQuery {
  page?: number;
  limit?: number;
  period?: string;
  status?: string;
  search?: string;
  sortBy?: 'createdAt' | 'amount';
  sortOrder?: 'asc' | 'desc';
}

export interface BudgetPayload {
  user?: string;
  name: string;
  description?: string;
  amount: number;
  currency: string;
  period: BudgetPeriod;
  startDate: string;
  endDate: string;
  allocations: UtilityAllocation[];
  isActive: boolean;
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ??
  'http://localhost:4000';

async function parseJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as
    | (T & { message?: string; errors?: string[] })
    | null;
  if (!response.ok) {
    const detail = payload?.errors?.length ? ` ${payload.errors.join(' ')}` : '';
    throw new Error(`${payload?.message ?? `Request failed with status ${response.status}`}${detail}`);
  }
  if (!payload) {
    throw new Error('Unexpected empty response from server.');
  }
  return payload;
}

export async function listBudgets(query: ListBudgetsQuery): Promise<ListBudgetsResponse> {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  if (query.period) params.set('period', query.period);
  if (query.status) params.set('status', query.status);
  if (query.search) params.set('search', query.search);
  if (query.sortBy) params.set('sortBy', query.sortBy);
  if (query.sortOrder) params.set('sortOrder', query.sortOrder);

  const response = await fetch(`${API_BASE_URL}/api/budgets?${params.toString()}`);
  return parseJson<ListBudgetsResponse>(response);
}

export async function createBudget(payload: BudgetPayload): Promise<BudgetMutationResponse> {
  const response = await fetch(`${API_BASE_URL}/api/budgets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<BudgetMutationResponse>(response);
}

export async function updateBudget(
  id: string,
  payload: Partial<BudgetPayload>,
): Promise<BudgetMutationResponse> {
  const response = await fetch(`${API_BASE_URL}/api/budgets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<BudgetMutationResponse>(response);
}

export async function deleteBudget(id: string): Promise<BudgetMutationResponse> {
  const response = await fetch(`${API_BASE_URL}/api/budgets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return parseJson<BudgetMutationResponse>(response);
}

export async function fetchBudgetUtilization(id: string): Promise<BudgetUtilizationResponse> {
  const response = await fetch(
    `${API_BASE_URL}/api/budgets/${encodeURIComponent(id)}/utilization`,
  );
  return parseJson<BudgetUtilizationResponse>(response);
}
