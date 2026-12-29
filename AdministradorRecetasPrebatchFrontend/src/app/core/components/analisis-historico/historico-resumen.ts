/** Cálculos de presentación. Nunca modifican los registros recibidos. */
export type ClaveMetrica = 'mass' | 'water' | 'volume' | 'sucrose' | 'fructose';
export type EstadoFolio = 'cerca' | 'moderada' | 'alta' | 'sinDatos';
export type FiltroFolios = EstadoFolio | 'todos' | 'comparables';

export interface ProcesoDetalle {
  processId: number;
  startTime: string;
  finishTime: string;
  prebatch: number;
  recipeId: string;
  name: string;
  tankName: string;
  units: number | null;
  massSetpoint: number | null;
  massAccum: number | null;
  volumeSetpoint: number | null;
  volumeAccum: number | null;
  waterSetpoint: number | null;
  waterAccum: number | null;
  sucroseSetpoint: number | null;
  sucroseAccum: number | null;
  fructoseSetpoint: number | null;
  fructoseAccum: number | null;
}
export interface MetricaDef {
  id: ClaveMetrica;
  nombre: string;
  unidad: string;
  meta: keyof ProcesoDetalle;
  real: keyof ProcesoDetalle;
}
export const METRICAS: readonly MetricaDef[] = [
  {id:'mass', nombre:'Masa', unidad:'kg', meta:'massSetpoint', real:'massAccum'},
  {id:'water', nombre:'Agua', unidad:'kg', meta:'waterSetpoint', real:'waterAccum'},
  {id:'volume', nombre:'Volumen', unidad:'L', meta:'volumeSetpoint', real:'volumeAccum'},
  {id:'sucrose', nombre:'Sacarosa', unidad:'kg', meta:'sucroseSetpoint', real:'sucroseAccum'},
  {id:'fructose', nombre:'Fructosa', unidad:'kg', meta:'fructoseSetpoint', real:'fructoseAccum'}
];
// Referencias de análisis, heredadas de la versión anterior. No son límites de calidad.
export const REFERENCIA = { cerca: 2, moderada: 5 } as const;
export const ESTADOS: readonly {id: EstadoFolio; nombre: string; limite: string; color: string}[] = [
  {id:'cerca', nombre:'Cerca de lo programado', limite:'Hasta 2 %', color:'#16816e'},
  {id:'moderada', nombre:'Diferencia moderada', limite:'Más de 2 y hasta 5 %', color:'#c68b28'},
  {id:'alta', nombre:'Diferencia grande', limite:'Más de 5 %', color:'#b75242'},
  {id:'sinDatos', nombre:'Datos insuficientes', limite:'No se pudo comparar', color:'#98a9b4'}
];

