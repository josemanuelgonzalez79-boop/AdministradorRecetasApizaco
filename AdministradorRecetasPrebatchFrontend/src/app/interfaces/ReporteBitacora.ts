/** Datos del avance histórico y señales de ciclo registradas en SCADA. */
export interface ReportLogItem {
  processId: number;
  position: number;
  step: number;
  updateTime: string;
  manual: boolean;
  waterConfigured: number | null;
  unitName: string | null;
  cycleNumber: number | null;
  actualWaterKg: number | null;
  metaKg: number | null;
  durationSeconds: number | null;
  /** Segundos desde el evento anterior del mismo ciclo físico. */
  intervalSeconds?: number | null;
  eventCode?: string | null;
  waterAccumLiters?: number | null;
  source?: 'progress' | 'cycle';
}

/** Resumen por posición visual, calculado en PostgreSQL. */
export interface PositionCycleSummary {
  position: number;
  cyclesCompleted: number;
  cyclesOpen?: number;
  durationSeconds: number | null;
}

