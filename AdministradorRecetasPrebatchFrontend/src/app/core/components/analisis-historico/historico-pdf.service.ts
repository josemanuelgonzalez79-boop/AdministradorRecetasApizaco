import { Injectable } from '@angular/core';
import type { Content, TDocumentDefinitions, TableCell } from 'pdfmake/interfaces';
import { ESTADOS, MetricaDef, ResumenMetrica, Grupo, textoNumero, textoDiferencia, textoPorcentaje, etiquetaPeriodo, graficaCantidades, graficaDesviaciones, indicadoresOperacion, textoMuestra } from './historico-resumen';

interface DatosPdf {
  id: string;
  receta: string;
  periodo: string;
  tanque: string;
  limitado: boolean;
  metrica: MetricaDef;
  resumen: ResumenMetrica;
  todas: {metrica: MetricaDef; resumen: ResumenMetrica}[];
}

@Injectable({ providedIn: 'root' })
export class HistoricoPdfService {
  async descargar(datos: DatosPdf): Promise<void> {
    const fecha = new Date();
    const [motor, fuentes] = await Promise.all([
      import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')
    ]);
    const vfs = (fuentes.default ?? fuentes) as unknown as Record<string,string>;
    const pdf = (motor.default ?? motor).createPdf(this.documento(datos,fecha), undefined, undefined, vfs);
    const nombre = datos.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dia = [fecha.getFullYear(),String(fecha.getMonth()+1).padStart(2,'0'),String(fecha.getDate()).padStart(2,'0')].join('-');
    await new Promise<void>(resolve => pdf.download('Historico_' + nombre + '_' + dia + '.pdf', resolve));
  }

