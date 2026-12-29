import { A11yModule } from '@angular/cdk/a11y';
import { HistoricoPdfService } from './historico-pdf.service';
import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, OnDestroy, OnInit, Output, ViewChild, ElementRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { ReporteService } from '../../services/components/procesos.service';
import { enviroment } from '../../../../enviroments/enviroment';

import { ClaveMetrica, EstadoFolio, FiltroFolios, ProcesoDetalle, FilaFolio, ResumenMetrica, METRICAS, ESTADOS, REFERENCIA,
  resumir, graficaCantidades, graficaDesviaciones, indicadoresOperacion, textoMuestra, variacion, textoNumero, textoDiferencia, textoPorcentaje, etiquetaPeriodo } from './historico-resumen';

type Rango = '90d' | '12m' | 'todo';
type ClaveOrden = 'folio' | 'fecha' | 'tanque' | 'meta' | 'real' | 'diferencia';
interface RecetaOpcion { id: string; nombre: string; total: number; }

@Component({
  selector: 'app-analisis-historico',
  standalone: true,
  imports: [CommonModule, FormsModule, A11yModule],
  templateUrl: './analisis-historico.component.html',
  styleUrls: ['./analisis-historico.component.scss']
})
export class AnalisisHistoricoComponent implements OnInit, OnDestroy {
  @Output() cerrarModulo = new EventEmitter<void>();
  @Output() abrirModulo = new EventEmitter<string>();

  private readonly reportes = inject(ReporteService);
  private readonly http = inject(HttpClient);
  private catalogoSub?: Subscription;
  private detalleSub?: Subscription;

  readonly metricas = METRICAS;
  readonly estados = ESTADOS;
  readonly referencia = REFERENCIA;
  rango: Rango = '12m';
  recetaSeleccionada = '';
  tanqueSeleccionado = '';
  metricaSeleccionada: ClaveMetrica = 'mass';
  catalogo: RecetaOpcion[] = [];
  tanques: string[] = [];
  procesos: ProcesoDetalle[] = [];
  filtrados: ProcesoDetalle[] = [];
  cargandoCatalogo = false;
  cargandoDetalle = false;
  errorCatalogo = '';
  errorDetalle = '';
  resultadoLimitado = false;
  ultimoRango = '';
  vista: 'resumen' | 'folios' = 'resumen';
  modoGrafica: 'cantidad' | 'diferencia' = 'cantidad';
  folioObservado:number|null=null;
  @ViewChild('contenido') private contenido?:ElementRef<HTMLElement>;
  filtroFolios: FiltroFolios = 'todos';
  buscarFolio = '';
  pagina = 1;
  readonly porPagina = 12;
  campoOrden: ClaveOrden = 'fecha';
  direccionOrden: 1 | -1 = -1;
  private readonly pdf = inject(HistoricoPdfService);
  generando = false;
  errorPdf = '';
  resumen = resumir([], METRICAS[0]);
  resumentodas = METRICAS.map(m=>({metrica:m, resumen:resumir([],m)}));
  tabla: FilaFolio[] = [];
  readonly textoNumero = textoNumero;
  readonly textoDiferencia = textoDiferencia;
  readonly textoPorcentaje = textoPorcentaje;
  readonly etiquetaPeriodo = etiquetaPeriodo;
  readonly columnas: readonly {id:ClaveOrden;nombre:string}[] = [
    {id:'folio',nombre:'Folio'},{id:'fecha',nombre:'Inicio'},{id:'tanque',nombre:'Tanque'},
    {id:'meta',nombre:'Programado'},{id:'real',nombre:'Reportado'},{id:'diferencia',nombre:'Diferencia'}
  ];
  ngOnInit(): void { this.consultarCatalogo(); }

  ngOnDestroy(): void {
    this.catalogoSub?.unsubscribe();
    this.detalleSub?.unsubscribe();
  }

