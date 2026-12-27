import type { ActivityEvent, AlertItem, FatiguePoint, MessageLog, Patient } from '../types/demo';

export const patients: Patient[] = [
  {
    id: '1',
    name: 'Sarah K.',
    age: 34,
    condition: 'ALS',
    status: 'online',
    typing: true,
    joinedAt: 'Jan 2026',
    riskScore: 82,
    fatigue: 64,
    wordsToday: 287,
    compliance: 91,
    lastSeen: 'Live now',
    room: 'A-203',
  },
  {
    id: '2',
    name: 'John D.',
    age: 56,
    condition: 'Stroke Recovery',
    status: 'offline',
    typing: false,
    joinedAt: 'Feb 2026',
    riskScore: 48,
    fatigue: 39,
    wordsToday: 118,
    compliance: 74,
    lastSeen: '27m ago',
    room: 'B-110',
  },
  {
    id: '3',
    name: 'Michael R.',
    age: 41,
    condition: 'ALS',
    status: 'online',
    typing: false,
    joinedAt: 'Dec 2025',
    riskScore: 67,
    fatigue: 52,
    wordsToday: 201,
    compliance: 88,
    lastSeen: 'Live now',
    room: 'A-105',
  },
  {
    id: '4',
    name: 'Elena M.',
    age: 29,
    condition: 'Locked-in Syndrome',
    status: 'idle',
    typing: false,
    joinedAt: 'Mar 2026',
    riskScore: 59,
    fatigue: 45,
    wordsToday: 152,
    compliance: 93,
    lastSeen: '6m ago',
    room: 'C-011',
  },
];

export const activityEvents: ActivityEvent[] = [
  {
    id: 'evt-1',
    type: 'status',
    patientId: '1',
    patient: 'Sarah K.',
    content: 'Face tracker calibrated and cursor stabilization active.',
    time: 'Just now',
  },
  {
    id: 'evt-2',
    type: 'message',
    patientId: '3',
    patient: 'Michael R.',
    content: 'Requested medication reminder for 2:00 PM.',
    time: '3m ago',
  },
  {
    id: 'evt-3',
    type: 'alert',
    patientId: '1',
    patient: 'Sarah K.',
    content: 'High fatigue detected during prolonged typing session.',
    time: '14m ago',
  },
  {
    id: 'evt-4',
    type: 'status',
    patientId: '4',
    patient: 'Elena M.',
    content: 'Session paused automatically due to inactivity threshold.',
    time: '24m ago',
  },
  {
    id: 'evt-5',
    type: 'message',
    patientId: '2',
    patient: 'John D.',
    content: 'Can I have some water, please?',
    time: '31m ago',
  },
];

export const alerts: AlertItem[] = [
  {
    id: 'al-1',
    patientId: '1',
    patient: 'Sarah K.',
    severity: 'critical',
    title: 'Fatigue Spike',
    details: 'Fatigue index rose from 51 to 74 in 8 minutes.',
    createdAt: '10:54 AM',
    acknowledged: false,
  },
  {
    id: 'al-2',
    patientId: '2',
    patient: 'John D.',
    severity: 'warning',
    title: 'Device Offline',
    details: 'Tracker feed disconnected. Last valid frame was 27 minutes ago.',
    createdAt: '10:29 AM',
    acknowledged: false,
  },
  {
    id: 'al-3',
    patientId: '4',
    patient: 'Elena M.',
    severity: 'info',
    title: 'Session Paused',
    details: 'Auto-pause triggered after sustained no-input interval.',
    createdAt: '10:12 AM',
    acknowledged: true,
  },
];

export const aggregateAnalytics: FatiguePoint[] = [
  { time: '08:00', fatigue: 24, words: 17 },
  { time: '10:00', fatigue: 38, words: 49 },
  { time: '12:00', fatigue: 57, words: 31 },
  { time: '14:00', fatigue: 46, words: 62 },
  { time: '16:00', fatigue: 72, words: 19 },
  { time: '18:00', fatigue: 53, words: 41 },
];

export const patientAnalyticsById: Record<string, FatiguePoint[]> = {
  '1': [
    { time: '08:00', fatigue: 28, words: 21 },
    { time: '10:00', fatigue: 42, words: 54 },
    { time: '12:00', fatigue: 58, words: 36 },
    { time: '14:00', fatigue: 66, words: 61 },
    { time: '16:00', fatigue: 71, words: 45 },
    { time: '18:00', fatigue: 64, words: 70 },
  ],
  '2': [
    { time: '08:00', fatigue: 20, words: 8 },
    { time: '10:00', fatigue: 30, words: 21 },
    { time: '12:00', fatigue: 40, words: 23 },
    { time: '14:00', fatigue: 44, words: 31 },
    { time: '16:00', fatigue: 39, words: 18 },
    { time: '18:00', fatigue: 35, words: 17 },
  ],
  '3': [
    { time: '08:00', fatigue: 26, words: 14 },
    { time: '10:00', fatigue: 34, words: 33 },
    { time: '12:00', fatigue: 47, words: 41 },
    { time: '14:00', fatigue: 52, words: 56 },
    { time: '16:00', fatigue: 58, words: 38 },
    { time: '18:00', fatigue: 52, words: 48 },
  ],
  '4': [
    { time: '08:00', fatigue: 18, words: 11 },
    { time: '10:00', fatigue: 24, words: 23 },
    { time: '12:00', fatigue: 36, words: 28 },
    { time: '14:00', fatigue: 41, words: 44 },
    { time: '16:00', fatigue: 48, words: 29 },
    { time: '18:00', fatigue: 45, words: 33 },
  ],
};

export const patientMessageLogById: Record<string, MessageLog[]> = {
  '1': [
    { id: 'm1', time: '09:42', from: 'patient', text: 'Need to reposition my headrest, please.' },
    { id: 'm2', time: '09:44', from: 'caretaker', text: 'Understood. Team member is on the way.' },
    { id: 'm3', time: '10:14', from: 'system', text: 'Detected elevated blink rate and neck drift.' },
    { id: 'm4', time: '10:19', from: 'patient', text: 'Pain level is manageable now.' },
  ],
  '2': [
    { id: 'm5', time: '10:03', from: 'patient', text: 'Can I get water?' },
    { id: 'm6', time: '10:04', from: 'caretaker', text: 'Bringing it now.' },
  ],
  '3': [
    { id: 'm7', time: '09:10', from: 'patient', text: 'Please set reminder for medication.' },
    { id: 'm8', time: '09:11', from: 'system', text: 'Reminder set for 2:00 PM.' },
  ],
  '4': [
    { id: 'm9', time: '08:35', from: 'system', text: 'Session resumed after calibration check.' },
  ],
};

export const kpis = {
  activePatients: patients.filter((p) => p.status === 'online').length,
  criticalAlerts: alerts.filter((a) => a.severity === 'critical' && !a.acknowledged).length,
  avgCompliance: Math.round(
    patients.reduce((acc, p) => acc + p.compliance, 0) / patients.length,
  ),
  avgFatigue: Math.round(
    patients.reduce((acc, p) => acc + p.fatigue, 0) / patients.length,
  ),
};
