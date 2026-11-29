export interface EnquiryRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  locality: string;
  interestPlan: string;
  notes: string;
  createdAt: string;
}

const STORAGE_KEY = 'greensprout_enquiries_v1';

export function loadEnquiries(): EnquiryRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EnquiryRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveEnquiry(record: Omit<EnquiryRecord, 'id' | 'createdAt'>): EnquiryRecord {
  const existing = loadEnquiries();
  const next: EnquiryRecord = {
    ...record,
    id: `enq-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
  };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify([next, ...existing]));
  return next;
}

export function clearEnquiries(): void {
  window.localStorage.removeItem(STORAGE_KEY);
}
