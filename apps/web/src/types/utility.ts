export type UtilityType = 'electricity' | 'water' | 'gas' | 'internet';
export type BillingCycle = 'monthly' | 'bi-monthly' | 'quarterly' | 'annual';
export type UtilityAccountStatus = 'active' | 'inactive' | 'pending';
export type BillStatus = 'unpaid' | 'pending' | 'paid' | 'overdue' | 'cancelled';

export interface UtilityAccount {
  _id: string;
  userId: string;
  name: string;
  utilityType: UtilityType;
  provider: string;
  accountNumber: string;
  meterNumber?: string;
  serviceAddress?: string;
  billingCycle: BillingCycle;
  dueDay?: number;
  currency: string;
  status: UtilityAccountStatus;
  notes?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface BillDocumentAttachment {
  url: string;
  filename: string;
  mimeType?: string;
  sizeBytes?: number;
  uploadedAt?: string;
}

export interface Bill {
  _id: string;
  userId: string;
  utilityAccountId: string | Pick<UtilityAccount, '_id' | 'name' | 'provider' | 'utilityType' | 'accountNumber'>;
  utilityType: UtilityType;
  billNumber?: string;
  title?: string;
  category: string;
  amount: number;
  currency: string;
  billingPeriodStart?: string;
  billingPeriodEnd?: string;
  issueDate: string;
  dueDate: string;
  paidDate?: string;
  status: BillStatus;
  usageAmount?: number;
  usageUnit?: string;
  isRecurring: boolean;
  recurrenceFrequency?: BillingCycle;
  document?: BillDocumentAttachment;
  notes?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}
