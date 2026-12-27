export type PatientStatus = 'online' | 'offline' | 'idle';

export interface Patient {
  id: string;
  name: string;
  age: number;
  condition: string;
  status: PatientStatus;
  typing: boolean;
  joinedAt: string;
  riskScore: number;
  fatigue: number;
  wordsToday: number;
  compliance: number;
  lastSeen: string;
  room: string;
}

export interface ActivityEvent {
  id: string;
  type: 'message' | 'alert' | 'status';
  patientId: string;
  patient: string;
  content: string;
  time: string;
}

export interface AlertItem {
  id: string;
  patientId: string;
  patient: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  details: string;
  createdAt: string;
  acknowledged: boolean;
}

export interface FatiguePoint {
  time: string;
  fatigue: number;
  words: number;
}

export interface MessageLog {
  id: string;
  time: string;
  from: 'patient' | 'caretaker' | 'system';
  text: string;
}
