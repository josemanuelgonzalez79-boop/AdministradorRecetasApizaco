import { Injectable } from '@angular/core';
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';

interface Resumen {
  id: string;
  receta: string;
  periodo: string;
  tanque: string;
  limitado: boolean;
  indicadores: {titulo: string; valor: string; unidad: string; nota: string}[];
  promedios: string[][];
  tanques: string[][];
  agua: string;
  reglas: string;
}

@Injectable({ providedIn: 'root' })
export class HistoricoPdfService {
  async descargar(datos: Resumen): Promise<void> {
    const fecha = new Date();
    const [motor, fuentes] = await Promise.all([
      import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')
    ]);
    const vfs = (fuentes.default ?? fuentes) as unknown as Record<string,string>;
    const pdf = (motor.default ?? motor).createPdf(this.documento(datos,fecha), undefined, undefined, vfs);
    const nombre = datos.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    await new Promise<void>(resolve => pdf.download('Historico_' + nombre + '_' +
      fecha.toISOString().slice(0,10) + '.pdf', resolve));
  }

  private documento(d: Resumen, fecha: Date): TDocumentDefinitions {
    const verde = '#006958';
    const tabla = (titulo: string, campos: string[], filas: string[][]): Content => ({
      margin: [0,16,0,6],
      table: {
        widths: ['*', 74, 78, 70, 125], headerRows: 2, dontBreakRows: true,
        body: [
          [{text: titulo, colSpan: 5, bold:true, fontSize:13, color:verde}, '', '', '', ''],
          ...[campos, ...filas].map((fila, i) => fila.map((text,j) => ({
            text, bold: !i, alignment: j ? 'right' as const : 'left' as const,
            fillColor: i ? '#ffffff' : '#e8f4ef', margin: [0,4,0,4] as [number,number,number,number]
          })))
        ]
      },
      layout: { vLineWidth: () => 0, hLineWidth: () => 0.5, hLineColor: () => '#ccdad8' }
    });
    return {
      pageSize: 'A4', pageMargins:[36,46,36,48],
      defaultStyle: {fontSize:9, color:'#193541', lineHeight:1.2},
      header: {text:'ICAP     /     PARAGON                                          HISTÓRICO DE RECETAS',
        color: verde, bold:true, margin:[36,20,36,0]},
      footer: (pagina,total) => ({text:'Generado el ' + fecha.toLocaleString('es-MX') +
        '      ·      Página ' + pagina + ' de ' + total, alignment:'right', margin:[36,12,36,0]}),
      content: [
        {text:d.receta, bold:true, fontSize:19},
        {text:'Receta ' + d.id + '     /     ' + d.periodo + '     /     Tanque: ' + d.tanque, margin:[0,5,0,12]},
        d.limitado ? {text:'Consulta limitada por el servidor. Se resumen únicamente los folios recibidos.',bold:true} : '',
        {columns:d.indicadores.map(k => ({stack:[
          {text:k.titulo,fontSize:8}, {text:k.valor + ' ' + k.unidad,bold:true,color:verde,fontSize:11},
          {text:k.nota,fontSize:8}
        ]})), columnGap:6},
        tabla('Promedios del proceso',['Variable','Meta','Reportado','Pares','Variación (n)'],d.promedios),
        'Pares = folios con meta y dato reportado. La variación media solo incluye metas positivas.',
        tabla('Desempeño por tanque',['Tanque','Folios','Masa kg (n)','Agua kg (n)','Var. de masa (n)'],d.tanques),
        'Entre paréntesis se indica cuántos folios aportan a cada promedio. Sin dato no equivale a cero.',
        {text:'Agua por tonelada     ' + d.agua,bold:true,margin:[0,14,0,6]},
        d.reglas
      ]
    };
  }
}
