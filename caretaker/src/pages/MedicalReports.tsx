import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, GitCompare, Search, Trash2, Upload } from 'lucide-react';
import {
  compareMedicalReports,
  deleteMedicalReport,
  fetchAuthenticatedBlob,
  fetchMedicalReports,
  fetchPatients,
  markReportReviewed,
  saveReportNotes,
  uploadMedicalReport,
  type LivePatient,
  type MedicalReportItem,
  type ReportComparison,
} from '../services/api';

interface MedicalReportsProps {
  refreshSignal: number;
}

export default function MedicalReports({ refreshSignal }: MedicalReportsProps) {
  const [patients, setPatients] = useState<LivePatient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState('');
  const [reports, setReports] = useState<MedicalReportItem[]>([]);
  const [activeReport, setActiveReport] = useState<MedicalReportItem | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Upload form
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [reportType, setReportType] = useState('blood_test');
  const [reportDate, setReportDate] = useState('');
  const [uploading, setUploading] = useState(false);

  // Notes & Comparison
  const [notesDraft, setNotesDraft] = useState('');
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [comparison, setComparison] = useState<ReportComparison | null>(null);

  useEffect(() => {
    fetchPatients()
      .then((list) => {
        setPatients(list);
        if (!selectedPatient && list.length > 0) setSelectedPatient(list[0].id);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load patients'));
  }, [selectedPatient]);

  const loadReports = useCallback(async () => {
    if (!selectedPatient) return;
    try {
      const list = await fetchMedicalReports(selectedPatient, query || undefined);
      setReports(list);
      if (activeReport) {
        const refreshed = list.find((r) => r.id === activeReport.id) || null;
        setActiveReport(refreshed);
      } else if (list.length > 0) {
        setActiveReport(list[0]);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reports');
    }
  }, [selectedPatient, query, activeReport]);

  useEffect(() => {
    loadReports();
  }, [selectedPatient, refreshSignal, query]);

  useEffect(() => {
    setNotesDraft(activeReport?.summary?.caretaker_notes || '');
  }, [activeReport?.id]);

  const handleUpload = async () => {
    if (!file || !selectedPatient || !title.trim()) return;
    setUploading(true);
    setError(null);
    try {
      const created = await uploadMedicalReport({
        file,
        patient_id: selectedPatient,
        title: title.trim(),
        report_type: reportType,
        report_date: reportDate || undefined,
      });
      setFile(null);
      setTitle('');
      setReportDate('');
      setActiveReport(created);
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (url: string, filename: string) => {
    try {
      const blob = await fetchAuthenticatedBlob(url);
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    }
  };

  const handleSaveNotes = async () => {
    if (!activeReport?.summary) return;
    const updated = await saveReportNotes(activeReport.summary.id, notesDraft);
    setActiveReport({ ...activeReport, summary: updated });
  };

  const handleReview = async () => {
    if (!activeReport?.summary) return;
    const updated = await markReportReviewed(activeReport.summary.id);
    setActiveReport({ ...activeReport, summary: updated });
  };

  const handleCompare = async () => {
    if (!compareA || !compareB || compareA === compareB) return;
    const res = await compareMedicalReports(compareA, compareB);
    setComparison(res);
  };

  const handleDelete = async (id: string) => {
    await deleteMedicalReport(id);
    if (activeReport?.id === id) setActiveReport(null);
    await loadReports();
  };

  const s = activeReport?.summary?.structured_json;

  return (
    <div className="p-6 md:p-8 flex flex-col gap-5">
      <header className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            AI Medical <span className="text-primary">Report Summarizer</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Upload PDF, DOCX, TXT, JPG, or PNG reports for traceable, non-diagnostic structured summaries
          </p>
        </div>
        <select
          value={selectedPatient}
          onChange={(e) => {
            setSelectedPatient(e.target.value);
            setActiveReport(null);
            setComparison(null);
          }}
          className="bg-bg-panel border border-primary/25 rounded-full px-4 py-2 text-xs font-mono"
        >
          {patients.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </header>

      {error && (
        <div className="p-3 rounded-xl border border-[#d94646]/40 bg-[#fdecec] text-[#9e2424] text-sm">
          {error}
        </div>
      )}

      {/* Upload Box */}
      <div className="bg-bg-panel border border-primary/20 rounded-xl p-5 space-y-3">
        <div className="text-xs font-mono font-bold uppercase text-primary flex items-center gap-2">
          <Upload size={14} /> Upload Medical Document (Max 15 MB)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            placeholder="Report title (e.g. Blood Panel)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="md:col-span-2 bg-bg-deep border border-primary/20 rounded-lg px-3 py-2 text-sm"
          />
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="bg-bg-deep border border-primary/20 rounded-lg px-3 py-2 text-sm"
          >
            <option value="blood_test">Blood Investigation</option>
            <option value="discharge">Discharge Summary</option>
            <option value="prescription">Prescription</option>
            <option value="lab">Lab Report</option>
            <option value="exam">Medical Examination</option>
            <option value="scanned">Scanned Document</option>
          </select>
          <input
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
            className="bg-bg-deep border border-primary/20 rounded-lg px-3 py-2 text-sm"
          />
          <input
            type="file"
            accept=".pdf,.docx,.txt,.jpg,.jpeg,.png,.webp"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="text-xs self-center"
          />
        </div>
        <button
          type="button"
          disabled={!file || !selectedPatient || !title.trim() || uploading}
          onClick={handleUpload}
          className="px-5 py-2 rounded-full bg-primary text-white font-mono text-xs font-bold hover:bg-primary-container disabled:opacity-50"
        >
          {uploading ? 'EXTRACTING & SUMMARIZING...' : 'UPLOAD & SUMMARIZE'}
        </button>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Report History & Search */}
        <div className="bg-bg-panel border border-primary/20 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 bg-bg-deep border border-primary/20 rounded-full px-3 py-1.5">
            <Search size={14} className="text-text-dim" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reports..."
              className="bg-transparent text-xs outline-none flex-1"
            />
          </div>

          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {reports.length === 0 ? (
              <div className="text-xs text-text-dim py-6 text-center">No medical reports uploaded yet.</div>
            ) : (
              reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setActiveReport(r)}
                  className={`w-full text-left p-3 rounded-lg border transition ${
                    activeReport?.id === r.id
                      ? 'bg-[#e3f7f2] border-[#0d6876]/55'
                      : 'bg-bg-deep border-primary/10 hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate">{r.title}</span>
                    <FileText size={14} className="text-primary shrink-0" />
                  </div>
                  <div className="text-[10px] font-mono text-text-dim mt-1">
                    {r.report_type.replace(/_/g, ' ')} • {r.report_date || new Date(r.created_at).toLocaleDateString()} • {r.extraction_method}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Compare two reports */}
          {reports.length >= 2 && (
            <div className="pt-3 border-t border-primary/15 space-y-2">
              <div className="text-[11px] font-mono font-bold text-text-dim flex items-center gap-1">
                <GitCompare size={13} /> COMPARE REPORTS
              </div>
              <select value={compareA} onChange={(e) => setCompareA(e.target.value)} className="w-full text-xs bg-bg-deep border border-primary/20 rounded px-2 py-1.5">
                <option value="">Select Report A</option>
                {reports.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
              </select>
              <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="w-full text-xs bg-bg-deep border border-primary/20 rounded px-2 py-1.5">
                <option value="">Select Report B</option>
                {reports.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
              </select>
              <button
                type="button"
                disabled={!compareA || !compareB || compareA === compareB}
                onClick={handleCompare}
                className="w-full py-1.5 rounded-full border border-primary text-primary text-xs font-mono font-bold disabled:opacity-40"
              >
                Compare Side-by-Side
              </button>
            </div>
          )}
        </div>

        {/* Summary View */}
        <div className="lg:col-span-2 bg-bg-panel border border-primary/20 rounded-xl p-5 space-y-4">
          {comparison ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold font-mono">Side-by-Side Comparison</h2>
                <button type="button" onClick={() => setComparison(null)} className="text-xs font-mono underline">Close</button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl bg-bg-deep border border-primary/15 space-y-2">
                  <div className="font-bold text-sm">{comparison.report_a.title}</div>
                  <div className="font-mono text-text-dim">Abnormal findings: <strong>{comparison.diff.abnormal_count_a}</strong></div>
                  <div><strong>Medications:</strong> {comparison.diff.medications_a.join(', ') || 'None extracted'}</div>
                  <div><strong>Conditions:</strong> {comparison.diff.conditions_a.join(', ') || 'None extracted'}</div>
                </div>
                <div className="p-4 rounded-xl bg-bg-deep border border-primary/15 space-y-2">
                  <div className="font-bold text-sm">{comparison.report_b.title}</div>
                  <div className="font-mono text-text-dim">Abnormal findings: <strong>{comparison.diff.abnormal_count_b}</strong></div>
                  <div><strong>Medications:</strong> {comparison.diff.medications_b.join(', ') || 'None extracted'}</div>
                  <div><strong>Conditions:</strong> {comparison.diff.conditions_b.join(', ') || 'None extracted'}</div>
                </div>
              </div>
              <div className="text-[11px] text-text-dim italic">{comparison.disclaimer}</div>
            </div>
          ) : !activeReport || !s ? (
            <div className="text-sm text-text-dim py-16 text-center">
              Select or upload a medical report to inspect its structured summary.
            </div>
          ) : (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-primary/15 pb-3">
                <div>
                  <h2 className="text-xl font-bold">{activeReport.title}</h2>
                  <div className="text-xs font-mono text-text-dim mt-1">
                    {activeReport.report_date || 'Date not documented'} • {activeReport.page_count} page(s) • Extracted via {activeReport.extraction_method} •{' '}
                    {activeReport.summary?.ai_generated ? 'AI-Generated Summary' : 'Rule-Based Extraction'}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeReport.summary && (
                    <button
                      type="button"
                      onClick={() => handleDownload(`/reports/summary/${activeReport.summary!.id}/pdf`, `${activeReport.title}-summary.pdf`)}
                      className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1.5 rounded-full bg-[#0d6876] text-white"
                    >
                      <Download size={13} /> Summary PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownload(activeReport.file_download_url, activeReport.original_filename)}
                    className="inline-flex items-center gap-1.5 text-xs font-mono px-3 py-1.5 rounded-full border border-primary/30"
                  >
                    Original
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(activeReport.id)}
                    className="inline-flex items-center gap-1 text-xs font-mono px-2.5 py-1.5 rounded-full border border-[#d94646]/40 text-[#a12727]"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#fef6df] border border-[#d4891a]/40 text-[#7a4f00] text-xs">
                <strong>AI Disclaimer:</strong> {s.disclaimer}
              </div>

              {s.plain_language_explanation && (
                <div>
                  <h3 className="font-mono text-xs font-bold uppercase text-primary mb-1">Plain-Language Overview</h3>
                  <p className="text-text-main leading-relaxed">{s.plain_language_explanation}</p>
                </div>
              )}

              {(s.abnormal_findings || []).length > 0 && (
                <div className="p-3.5 rounded-xl border border-[#d94646]/40 bg-[#fdecec]">
                  <h3 className="font-mono text-xs font-bold uppercase text-[#a12727] mb-2">Abnormal Findings (Flagged in Original)</h3>
                  <ul className="space-y-1 text-xs text-[#7d1818]">
                    {s.abnormal_findings!.map((f, i) => (
                      <li key={i}>• <strong>{f.finding}</strong> — {f.value} (Ref: {f.reference_range}, Page: {f.page || 'N/A'})</li>
                    ))}
                  </ul>
                </div>
              )}

              {(s.test_results || []).length > 0 && (
                <div className="overflow-x-auto">
                  <h3 className="font-mono text-xs font-bold uppercase text-primary mb-2">Test Results</h3>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-bg-deep text-left font-mono">
                        <th className="p-2 border border-primary/15">Test</th>
                        <th className="p-2 border border-primary/15">Value</th>
                        <th className="p-2 border border-primary/15">Unit</th>
                        <th className="p-2 border border-primary/15">Reference</th>
                        <th className="p-2 border border-primary/15">Flag</th>
                        <th className="p-2 border border-primary/15">Page</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.test_results!.map((r, i) => (
                        <tr key={i}>
                          <td className="p-2 border border-primary/10">{r.name}</td>
                          <td className="p-2 border border-primary/10 font-semibold">{r.value}</td>
                          <td className="p-2 border border-primary/10">{r.unit}</td>
                          <td className="p-2 border border-primary/10">{r.reference_range}</td>
                          <td className="p-2 border border-primary/10 uppercase">{r.flag}</td>
                          <td className="p-2 border border-primary/10">{r.page || 'N/A'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {[
                  ['Medical History', s.medical_history],
                  ['Current Conditions', s.current_conditions],
                  ['Medications', s.medications],
                  ['Allergies', s.allergies],
                  ["Doctor's Advice", s.doctors_advice],
                  ['Follow-up', s.follow_up],
                ].map(([label, list]) => (
                  <div key={String(label)} className="p-3 rounded-lg bg-bg-deep border border-primary/15">
                    <div className="font-mono font-bold uppercase text-text-dim mb-1">{label}</div>
                    {Array.isArray(list) && list.length > 0 ? (
                      <ul className="space-y-0.5">{list.map((x, idx) => <li key={idx}>• {String(x)}</li>)}</ul>
                    ) : (
                      <span className="text-text-dim">Not documented</span>
                    )}
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-primary/15 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold uppercase text-text-dim">Caretaker Notes</span>
                  {activeReport.summary?.doctor_reviewed ? (
                    <span className="inline-flex items-center gap-1 text-xs font-mono font-bold text-[#00414d]">
                      <CheckCircle2 size={14} /> REVIEWED
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleReview}
                      className="text-[11px] font-mono font-bold px-3 py-1 rounded-full border border-[#0d6876] text-[#00414d]"
                    >
                      Mark Reviewed
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Add personal observations or follow-up reminders..."
                  className="w-full bg-bg-deep border border-primary/20 rounded-lg p-2.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleSaveNotes}
                  className="px-4 py-1.5 rounded-full bg-primary text-white text-xs font-mono font-bold"
                >
                  Save Notes
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
