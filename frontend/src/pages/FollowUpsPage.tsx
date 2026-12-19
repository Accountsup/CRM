import React, { useEffect, useState } from 'react';
import { CheckCircle2, Phone } from 'lucide-react';
import { api } from '../services/api';
import { FollowUp, DiallerTarget } from '../types';

interface Props {
  onCallLead: (target: DiallerTarget) => void;
}

export const FollowUpsPage: React.FC<Props> = ({ onCallLead }) => {
  const [filter, setFilter] = useState<'today' | 'upcoming' | 'overdue' | 'completed'>('today');
  const [items, setItems] = useState<FollowUp[]>([]);

  const load = async () => {
    const res = await api.get('/api/followups', { params: { filter_type: filter } });
    setItems(res.data);
  };

  useEffect(() => {
    load();
  }, [filter]);

  const markComplete = async (id: number) => {
    await api.patch(`/api/followups/${id}`, { is_completed: true });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(['today', 'upcoming', 'overdue', 'completed'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize ${
              filter === tab ? 'bg-navy-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Customer</th>
              <th className="px-4 py-2.5 font-semibold">Mobile</th>
              <th className="px-4 py-2.5 font-semibold">Date</th>
              <th className="px-4 py-2.5 font-semibold">Type</th>
              <th className="px-4 py-2.5 font-semibold">Remarks</th>
              <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((f) => (
              <tr key={f.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-semibold text-slate-900">{f.customer_name}</td>
                <td className="px-4 py-2.5 font-mono">{f.mobile_number}</td>
                <td className="px-4 py-2.5">{f.followup_date}</td>
                <td className="px-4 py-2.5">{f.followup_type}</td>
                <td className="px-4 py-2.5 text-slate-600">{f.remarks || '-'}</td>
                <td className="px-4 py-2.5 text-right space-x-2">
                  <button
                    onClick={() =>
                      onCallLead({
                        leadId: f.lead_id,
                        customerName: f.customer_name,
                        phoneNumber: f.mobile_number,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold"
                  >
                    <Phone className="w-3 h-3" />
                    Call
                  </button>
                  {!f.is_completed && (
                    <button
                      onClick={() => markComplete(f.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-navy-900 text-white text-[11px] font-semibold"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Done
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No follow-ups in this category.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
