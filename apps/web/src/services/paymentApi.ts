/// <reference types="vite/client" />

export type PaymentStatus = 'pending' | 'successful' | 'failed' | 'refunded';
export type PaymentMethodValue = 'card' | 'bank_transfer' | 'upi' | 'cash' | 'wallet' | 'other';

export interface PaymentMethodOption {
  value: PaymentMethodValue;
  label: string;
}

export interface RelatedBill {
  _id: string;
  billNumber?: string;
  title?: string;
  utilityType?: string;
  amount?: number;
  currency?: string;
  dueDate?: string;
  status?: string;
  paidDate?: string;
}

export interface PaymentRecord {
  _id: string;
  userId: string;
  billId: RelatedBill | string | null;
  transactionId: string;
  amount: number;
  currency: string;
  paymentMethod: PaymentMethodValue;
  status: PaymentStatus;
  paymentDate: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PaginationMeta {
  totalRecords: number;
  currentPage: number;
  totalPages: number;
  limit: number;
}

export interface PaymentHistoryResponse {
  success: boolean;
  message: string;
  data: PaymentRecord[];
  pagination: PaginationMeta;
}

export interface PaymentDetailsResponse {
  success: boolean;
  message: string;
  data: PaymentRecord;
}

export interface PaymentMethodsResponse {
  success: boolean;
  message: string;
  data: PaymentMethodOption[];
}

export interface PaymentHistoryQuery {
  page?: number;
  limit?: number;
  status?: string;
  paymentMethod?: string;
  startDate?: string;
  endDate?: string;
  userId?: string;
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ??
  'http://localhost:4000';

async function parseJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as
    | (T & { message?: string })
    | null;
  if (!response.ok) {
    throw new Error(payload?.message ?? `Request failed with status ${response.status}`);
  }
  if (!payload) {
    throw new Error('Unexpected empty response from server.');
  }
  return payload;
}

export async function fetchPaymentHistory(
  query: PaymentHistoryQuery,
): Promise<PaymentHistoryResponse> {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  if (query.status) params.set('status', query.status);
  if (query.paymentMethod) params.set('paymentMethod', query.paymentMethod);
  if (query.startDate) params.set('startDate', query.startDate);
  if (query.endDate) params.set('endDate', query.endDate);
  if (query.userId) params.set('userId', query.userId);

  const response = await fetch(`${API_BASE_URL}/api/payments?${params.toString()}`);
  return parseJson<PaymentHistoryResponse>(response);
}

export async function fetchPaymentDetails(paymentId: string): Promise<PaymentDetailsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/payments/${encodeURIComponent(paymentId)}`);
  return parseJson<PaymentDetailsResponse>(response);
}

export async function fetchPaymentMethods(): Promise<PaymentMethodsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/payments/methods`);
  return parseJson<PaymentMethodsResponse>(response);
}

export function getPaymentReceiptUrl(paymentId: string): string {
  return `${API_BASE_URL}/api/payments/${encodeURIComponent(paymentId)}/receipt`;
}