  private documento(d: DatosPdf, fecha: Date): TDocumentDefinitions {
    const verde='#006c60', tinta='#203743', gris='#536673', borde='#dfe6e9', pista='#edf1f3';
    const r=d.resumen, m=d.metrica, op=indicadoresOperacion(r);
    const titulo=(text:string):Content=>({text,bold:true,fontSize:13,color:tinta,margin:[0,15,0,6]});
    const nota=(text:string):Content=>({text,color:gris,fontSize:8.5,margin:[0,5,0,5]});
    const numero=(n:number|null,dec=0)=>textoNumero(n,dec);
    const barra=(n:number,max:number,color:string,width:number):Content=>{
      const w=max>0 ? Math.max(0,Math.min(width,width*n/max)):0;
      return {canvas:[
        {type:'rect',x:0,y:0,w:width,h:8,color:pista,r:2},
        ...(w>0?[{type:'rect' as const,x:0,y:0,w,h:8,color,r:2}]:[])
      ]};
    };
    const tabla=(encabezados:string[],filas:string[][],anchos:(string|number)[],alinearDerecha:number[]=[]):Content=>({
      table:{widths:anchos,headerRows:1,dontBreakRows:true,body:[encabezados,...filas].map((fila,i)=>fila.map((text,j):TableCell=>({
        text,bold:i===0,color:i===0?gris:tinta,
        alignment:alinearDerecha.includes(j)?'right':'left',
        fillColor:i===0?pista:undefined,margin:[3,4,3,4]
      })))},
      layout:{vLineWidth:()=>0,hLineWidth:(i:number)=>i===0?0:0.5,hLineColor:()=>borde,paddingLeft:()=>0,paddingRight:()=>0}
    });
    const tarjetas=[
      {label:'Preparaciones',value:numero(r.total),detail:'Folios registrados',color:tinta},
      {label:'Con ambos datos',value:numero(r.comparables)+' / '+numero(r.total),detail:numero(r.conteos.sinDatos)+' sin datos suficientes',color:tinta},
      {label:'Cerca de lo programado',value:r.comparables?numero(r.conteos.cerca):'—',detail:'De '+numero(r.comparables)+' evaluadas',color:verde},
      {label:'Diferencia grande',value:r.comparables?numero(r.conteos.alta):'—',detail:'De '+numero(r.comparables)+' evaluadas',color:r.conteos.alta?'#a23d32':tinta}
    ];
    const diferencia=r.mediaReal!==null&&r.mediaMeta!==null?r.mediaReal-r.mediaMeta:null;
    const max=Math.max(1,r.mediaMeta??0,r.mediaReal??0);
    const segmentos:{type:'rect';x:number;y:number;w:number;h:number;color:string}[]=[];
    let x=0;
    for(const e of ESTADOS) {
      const w=r.comparables&&e.id!=='sinDatos'?523*r.conteos[e.id]/r.comparables:0;
      if(w>0)segmentos.push({type:'rect',x,y:0,w,h:11,color:e.color});
      x+=w;
    }
    const barrasGrupo=(grupos:Grupo[],porFecha:boolean):Content[]=>{
      const maximo=Math.max(1,...grupos.map(g=>g.total));
      return grupos.map(g=>({columns:[
        {text:porFecha?etiquetaPeriodo(g.nombre):g.nombre,width:105},
        {stack:[barra(g.total,maximo,'#188879',350)],width:350,margin:[0,2,0,0]},
        {text:numero(g.total),bold:true,alignment:'right',width:'*'}
      ],columnGap:8,margin:[0,3,0,3]}));
    };
    const grafica=graficaCantidades(r);
    const des=graficaDesviaciones(r);
    const svgDes='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 158" width="660" height="158">'+
      '<rect x="80" y="'+des.bandaY+'" width="570" height="'+des.bandaH+'" fill="#d9eee6"/>'+
      des.marcas.map(t=>'<line x1="80" x2="650" y1="'+t.y+'" y2="'+t.y+'" stroke="#dfe6e9"/><text x="73" y="'+(t.y+4)+'" font-size="10" text-anchor="end" fill="#536673">'+numero(t.valor,1)+'%</text>').join('')+
      [des.limiteSuperior,des.limiteInferior].map(y=>'<line x1="80" x2="650" y1="'+y+'" y2="'+y+'" stroke="#c68b28" stroke-dasharray="4 3"/>').join('')+
      '<line x1="80" x2="650" y1="78" y2="78" stroke="#536673"/>'+
      des.puntos.map(p=>'<rect x="'+(p.x-des.barra/2)+'" y="'+Math.min(p.y,78)+'" width="'+des.barra+'" height="'+(p.alto||2)+'" fill="'+(ESTADOS.find(e=>e.id===p.f.estado)?.color??'#98a9b4')+'"/><text x="'+p.x+'" y="149" font-size="10" text-anchor="middle" fill="#536673">#'+p.f.proceso.processId+'</text>').join('')+'</svg>';
    const barrasSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 158" width="660" height="158">'+
      grafica.marcas.map(t=>'<line x1="80" x2="650" y1="'+t.y+'" y2="'+t.y+'" stroke="#dfe6e9"/><text x="73" y="'+(t.y+4)+'" font-size="10" text-anchor="end" fill="#536673">'+numero(t.valor,t.valor%1===0?0:2)+'</text>').join('')+
      '<line x1="80" x2="650" y1="'+grafica.cero+'" y2="'+grafica.cero+'" stroke="#536673"/>'+
      grafica.puntos.map(p=>'<rect x="'+(p.x-grafica.barra-1)+'" y="'+p.metaY+'" width="'+grafica.barra+'" height="'+p.metaH+'" fill="#386887"/><rect x="'+(p.x+1)+'" y="'+p.realY+'" width="'+grafica.barra+'" height="'+p.realH+'" fill="#079f92"/><text x="'+p.x+'" y="149" text-anchor="middle" font-size="10" fill="#536673">#'+p.f.proceso.processId+'</text>').join('')+'</svg>';
    return {
      pageSize:'A4',pageMargins:[36,46,36,44],
      defaultStyle:{fontSize:9.5,color:tinta,lineHeight:1.13},
      header:{columns:[{text:'ICAP  /  PARAGON',color:verde,bold:true},{text:'HISTÓRICO DE RECETAS',alignment:'right',color:gris}],margin:[36,20,36,0],fontSize:9},
      footer:(pagina,total)=>({columns:[{text:'Generado: '+fecha.toLocaleString('es-MX'),color:gris},{text:'Página '+pagina+' de '+total,alignment:'right',color:gris}],margin:[36,13,36,0],fontSize:8}),
      content:[
        {text:'Resumen de producción',bold:true,fontSize:23,color:tinta},
        {text:d.receta,fontSize:14,bold:true,color:verde,margin:[0,4,0,3]},
        {text:'Receta: '+d.id+'  |  '+d.tanque+'  |  '+d.periodo, color:gris,margin:[0,0,0,10]},
        {text:'Variable: '+m.nombre+' ('+m.unidad+')',fontSize:11,bold:true,margin:[0,0,0,9]},
        ...(d.limitado?[{text:'Consulta limitada: solo se resumen los folios recibidos que coinciden con los filtros.',bold:true,color:'#875b0a',margin:[0,0,0,8]} as Content]:[]),
        {columns:tarjetas.map(k=>({stack:[
          {text:k.label,color:gris,fontSize:9},{text:k.value,bold:true,fontSize:20,color:k.color,margin:[0,3,0,2]},
          {text:k.detail,color:gris,fontSize:8}
        ]})),columnGap:10},
        titulo('Resultado de las preparaciones evaluadas'),
        nota(r.comparables+' de '+r.total+' preparaciones con ambos datos de '+m.nombre.toLowerCase()+'. '+r.conteos.sinDatos+' excluidas por datos insuficientes.'),
        {canvas:segmentos.length?segmentos:[{type:'rect',x:0,y:0,w:523,h:11,color:pista}],margin:[0,2,0,6]},
        ...ESTADOS.filter(e=>e.id!=='sinDatos').map(e=>({columns:[
          {canvas:[{type:'rect',x:0,y:2,w:8,h:8,color:e.color,r:2}],width:10},
          {text:e.nombre,width:155,bold:true},{text:e.limite,color:gris,width:'*'},{text:numero(r.conteos[e.id])+(r.comparables?' · '+numero(100*r.conteos[e.id]/r.comparables,1)+'%':''),width:90,bold:true,alignment:'right' as const}
        ],columnGap:6,margin:[0,3,0,3]} as Content)),
        nota('Cada preparación se clasifica por la diferencia porcentual entre la cantidad reportada y la programada de '+m.nombre.toLowerCase()+'. Los rangos de 2 % y 5 % son orientativos, no criterios de calidad.'),
        titulo('Programado vs. reportado · promedio por preparación'),
        nota(textoNumero(r.sinRegistro)+' preparaciones sin cantidad reportada; '+textoNumero(r.sinMeta)+' con cantidad programada no válida u otro dato no comparable.'),
        ...(r.comparables?[
          {columns:[{text:'Programado',width:100},{stack:[barra(r.mediaMeta??0,max,'#9caeb8',250)],width:250,margin:[0,2,0,0]},{text:numero(r.mediaMeta,2)+' '+m.unidad,bold:true,alignment:'right',width:'*'}],columnGap:5,margin:[0,4,0,4]} as Content,
          {columns:[{text:'Reportado',width:100},{stack:[barra(r.mediaReal??0,max,'#188879',250)],width:250,margin:[0,2,0,0]},{text:numero(r.mediaReal,2)+' '+m.unidad,bold:true,alignment:'right',width:'*'}],columnGap:5,margin:[0,4,0,4]} as Content,
          {text:'Diferencia del promedio: '+textoDiferencia(diferencia,m.unidad),bold:true,color:verde,margin:[0,6,0,2]} as Content,
          nota(textoMuestra(r,m)+' La diferencia indica cuánta cantidad de más o de menos hubo en promedio por preparación. No es la diferencia acumulada de todas las preparaciones.'),
        ]:[nota('Ninguna preparación tiene cantidad programada mayor que cero y cantidad reportada de '+m.nombre.toLowerCase()+'. No es posible calcular el promedio ni la diferencia entre ambas cantidades.')]),
        ...(grafica.filas.length?[
          titulo(m.nombre+' · Programado vs. reportado por folio'),
          nota('Últimas '+grafica.filas.length+' preparaciones con ambos datos · '+m.unidad+' · De la más antigua a la más reciente.'),
          {columns:[{canvas:[{type:'rect',x:0,y:2,w:9,h:9,color:'#386887'}],width:10},{text:'Programado',width:60},{canvas:[{type:'rect',x:0,y:2,w:9,h:9,color:'#079f92'}],width:10},{text:'Reportado',width:'auto'}],columnGap:5,fontSize:9} as Content,
          {svg:barrasSvg,width:510,margin:[0,4,0,0]} as Content
        ]:[]),
        {text:'Diferencias y actividad',fontSize:19,bold:true,pageBreak:'before'},
        ...(r.comparables?[
          titulo('Diferencias por folio (%)'),
          nota('Últimas '+des.filas.length+' preparaciones evaluadas. Positivo = de más; negativo = de menos. Líneas punteadas: ±5 %.'),
          {svg:svgDes,width:510} as Content,
          {text:numero(r.conteos.alta)+' de '+numero(r.comparables)+' evaluadas registraron una diferencia superior al 5 % ('+numero(100*r.conteos.alta/r.comparables,1)+' %).',bold:true,color:tinta} as Content,
          nota(op.arriba+' preparaciones de más, '+op.abajo+' de menos y '+op.iguales+' exactamente iguales a lo programado, entre las evaluadas.'),
          titulo('Preparaciones con mayor diferencia porcentual'),
          tabla(['Folio','Tanque','Programado','Reportado','Diferencia (%)'],op.mayores.map(f=>['#'+f.proceso.processId,f.proceso.tankName,numero(f.meta,2),numero(f.real,2),textoPorcentaje(f.porcentaje)]),[52,'*',90,90,90],[2,3,4]),
          nota('Cantidades en '+m.unidad+'. Orden: magnitud de la diferencia, sin importar el signo.')
        ]:[]),

        ...(r.comparables?[{text:'Actividad y comparación de variables',fontSize:19,bold:true,pageBreak:'before'} as Content]:[]),
        titulo('Preparaciones por '+r.periodoUnidad),
        nota(r.periodosTotales>12?'Últimos 12 periodos con registros.':'Periodos con registros.'),
        ...barrasGrupo(r.actividad,true),
        titulo('Preparaciones por tanque'),
        ...barrasGrupo(r.tanques,false),
        titulo('Resumen de todas las variables'),
        tabla(['Variable','Con ambos datos','Programado prom.','Reportado prom.','Diferencia grande'],d.todas.map(v=>[
          v.metrica.nombre+' ('+v.metrica.unidad+')',numero(v.resumen.comparables)+' de '+numero(v.resumen.total),
          numero(v.resumen.mediaMeta,2),numero(v.resumen.mediaReal,2),
          v.resumen.comparables?numero(v.resumen.conteos.alta):'Sin comparación'
        ]),['*',90,95,95,86],[1,2,3,4]),
        nota('Para comparar una variable, la preparación debe tener cantidad programada mayor que cero y cantidad reportada. Si falta alguna, no se incluye en sus promedios ni en la clasificación de diferencias.')
      ]
    };
  }
}
