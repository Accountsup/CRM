import React, { useEffect, useState } from 'react';
import { api, getApiBaseUrl } from '../services/api';
import { CallHistoryItem } from '../types';

export const CallHistoryPage: React.FC = () => {
  const [calls, setCalls] = useState<CallHistoryItem[]>([]);

  const load = () => {
    api.get('/api/calls/history?limit=100').then((res) => setCalls(res.data));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200">
        <h3 className="text-sm font-semibold text-slate-800">Call Request & Outcome History</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Customer</th>
              <th className="px-4 py-2.5 font-semibold">Phone</th>
              <th className="px-4 py-2.5 font-semibold">Device Status</th>
              <th className="px-4 py-2.5 font-semibold">Outcome</th>
              <th className="px-4 py-2.5 font-semibold">Remarks</th>
              <th className="px-4 py-2.5 font-semibold">Recording</th>
              <th className="px-4 py-2.5 font-semibold">Requested At</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {calls.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-semibold text-slate-900">{c.customer_name}</td>
                <td className="px-4 py-2.5 font-mono">{c.phone_number}</td>
                <td className="px-4 py-2.5">
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium">
                    {c.status}
                  </span>
                </td>
                <td className="px-4 py-2.5 font-medium text-emerald-700">{c.outcome || '-'}</td>
                <td className="px-4 py-2.5 text-slate-600">{c.remarks || '-'}</td>
                <td className="px-4 py-2.5">
                  {c.has_recording ? (
                    <audio
                      controls
                      className="h-7 w-44"
                      src={`${getApiBaseUrl()}/api/calls/${c.id}/recording`}
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">No recording</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-slate-500">{new Date(c.requested_at).toLocaleString()}</td>
              </tr>
            ))}
            {calls.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No call history yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
