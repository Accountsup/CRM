export interface User {
  id: number;
  username: string;
  full_name: string;
  email?: string;
  phone?: string;
  role: 'ADMIN' | 'STAFF';
  is_active: boolean;
  last_login_at?: string;
  last_activity_at?: string;
  created_at: string;
}

export interface Lead {
  id: number;
  customer_name: string;
  mobile_number: string;
  alternate_mobile?: string;
  email?: string;
  city?: string;
  state?: string;
  address?: string;
  lead_source: string;
  campaign_name?: string;
  product_interest?: string;
  lead_priority: string;
  lead_status: string;
  client_code?: string | null;
  account_sub_status?: string | null;
  assigned_to_id?: number | null;
  assigned_to_name?: string | null;
  last_contact_date?: string;
  next_followup_date?: string;
  next_followup_time?: string;
  remarks?: string;
  created_at: string;
  updated_at: string;
}

export interface FollowUp {
  id: number;
  lead_id: number;
  customer_name: string;
  mobile_number: string;
  assigned_to_id?: number;
  followup_date: string;
  followup_time?: string;
  followup_type: string;
  remarks?: string;
  is_completed: boolean;
  completed_at?: string;
}

export interface CallHistoryItem {
  id: number;
  request_uid: string;
  lead_id: number;
  customer_name: string;
  phone_number: string;
  staff_id?: number;
  status: string;
  requested_at: string;
  delivered_at?: string;
  dialler_opened_at?: string;
  connected_at?: string;
  ended_at?: string;
  duration_seconds?: number;
  outcome?: string;
  remarks?: string;
  recording_status?: string;
  recording_error?: string;
  has_recording?: boolean;
}

export interface DiallerTarget {
  leadId: number;
  customerName: string;
  phoneNumber: string;
}
