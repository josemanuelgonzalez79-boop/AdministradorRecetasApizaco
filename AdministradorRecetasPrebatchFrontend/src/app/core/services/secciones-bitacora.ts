import type { ReportConcItem, ReportPosItem } from '../../interfaces/ReporteIndividual';
import type { ReportLogItem, PositionCycleSummary } from '../../interfaces/ReporteBitacora';

/**
 * Secciones exclusivamente nuevas para el reporte de disolución.
 * Una posición ocupa UNA sola fila en el resumen, aunque tenga varios componentes.
 * Los eventos de inicio NO significan que un ciclo haya concluido.
 */
export interface SeccionesBitacora {
  resumen: any[];
  bitacora: any[];
}

export function crearSeccionesBitacora(
  concentrados: ReportConcItem[],
  posicionesRegistradas: ReportPosItem[],
  eventos: ReportLogItem[],
  positionSummary: PositionCycleSummary[] = []
): SeccionesBitacora {
  const titulo = (text: string, id?: string) => ({
    text, id, bold: true, fontSize: 10, margin: [0, 10, 0, 4]
  });
  const columna = (text: string) => ({
    text, bold: true, color: '#344054', fillColor: '#EEF2F6'
  });
  const formato = (value: number, decimales = 2) =>
    new Intl.NumberFormat('es-MX', {
      minimumFractionDigits: decimales,
      maximumFractionDigits: decimales
    }).format(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  const duracion = (valor: number) => {
    const seg = Math.max(0, Math.round(valor));
    return `${pad(Math.floor(seg / 3600))}:${pad(Math.floor((seg % 3600) / 60))}:${pad(seg % 60)}`;
  };
  const hora = (valor: string) => /\d{2}:\d{2}:\d{2}/.exec(valor ?? '')?.[0] ?? '—';

  const componentes = new Map<number, ReportConcItem[]>();
  for (const c of concentrados) {
    if (!Number.isFinite(c.pos) || c.pos <= 0 || !c.id || c.id === '-') continue;
    const arr = componentes.get(c.pos) ?? [];
    arr.push(c);
    componentes.set(c.pos, arr);
  }

  const posiciones = new Map<number, ReportPosItem>();
  for (const p of posicionesRegistradas) {
    if (!Number.isFinite(p.position) || p.position <= 0) continue;
    const anterior = posiciones.get(p.position);
    // Algunos procesos tienen varios renglones de avance por una misma posición.
    // No sustituir el valor de agua registrado por otro renglón con cero.
    if (!anterior || (p.water > 0 && anterior.water <= 0)) {
      posiciones.set(p.position, p);
    }
  }

  const eventosPorPosicion = new Map<number, ReportLogItem[]>();
  for (const e of eventos) {
    if (!Number.isFinite(e.position) || e.position <= 0) continue;
    const arr = eventosPorPosicion.get(e.position) ?? [];
    arr.push(e);
    eventosPorPosicion.set(e.position, arr);
  }

  const ciclosPorPosicion = new Map(positionSummary.map(r => [r.position, r]));
  const numeros = [...new Set<number>([
    ...componentes.keys(), ...posiciones.keys(), ...eventosPorPosicion.keys(),
    ...ciclosPorPosicion.keys()
  ])].sort((a, b) => a - b);

  // Una posición por fila. Cada concentrado conserva su ID, descripción y
  // masa INDIVIDUAL tal como la devolvió reportConc (sin sumar ni recalcular).
  const cuerpoResumen: any[][] = [[
    columna('Pos.'), columna('Concentrados y masa'), columna('Procesamiento'),
    columna('Agua (L)'), columna('Duración acum.'), columna('Ciclos cerrados')
  ]];

  for (const pos of numeros) {
    const comps = componentes.get(pos) ?? [];
    const registro = posiciones.get(pos);
    const historial = eventosPorPosicion.get(pos) ?? [];
    const transferencias = historial.filter(e => e.step === 5);
    const resumenCiclo = ciclosPorPosicion.get(pos);
    // WT no usa el capturador legado (CaptureData ni totalWater_Position).
    // Solo sumar mediciones de cierre, no las acumuladas en cada fase.
    const ciclosWT = historial.filter(e => e.source === 'cycle' &&
      e.unitName?.trim().toUpperCase() === 'WT');
    const cierresWT = ciclosWT.filter(e => e.eventCode === 'transferred');
    const aguaWT = cierresWT.length > 0 &&
      cierresWT.length === resumenCiclo?.cyclesCompleted &&
      (resumenCiclo?.cyclesOpen ?? 0) === 0 &&
      cierresWT.every(e => e.waterAccumLiters != null &&
        Number.isFinite(e.waterAccumLiters) && e.waterAccumLiters >= 0)
      ? cierresWT.reduce((sum, e) => sum + e.waterAccumLiters!, 0) : null;
    const aguaPosicion = ciclosWT.length ? aguaWT : registro?.water;

    // NULL distingue una duración no registrada de una duración real de cero.
    // La ausencia de fila distingue un proceso antiguo de uno con cero cierres.
    const tiempo = resumenCiclo?.durationSeconds != null
      ? duracion(resumenCiclo.durationSeconds) : 'Pendiente SCADA';
    const ciclos = resumenCiclo ? String(resumenCiclo.cyclesCompleted) : 'Pendiente SCADA';
    // La vista no informa cuántos ciclos estaban planificados.
    const estado = resumenCiclo
      ? ((resumenCiclo.cyclesOpen ?? 0) > 0 ? 'En curso' : resumenCiclo.cyclesCompleted > 0 ? 'Completado' : 'Sin cierre')
      : registro?.manual ? 'Omitido'
      : transferencias.length ? 'Transferido'
      : (registro || historial.length) ? 'Registrado' : 'Sin registro';

    // Minilista dentro de una sola celda: facilita distinguir dos o más
    // concentrados en la MISMA posición sin repetir estado, agua ni ciclos.
    // La masa NO se multiplica por unidades porque se conserva el valor que
    // originalmente mostraba la tabla CONCENTRADOS.
    const detalleConcentrados: any = comps.length ? {
      table: {
        widths: ['*', 52],
        body: comps.map(c => [
          {
            stack: [
              { text: c.id, bold: true, fontSize: 7.1, color: '#885533' },
              { text: c.name || '—', fontSize: 7.7, color: '#253035' }
            ],
            margin: [0, 1, 3, 1]
          },
          {
            text: `${formato(c.mass)} kg`,
            alignment: 'right',
            noWrap: true,
            fontSize: 7.5,
            color: '#253035',
            margin: [0, 3, 0, 1]
          }
        ])
      },
      layout: {
        hLineWidth: (i: number) => i > 0 && i < comps.length ? 0.4 : 0,
        vLineWidth: () => 0,
        hLineColor: () => '#DDD9D3',
        paddingTop: () => 1,
        paddingBottom: () => 1,
        paddingLeft: () => 0,
        paddingRight: () => 0
      }
    } : { text: '—', color: '#77838F' };

    cuerpoResumen.push([
      { text: String(pos), alignment: 'center' },
      detalleConcentrados,
      { text: estado, alignment: 'center' },
      { text: aguaPosicion != null ? `${formato(aguaPosicion)} L` : '—', alignment: 'right' },
      { text: tiempo, alignment: 'center', color: tiempo === 'Pendiente SCADA' ? '#667085' : '#344054' },
      { text: ciclos, alignment: 'center', color: ciclos === 'Pendiente SCADA' ? '#667085' : '#344054' }
    ]);
  }

  if (!numeros.length) {
    cuerpoResumen.push([
      { text: 'No hay posiciones registradas para este proceso', colSpan: 6 },
      {}, {}, {}, {}, {}
    ]);
  }

  const estiloTabla = {
    hLineColor: '#D9E0E8',
    vLineColor: '#D9E0E8',
    fillColor: (i: number) => i > 0 && i % 2 === 0 ? '#FAFBFC' : null,
    paddingLeft: () => 4,
    paddingRight: () => 4,
    paddingTop: () => 4,
    paddingBottom: () => 4
  };

  const resumen: any[] = [
    titulo('POSICIONES Y CONCENTRADOS', 'resumen-titulo'),
    {
      table: {
        headerRows: 1,
        keepWithHeaderRows: 1,
        widths: [29, '*', 75, 68, 75, 61],
        dontBreakRows: true,
        body: cuerpoResumen
      },
      layout: estiloTabla,
      fontSize: 8.2,
      margin: [0, 0, 0, 2]
    },
    {
      text: 'Agua: registro por posición; para WT, litros medidos al cierre. Duración acumulada y ciclos cerrados según eventos de SCADA.',
      italics: true,
      color: '#667085',
      fontSize: 7.5,
      margin: [0, 2, 0, 2]
    }
  ];

  const rangoEvento = (e: ReportLogItem): number =>
    e.source !== 'cycle' ? 4 :
    e.eventCode === 'start' || (!e.eventCode && e.step === 1) ? 0 :
    e.eventCode === 'transferred' || (!e.eventCode && e.step === 5) ? 2 :
    e.eventCode === 'END' ? 3 : 1;
  // El paso 1 legado es una captura interna: permanece en el resumen, no en la bitácora.
  const ordenados = eventos.filter(e => e.source === 'cycle' || e.step !== 1).sort((a, b) =>
    (a.updateTime ?? '').localeCompare(b.updateTime ?? '') ||
    a.position - b.position || rangoEvento(a) - rangoEvento(b)
  );
  const variosDias = new Set(ordenados.map(e => e.updateTime?.slice(0, 10))).size > 1;

  if (!ordenados.length) {
    return {
      resumen,
      bitacora: [
        titulo('BITÁCORA DE PROCESAMIENTO', 'bitacora-titulo'),
        { text: 'Sin eventos históricos registrados para este proceso.', color: '#667085', fontSize: 8.5 }
      ]
    };
  }

  const nombresPaso: Record<number, string> = {
    2: 'Agua cargada', 3: 'Concentrados agregados',
    4: 'Agitación concluida', 5: 'Concentrados transferidos'
  };
  const nombresEvento: Record<string, string> = {
    start: 'Inicio de ciclo', pause: 'Pausa', restart: 'Reanudación / reinicio',
    AddingWater: 'Cargando agua', waterComplete: 'Agua cargada',
    concentrateAdded: 'Concentrados agregados', Preagitation: 'Preagitación',
    Agitation: 'Agitando', Agitated: 'Agitación concluida',
    Transfering: 'Transfiriendo', transferred: 'Fin de ciclo (transferido)',
    END: 'Fin de módulo'
  };
  // Intervalo desde el registro anterior del mismo ciclo; el total se distingue al cierre.
  // El agua del resumen es distinta del agua real de cada evento.
  const cuerpoBitacora: any[][] = [[
    columna('Hora'), columna('Pos.'), columna('Componente'),
    columna('Unidad'), columna('Evento'), columna('Ciclo'),
    columna('Agua acum. (L)'), columna('Desde anterior')
  ]];

  for (const e of ordenados) {
    const nombres = (componentes.get(e.position) ?? [])
      .map(c => c.name)
      .filter(Boolean)
      .join(', ') || '—';

    const intervalo = e.source === 'cycle' && e.intervalSeconds != null &&
      Number.isFinite(e.intervalSeconds) && e.intervalSeconds >= 0
      ? duracion(e.intervalSeconds) : '—';
    const cierre = e.source === 'cycle' && rangoEvento(e) === 2;
    const total = cierre && e.durationSeconds != null &&
      Number.isFinite(e.durationSeconds) && e.durationSeconds >= 0
      ? duracion(e.durationSeconds) : null;

    cuerpoBitacora.push([
      variosDias && /^\d{4}-\d{2}-\d{2}/.test(e.updateTime)
        ? { stack: [hora(e.updateTime), { text: e.updateTime.slice(8, 10) + '/' + e.updateTime.slice(5, 7), fontSize: 6.8 }] }
        : hora(e.updateTime),
      { text: String(e.position), alignment: 'center' },
      nombres,
      { text: e.unitName || '—', alignment: 'center' },
      e.source === 'cycle'
        ? (e.eventCode ? (nombresEvento[e.eventCode] ?? e.eventCode) :
          (e.step === 1 ? 'Inicio de ciclo' : 'Fin de ciclo (transferido)'))
        : (nombresPaso[e.step] ?? `Paso ${e.step}`),
      { text: e.cycleNumber == null ? 'Pendiente' : String(e.cycleNumber), alignment: 'center' },
      {
        text: e.waterAccumLiters != null && Number.isFinite(e.waterAccumLiters) && e.waterAccumLiters >= 0
          ? formato(e.waterAccumLiters) : '—',
        alignment: 'right'
      },
      total != null
        ? {
            stack: [
              { text: intervalo },
              { text: `Ciclo: ${total}`, bold: true, color: '#B42318', fontSize: 6.8, noWrap: true }
            ],
            alignment: 'right'
          }
        : { text: intervalo, alignment: 'right' }
    ]);
  }

  return {
    resumen,
    bitacora: [
      titulo('BITÁCORA DE PROCESAMIENTO', 'bitacora-titulo'),
      {
        table: {
          headerRows: 1,
          widths: [42, 25, '*', 44, 92, 33, 70, 60],
          keepWithHeaderRows: 1,
          dontBreakRows: true,
          body: cuerpoBitacora
        },
        fontSize: 7.3,
        layout: estiloTabla,
        margin: [0, 0, 0, 3]
      }
    ]
  };
}