  @HostListener('document:keydown.escape')
  cerrarConEscape(): void { this.cerrarModulo.emit(); }

  cerrar(): void { this.cerrarModulo.emit(); }

  verProcesos(): void {
    this.abrirModulo.emit('disolucion');
  }

  cambiarRango(rango: Rango): void {
    if (this.rango === rango) return;
    this.rango = rango;
    this.consultarCatalogo();
  }

  get opcionActual(): RecetaOpcion | undefined {
    return this.catalogo.find(r => r.id === this.recetaSeleccionada);
  }

  get metricaActual() { return METRICAS.find(m=>m.id===this.metricaSeleccionada) ?? METRICAS[0]; }
  get cargando(): boolean { return this.cargandoCatalogo || this.cargandoDetalle; }
  get totalPaginas(): number { return Math.max(1,Math.ceil(this.tabla.length/this.porPagina)); }
  get filasTabla(): FilaFolio[] { return this.tabla.slice((this.pagina-1)*this.porPagina,this.pagina*this.porPagina); }
  private cacheResumen?:ResumenMetrica;
  private cacheGraficas={cantidad:graficaCantidades(this.resumen),diferencia:graficaDesviaciones(this.resumen),operacion:indicadoresOperacion(this.resumen)};
  private actualizarGraficas(){
    if(this.cacheResumen!==this.resumen){
      this.cacheResumen=this.resumen;
      this.cacheGraficas={cantidad:graficaCantidades(this.resumen),diferencia:graficaDesviaciones(this.resumen),operacion:indicadoresOperacion(this.resumen)};

    }
    return this.cacheGraficas;
  }
  get grafica(){return this.actualizarGraficas().cantidad;}
  get desviaciones(){return this.actualizarGraficas().diferencia;}
  get operacion(){return this.actualizarGraficas().operacion;}
  get observado(){const filas=this.grafica.filas;return filas.find(f=>f.proceso.processId===this.folioObservado)??filas[filas.length-1]??null;}
  get observadoId():number|null {return this.observado?.proceso.processId??null;}
  get tasaDatos(){return this.porcentaje(this.resumen.comparables,this.resumen.total);}
  get tasaDiferencias(){return this.resumen.comparables?this.porcentaje(this.resumen.conteos.alta,this.resumen.comparables):null;}
  verFolio(id:number){this.mostrarFolios();this.consultarFolio('#'+id);}