export interface FilaFolio {
  proceso: ProcesoDetalle;
  meta: number | null;
  real: number | null;
  diferencia: number | null;
  porcentaje: number | null;
  estado: EstadoFolio;
  motivo: string;
}
export interface Grupo {
  nombre: string;
  total: number;
  comparables: number;
  cerca: number;
  moderada: number;
  alta: number;
  sinDatos: number;
}
export interface ResumenMetrica {
  total: number;
  comparables: number;
  sinRegistro: number;
  sinMeta: number;
  conteos: Record<EstadoFolio,number>;
  mediaMeta: number | null;
  mediaReal: number | null;
  filas: FilaFolio[];
  tanques: Grupo[];
  actividad: Grupo[];
  periodosTotales: number;
  periodoUnidad: 'mes' | 'año';
}
export function numero(p: ProcesoDetalle, campo: keyof ProcesoDetalle): number | null {
  const v = p[campo];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
export function variacion(meta: number | null, real: number | null): number | null {
  if (meta == null || real == null || meta <= 0) return null;
  const v = (real - meta) / meta * 100;
  return Number.isFinite(v) ? v : null;
}
export function clasificar(v: number | null): EstadoFolio {
  if (v == null) return 'sinDatos';
  const abs = Math.abs(v);
  // Evitar que los errores de coma flotante en 2 y 5 % cambien de categoría.
  return abs <= REFERENCIA.cerca + 1e-9 ? 'cerca' :
    abs <= REFERENCIA.moderada + 1e-9 ? 'moderada' : 'alta';
}
export function evaluar(p: ProcesoDetalle, m: MetricaDef): FilaFolio {
  const meta = numero(p,m.meta), real = numero(p,m.real);
  const porcentaje = variacion(meta,real);
  const dif = porcentaje == null ? null : (real as number) - (meta as number);
  return {proceso:p,meta,real,diferencia:dif,porcentaje,estado:clasificar(porcentaje),
    motivo:real==null?'No hay cantidad reportada':meta==null||meta<=0?'Sin cantidad programada mayor que cero':porcentaje==null?'Dato fuera de rango numérico':''};
}
function agrupar(filas: readonly FilaFolio[], clave: (f: FilaFolio)=>string): Grupo[] {
  const grupos = new Map<string,Grupo>();
  for (const fila of filas) {
    const nombre = clave(fila);
    const g = grupos.get(nombre) ?? {nombre,total:0,comparables:0,cerca:0,moderada:0,alta:0,sinDatos:0};
    g.total++; g[fila.estado]++;
    if (fila.estado !== 'sinDatos') g.comparables++;
    grupos.set(nombre,g);
  }
  return [...grupos.values()];
}
function periodo(f: FilaFolio): string {
  return /^\d{4}-\d{2}/.test(f.proceso.startTime) ? f.proceso.startTime.slice(0,7) : 'Sin fecha';
}
export function resumir(procesos: readonly ProcesoDetalle[], m: MetricaDef): ResumenMetrica {
  const filas = procesos.map(p=>evaluar(p,m));
  const validas = filas.filter(f=>f.porcentaje!==null);
  const conteos: Record<EstadoFolio,number> = {cerca:0,moderada:0,alta:0,sinDatos:0};
  filas.forEach(f=>conteos[f.estado]++);
  const sinRegistro=filas.filter(f=>f.estado==='sinDatos' && f.real===null).length;
  const sinMeta=conteos.sinDatos-sinRegistro;
  const meses = new Set(filas.map(periodo));
  const fechas = [...meses].filter(x=>x!=='Sin fecha').sort();
  const span = fechas.length>1 ? (Number(fechas[fechas.length-1].slice(0,4))-Number(fechas[0].slice(0,4)))*12 +Number(fechas[fechas.length-1].slice(5))-Number(fechas[0].slice(5)) : 0;
  const periodoUnidad=span>=12?'año':'mes';
  const actividad=agrupar(filas,f=>periodoUnidad==='año'&&periodo(f)!=='Sin fecha'?periodo(f).slice(0,4):periodo(f)).sort((a,b)=>b.nombre.localeCompare(a.nombre));
  const tanques=agrupar(filas,f=>f.proceso.tankName).sort((a,b)=>b.total-a.total||a.nombre.localeCompare(b.nombre,'es',{numeric:true}));
  const media=(campo:'meta'|'real')=>validas.length ? validas.reduce((s,f)=>s+(f[campo] as number)/validas.length,0):null;
  return {filas,total:filas.length,comparables:validas.length,conteos,sinRegistro,sinMeta,mediaMeta:media('meta'),mediaReal:media('real'),tanques,actividad:actividad.slice(0,12),periodosTotales:actividad.length,periodoUnidad};
}
export function textoNumero(valor: number | null, decimales = 0): string {
  return valor==null || !Number.isFinite(valor) ? 'Sin dato' : new Intl.NumberFormat('es-MX',{minimumFractionDigits:decimales,maximumFractionDigits:decimales}).format(valor);
}
export function textoDiferencia(valor: number | null, unidad: string): string {
  if (valor==null || !Number.isFinite(valor)) return 'Sin comparación';
  if (valor===0) return 'Igual a la meta';
  if (Math.abs(valor)<0.005) return 'Igual a la meta (redondeado)';
  return textoNumero(Math.abs(valor),2)+' '+unidad+(valor>0?' de más':' de menos');
}
export function textoPorcentaje(v: number | null): string {
  return v==null?'Sin comparación':(v>0?'+':'')+textoNumero(v,2)+' %';
}
export function etiquetaPeriodo(s: string): string {
  if(!/^\d{4}-\d{2}$/.test(s)) return s;
  const meses=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  return (meses[Number(s.slice(5))-1]??s.slice(5))+' '+s.slice(0,4);
}

/** Eje compartido por las gráficas. Etiquetas por folio, no intervalos de tiempo. */
export function graficaCantidades(r: ResumenMetrica) {
  const filas = r.filas.filter(f=>f.porcentaje!==null).slice(0,12).reverse();
  const valores=filas.flatMap(f=>[f.meta!,f.real!]);
  const inferior=Math.min(0,...valores), superior=Math.max(1,...valores);
  const rango=superior-inferior;
  const pasoBruto=rango/4;
  const potencia=Math.pow(10,Math.floor(Math.log10(pasoBruto)));
  const paso=([1,2,2.5,5,10].find(n=>n*potencia>=pasoBruto)??10)*potencia;
  const min=Math.floor(inferior/paso)*paso, max=Math.ceil(superior/paso)*paso;
  const y=(v:number)=>132-110*(v-min)/(max-min);
  const cero=y(0);
  const ancho=560/Math.max(1,filas.length);
  const puntos=filas.map((f,i)=>{
    const x=84+ancho*(i+.5);
    const ym=y(f.meta!),yr=y(f.real!);
    return {f,x,ym,yr,metaY:Math.min(cero,ym),realY:Math.min(cero,yr),metaH:Math.abs(cero-ym),realH:Math.abs(cero-yr)};
  });
  const marcas=Array.from({length:Math.round((max-min)/paso)+1},(_,i)=>({valor:min+i*paso,y:y(min+i*paso)}));
  return {filas,puntos,marcas,cero,barra:Math.min(20,ancho*.33)};
}
export function textoMuestra(r:ResumenMetrica,m:MetricaDef):string {
  return textoNumero(r.comparables)+' de '+textoNumero(r.total)+' preparaciones tienen ambos valores de '+m.nombre.toLowerCase()+': cantidad programada mayor que cero y cantidad reportada. Los promedios se calculan con esas preparaciones.';
}

/** Diferencia porcentual por folio, con referencia simétrica y cero explícito. */
export function graficaDesviaciones(r: ResumenMetrica) {
  const filas=r.filas.filter(f=>f.porcentaje!==null).slice(0,12).reverse();
  const maximo=Math.max(5,...filas.map(f=>Math.abs(f.porcentaje!)));
  const base=Math.pow(10,Math.floor(Math.log10(maximo)));
  const max=([1,2,5,10].find(v=>v*base>=maximo)??10)*base;
  const y=(v:number)=>78-56*(v/max);
  const ancho=560/Math.max(1,filas.length);
  const puntos=filas.map((f,i)=>({f,x:84+ancho*(i+.5),y:y(f.porcentaje!),alto:Math.abs(y(f.porcentaje!)-78)}));
  const marcas=[max,max/2,0,-max/2,-max].map(valor=>({valor,y:y(valor)}));
  return {filas,puntos,marcas,barra:Math.min(28,ancho*.54),bandaY:y(2),bandaH:y(-2)-y(2),limiteSuperior:y(5),limiteInferior:y(-5)};
}
export function indicadoresOperacion(r:ResumenMetrica) {
  const filas=r.filas.filter(f=>f.porcentaje!==null);
  return {
    arriba:filas.filter(f=>f.porcentaje!>0).length,
    abajo:filas.filter(f=>f.porcentaje!<0).length,
    iguales:filas.filter(f=>f.porcentaje===0).length,
    mayores:[...filas].sort((a,b)=>Math.abs(b.porcentaje!)-Math.abs(a.porcentaje!)).slice(0,5)
  };
}
