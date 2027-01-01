import { useCallback, useEffect, useState } from 'react';
import { Check, CheckCheck, Download, MessageSquare, Send, Volume2 } from 'lucide-react';
import {
  acknowledgePatientMessages,
  fetchAuthenticatedBlob,
  fetchPatientMessages,
  fetchPatients,
  fetchUnreadCounts,
  sendDirectMessage,
  type LivePatient,
  type PatientMessageItem,
} from '../services/api';

interface MessagesProps {
  refreshSignal: number;
  onUnreadChanged: () => void;
}

export default function Messages({ refreshSignal, onUnreadChanged }: MessagesProps) {
  const [patients, setPatients] = useState<LivePatient[]>([]);
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<string>('');
  const [messages, setMessages] = useState<PatientMessageItem[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});

  const loadPatientsAndUnread = useCallback(async () => {
    try {
      const [plist, unread] = await Promise.all([fetchPatients(), fetchUnreadCounts()]);
      setPatients(plist);
      setUnreadMap(unread.by_patient || {});
      if (!selectedId && plist.length > 0) setSelectedId(plist[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load patients');
    }
  }, [selectedId]);

  const loadThread = useCallback(async (pid: string) => {
    if (!pid) return;
    try {
      const thread = await fetchPatientMessages(pid);
      setMessages(thread);
      setError(null);
      await acknowledgePatientMessages(pid, 'read');
      onUnreadChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load messages');
    }
  }, [onUnreadChanged]);

  useEffect(() => {
    loadPatientsAndUnread();
  }, [refreshSignal, loadPatientsAndUnread]);

  useEffect(() => {
    if (selectedId) loadThread(selectedId);
  }, [selectedId, refreshSignal, loadThread]);

  const handleSend = async (textOverride?: string) => {
    const body = (textOverride ?? draft).trim();
    if (!body || !selectedId) return;
    setSending(true);
    try {
      await sendDirectMessage(selectedId, body, 'normal');
      if (!textOverride) setDraft('');
      await loadThread(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reply');
    } finally {
      setSending(false);
    }
  };

  const handlePlayAttachment = async (attId: string, downloadUrl: string, filename: string, isAudio: boolean) => {
    try {
      const blob = await fetchAuthenticatedBlob(downloadUrl);
      const url = URL.createObjectURL(blob);
      if (isAudio) {
        setAudioUrls((prev) => ({ ...prev, [attId]: url }));
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open attachment');
    }
  };

  const activePatient = patients.find((p) => p.id === selectedId);
  const quickReplies = ['I am coming now', 'Are you okay?', 'Do you need water?', 'I called the doctor'];

  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-5">
      <header className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            Patient <span className="text-primary">Messages</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Real-time two-way messaging with delivery &amp; read receipts and protected voice/image attachments
          </p>
        </div>
      </header>

      {error && (
        <div className="p-3 rounded-xl border border-[#d94646]/40 bg-[#fdecec] text-[#9e2424] text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 flex-1 min-h-[480px]">
        {/* Patient Selector */}
        <div className="bg-bg-panel border border-primary/20 rounded-xl p-3 space-y-2 overflow-y-auto">
          <div className="text-[11px] font-mono font-bold uppercase text-text-dim px-2 py-1">
            Linked Patients
          </div>
          {patients.length === 0 ? (
            <div className="text-xs text-text-dim px-2 py-4">No patients linked yet. Link one from Patients.</div>
          ) : (
            patients.map((p) => {
              const unread = unreadMap[p.id] || 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition flex items-center justify-between gap-2 ${
                    p.id === selectedId
                      ? 'bg-[#e3f7f2] border-[#0d6876]/55 text-[#111d20]'
                      : 'bg-bg-deep border-primary/10 text-text-dim hover:border-primary/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{p.name}</div>
                    <div className="text-[10px] font-mono uppercase flex items-center gap-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full inline-block"
                        style={{ backgroundColor: p.status === 'online' ? '#6c913b' : '#b7b9b2' }}
                      />
                      {p.status}
                    </div>
                  </div>
                  {unread > 0 && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#d94646] text-white">
                      {unread}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Thread Panel */}
        <div className="lg:col-span-3 bg-bg-panel border border-primary/20 rounded-xl flex flex-col overflow-hidden">
          <div className="px-5 py-3 border-b border-primary/15 flex items-center justify-between">
            <div className="flex items-center gap-2 font-mono text-sm font-bold text-text-main">
              <MessageSquare size={16} className="text-primary" />
              {activePatient ? activePatient.name : 'Select a patient'}
            </div>
            {activePatient && (
              <span className="text-[10px] font-mono uppercase px-2.5 py-1 rounded-full bg-[#a2ebfb]/45 text-[#00414d]">
                {activePatient.condition_state}
              </span>
            )}
          </div>

          <div className="flex-1 p-5 space-y-3 overflow-y-auto bg-bg-deep/40">
            {messages.length === 0 ? (
              <div className="text-sm text-text-dim text-center py-12">
                No messages in this thread yet. Patient text, preset, voice, and gesture requests appear here instantly.
              </div>
            ) : (
              messages.map((m) => {
                const isPatient = m.sender_role === 'patient';
                return (
                  <div key={m.id} className={`flex ${isPatient ? 'justify-start' : 'justify-end'}`}>
                    <div
                      className={`max-w-[78%] rounded-2xl px-4 py-3 border text-sm shadow-sm ${
                        m.priority === 'emergency'
                          ? 'bg-[#fdecec] border-[#d94646]/60 text-[#7d1818]'
                          : isPatient
                            ? 'bg-white border-[#0d6876]/25 text-[#111d20]'
                            : 'bg-primary border-primary text-white'
                      }`}
                    >
                      <div className={`text-[10px] font-mono mb-1 flex items-center justify-between gap-3 ${isPatient ? 'text-text-dim' : 'text-white/80'}`}>
                        <span>{m.sender_name || m.sender_role.toUpperCase()}</span>
                        <span className="uppercase">{m.priority !== 'normal' ? `• ${m.priority}` : ''}</span>
                      </div>
                      <div className="whitespace-pre-wrap">{m.body}</div>

                      {m.attachments.map((att) => {
                        const isAudio = att.attachment_type === 'voice';
                        return (
                          <div key={att.id} className="mt-2 pt-2 border-t border-black/10">
                            {isAudio && audioUrls[att.id] ? (
                              <audio controls src={audioUrls[att.id]} className="w-full h-8" />
                            ) : (
                              <button
                                type="button"
                                onClick={() => handlePlayAttachment(att.id, att.download_url, att.filename, isAudio)}
                                className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-full bg-black/10 hover:bg-black/20"
                              >
                                {isAudio ? <Volume2 size={13} /> : <Download size={13} />}
                                {isAudio ? `Play Voice (${att.filename})` : att.filename}
                              </button>
                            )}
                          </div>
                        );
                      })}

                      <div className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] font-mono ${isPatient ? 'text-text-dim' : 'text-white/80'}`}>
                        <span>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        {!isPatient && (
                          m.delivery_status === 'read' ? (
                            <CheckCheck size={12} />
                          ) : (
                            <Check size={12} />
                          )
                        )}
                        {!isPatient && <span className="uppercase">{m.delivery_status}</span>}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-3 border-t border-primary/15 bg-bg-panel space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {quickReplies.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  disabled={!selectedId || sending}
                  onClick={() => handleSend(qr)}
                  className="text-[11px] font-mono px-2.5 py-1 rounded-full border border-[#0d6876]/35 bg-[#e3f7f2] text-[#00414d] hover:bg-[#0d6876] hover:text-white transition"
                >
                  {qr}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Type a reply (spoken aloud on Patient App)..."
                className="flex-1 bg-bg-deep border border-primary/25 rounded-full px-4 py-2.5 text-sm outline-none focus:border-primary"
              />
              <button
                type="button"
                disabled={!selectedId || !draft.trim() || sending}
                onClick={() => handleSend()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-primary text-white font-mono text-xs font-bold hover:bg-primary-container disabled:opacity-50"
              >
                <Send size={14} /> Reply
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