  get coberturaTexto():string { return textoMuestra(this.resumen,this.metricaActual); }
  get dona():string {
    let pos=0;
    if(!this.resumen.comparables)return 'var(--pista)';
    return 'conic-gradient('+ESTADOS.filter(e=>e.id!=='sinDatos').map(e=>{const inicio=pos;pos+=this.porcentaje(this.resumen.conteos[e.id],this.resumen.comparables);return this.colorEstado(e.id)+' '+inicio+'% '+pos+'%';}).join(',')+')';
  }
  get actividadCronologica(){return [...this.resumen.actividad].reverse();}
  get diferenciaPct():number|null { return variacion(this.resumen.mediaMeta,this.resumen.mediaReal); }
  get maxActividad(): number { return Math.max(1,...this.resumen.actividad.map(g=>g.total)); }
  get maxTanques(): number { return Math.max(1,...this.resumen.tanques.map(g=>g.total)); }
  get maxComparacion(): number { return Math.max(1,this.resumen.mediaMeta??0,this.resumen.mediaReal??0); }
  get diferenciaPromedio(): number | null {
    return this.resumen.mediaReal==null||this.resumen.mediaMeta==null?null:this.resumen.mediaReal-this.resumen.mediaMeta;
  }
  get recientes(): FilaFolio[] { return this.resumen.filas.filter(f=>f.porcentaje!==null).slice(0,6).reverse(); }
  get maxDesviacion():number { return Math.max(5,...this.recientes.map(f=>Math.abs(f.porcentaje??0))); }
  colorEstado(id:EstadoFolio):string { return 'var(--estado-'+id+','+(ESTADOS.find(e=>e.id===id)?.color??'#98a9b4')+')'; }
  get desdeFila(): number { return this.tabla.length?(this.pagina-1)*this.porPagina+1:0; }
  get hastaFila(): number { return Math.min(this.pagina*this.porPagina,this.tabla.length); }
  porcentaje(n:number,total:number): number { return total ? 100*n/total:0; }
  anchoCantidad(n:number|null,max:number): number { return n == null ? 0 : Math.min(100,Math.max(0,n/max*100)); }
  etiquetaEstado(id:EstadoFolio): string { return ESTADOS.find(e=>e.id===id)?.nombre??id; }
  seleccionarMetrica(id:ClaveMetrica):void {
    this.folioObservado=null;
    this.metricaSeleccionada=id; this.resumen=resumir(this.filtrados,this.metricaActual);
    this.filtroFolios='todos'; this.buscarFolio=''; this.actualizarTabla();
  }
  mostrarFolios(filtro:FiltroFolios='todos'):void {
    this.vista='folios'; this.filtroFolios=filtro;this.buscarFolio='';this.actualizarTabla();
    this.contenido?.nativeElement.scrollTo({top:0});
  }
  cambiarFiltroFolios(filtro:FiltroFolios):void { this.filtroFolios=filtro;this.actualizarTabla(); }
  consultarFolio(texto:string):void {this.buscarFolio=texto;this.actualizarTabla();}
  ordenar(campo:ClaveOrden):void {
    if(this.campoOrden===campo)this.direccionOrden=this.direccionOrden===1?-1:1;
    else{this.campoOrden=campo;this.direccionOrden=campo==='tanque'?1:-1;}
    this.actualizarTabla();
  }
  actualizarTabla():void {
    const exacta=this.buscarFolio.trim().startsWith('#');
    const busqueda=this.buscarFolio.trim().replace(/^#/,'');
    const k=this.campoOrden;
    const val=(f:FilaFolio):string|number|null=>k==='folio'?f.proceso.processId:k==='fecha'?f.proceso.startTime:k==='tanque'?f.proceso.tankName:k==='diferencia'?f.porcentaje:f[k];
    this.tabla=this.resumen.filas.filter(f=>(this.filtroFolios==='todos'||(this.filtroFolios==='comparables'&&f.estado!=='sinDatos')||f.estado===this.filtroFolios)&&(!busqueda||(exacta?String(f.proceso.processId)===busqueda:String(f.proceso.processId).includes(busqueda)))).sort((a,b)=>{
      const av=val(a),bv=val(b);
      if(av==null&&bv==null)return 0;
      if(av==null)return 1;
      if(bv==null)return -1;
      return this.direccionOrden*(typeof av==='number'&&typeof bv==='number'?av-bv:String(av).localeCompare(String(bv),'es',{numeric:true}));
    });
    this.pagina=1;
  }
  seleccionarTanque():void { this.folioObservado=null; this.recalcular(); }
  consultarCatalogo(): void {
    this.catalogoSub?.unsubscribe();
    this.detalleSub?.unsubscribe();
    this.cargandoCatalogo = true;
    this.cargandoDetalle = false;
    this.errorCatalogo = '';
    this.errorPdf = "";
    this.errorDetalle = '';
    this.resultadoLimitado = false;
    this.procesos = [];
    this.filtrados = [];
    this.recalcular();

    const periodo = this.fechasRango();
    this.ultimoRango = `${periodo.desde} a ${periodo.hasta}`;
    const inicio = `${periodo.desde} 00:00:00`;
    const fin = `${periodo.hasta} 23:59:59`;

    this.catalogoSub = this.reportes.datosReporte(inicio, fin).subscribe({
      next: (respuesta: any) => {
        this.cargandoCatalogo = false;
        if (!Array.isArray(respuesta?.data)) {
          this.catalogo = [];
          this.errorCatalogo = 'No fue posible obtener el catálogo de recetas del período.';
          return;
        }
        const mapa = new Map<string, { nombre: string; folios: Set<number> }>();
        for (const item of respuesta.data as any[]) {
          const id = String(item?.recipeId ?? item?.recipe_id ?? '').trim();
          const folio = Number(item?.processId ?? item?.process_id);
          if (!id || !Number.isFinite(folio) || folio <= 0) continue;
          const nombre = String(item?.name ?? id).trim() || id;
          const anterior = mapa.get(id) ?? { nombre, folios: new Set<number>() };
          anterior.folios.add(folio);
          mapa.set(id, anterior);
        }
        this.catalogo = Array.from(mapa.entries())
          .map(([id, value]) => ({ id, nombre: value.nombre, total: value.folios.size }))
          .sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, 'es'));
        if (!this.catalogo.some(r => r.id === this.recetaSeleccionada)) {
          this.recetaSeleccionada = this.catalogo[0]?.id ?? '';
        }
        this.tanqueSeleccionado = '';
        if (this.recetaSeleccionada) this.consultarDetalle();
      },
      error: () => {
        this.cargandoCatalogo = false;
        this.catalogo = [];
        this.errorCatalogo = 'No se pudo consultar el historial. Revisa tu conexión con el servidor.';
      }
    });
  }

  consultarDetalle(): void {
    this.detalleSub?.unsubscribe();
    this.errorDetalle = '';
    this.cargandoDetalle = true;
    this.resultadoLimitado = false;
    this.procesos = [];
    this.filtrados = [];
    this.tanques = [];
    this.tanqueSeleccionado = '';
    this.recalcular();
    if (!this.recetaSeleccionada) {
      this.cargandoDetalle = false;
      return;
    }
    const periodo = this.fechasRango();
    const url = `${enviroment.apiUrl}/api/v1/recetPrebatch/reportAnalysis`;
    this.detalleSub = this.http.post<{ data: any[]; limited: boolean; maxRows: number }>(url, {
      desde: periodo.desde,
      hasta: periodo.hasta,
      recipeId: this.recetaSeleccionada
    }).subscribe({
      next: (respuesta) => {
        this.cargandoDetalle = false;
        if (!Array.isArray(respuesta?.data)) {
          this.errorDetalle = 'El servidor no devolvió información válida del análisis.';
          return;
        }
        const unicos = new Map<number, ProcesoDetalle>();
        for (const item of respuesta.data) {
          const procesado = this.mapearProceso(item);
          if (procesado && !unicos.has(procesado.processId)) {
            unicos.set(procesado.processId, procesado);
          }
        }
        this.procesos = [...unicos.values()]
          .sort((a, b) => b.startTime.localeCompare(a.startTime) || b.processId - a.processId);
        this.tanques = [...new Set(this.procesos.map(p => p.tankName))]
          .sort((a, b) => a.localeCompare(b, 'es'));
        this.resultadoLimitado = Boolean(respuesta.limited);
        this.recalcular();
      },
      error: () => {
        this.cargandoDetalle = false;
        this.errorDetalle = 'Error al consultar los detalles. Comprueba que el backend actualizado esté ejecutándose.';
      }
    });
  }

  private mapearProceso(r: any): ProcesoDetalle | null {
    const processId = Number(r?.processId);
    if (!Number.isInteger(processId) || processId <= 0 || !r?.startTime) return null;
    const num = (v: unknown): number | null => {
      if (v == null || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    return {
      processId,
      startTime: String(r.startTime).replace(' ', 'T'),
      finishTime: String(r.finishTime ?? '').replace(' ', 'T'),
      prebatch: Number(r.prebatch ?? 0),
      recipeId: String(r.recipeId ?? ''),
      name: String(r.name ?? ''),
      tankName: String(r.tankName ?? '').trim() || 'Sin identificar',
      units: num(r.units),
      massSetpoint: num(r.massSetpoint),
      massAccum: num(r.massAccum),
      volumeSetpoint: num(r.volumeSetpoint),
      volumeAccum: num(r.volumeAccum),
      waterSetpoint: num(r.waterSetpoint),
      waterAccum: num(r.waterAccum),
      sucroseSetpoint: num(r.sucroseSetpoint),
      sucroseAccum: num(r.sucroseAccum),
      fructoseSetpoint: num(r.fructoseSetpoint),
      fructoseAccum: num(r.fructoseAccum)
    };
  }

  private recalcular():void {
    this.filtrados=this.tanqueSeleccionado?this.procesos.filter(p=>p.tankName===this.tanqueSeleccionado):[...this.procesos];
    this.resumen=resumir(this.filtrados,this.metricaActual);
    this.resumentodas=METRICAS.map(m=>({metrica:m,resumen:resumir(this.filtrados,m)}));
    this.filtroFolios='todos'; this.buscarFolio=''; this.actualizarTabla();
  }
  variacionMasa(p:ProcesoDetalle):number|null { return variacion(p.massSetpoint,p.massAccum); }
  private fechasRango(): { desde: string; hasta: string } {
    const hoy = new Date();
    const desde = new Date(hoy);
    if (this.rango === '90d') desde.setDate(desde.getDate() - 89);
    else if (this.rango === '12m') desde.setFullYear(desde.getFullYear() - 1);
    else desde.setFullYear(2000, 0, 1);
    const fecha = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { desde: fecha(desde), hasta: fecha(hoy) };
  }

  cambiarPagina(delta: number): void {
    this.pagina = Math.max(1, Math.min(this.totalPaginas, this.pagina + delta));
  }

  async exportarPdf():Promise<void> {
    if(this.generando||this.cargando||!this.filtrados.length)return;
    this.generando=true;this.errorPdf='';
    try {
      await this.pdf.descargar({id:this.recetaSeleccionada,receta:this.opcionActual?.nombre||this.recetaSeleccionada,
        periodo:this.ultimoRango,tanque:this.tanqueSeleccionado||'Todos los tanques',limitado:this.resultadoLimitado,
        metrica:this.metricaActual,resumen:this.resumen,todas:this.resumentodas});
    } catch {this.errorPdf='No se pudo generar el PDF. Vuelve a intentarlo.';}
    finally{this.generando=false;}
  }
  exportarCsv(): void {
    if (!this.filtrados.length) return;
    const cabecera = ['Folio','Fecha','Receta','Tanque','Masa meta (kg)','Masa reportada (kg)',
      'Diferencia masa (%)','Agua meta (kg)','Agua reportada (kg)','Volumen meta (L)',
      'Volumen reportado (L)','Sacarosa meta (kg)','Sacarosa reportada (kg)',
      'Fructosa meta (kg)','Fructosa reportada (kg)'];
    const celda = (x: unknown): string => {
      if (x == null) return '';
      // Evitar que Excel interprete textos provenientes de la BD como formulas.
      const bruto = String(x);
      const seguro = typeof x === 'string' && /^[=+@\-\t\r]/.test(bruto) ? `\'${bruto}` : bruto;
      return `"${seguro.replace(/"/g, '""')}"`;
    };
    const lineas = this.filtrados.map(p => [p.processId, p.startTime, p.recipeId, p.tankName,
      p.massSetpoint, p.massAccum, this.variacionMasa(p), p.waterSetpoint, p.waterAccum,
      p.volumeSetpoint, p.volumeAccum, p.sucroseSetpoint, p.sucroseAccum,
      p.fructoseSetpoint, p.fructoseAccum].map(celda).join(';'));
    const csv = '\ufeff' + [cabecera.map(celda).join(';'), ...lineas].join('\r\n');
    const enlace = document.createElement('a');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    enlace.href = url;
    enlace.download = `analisis-receta-${this.recetaSeleccionada.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(url);
  }
}


