import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import { ComponentsService } from '../../components.service';
import { AuthService } from '../../auth.service';
import { ComponentesModalComponent } from './componentes-modal.component';

describe('ComponentesModalComponent - Empuje con agua', () => {
  let component: ComponentesModalComponent;
  let fixture: ComponentFixture<ComponentesModalComponent>;
  let data: any;
  let service: jasmine.SpyObj<ComponentsService>;

  beforeEach(async () => {
    data = {
      id: 'TEST01', name: 'Prueba', type: 1, version: 2, t01: true,
      waterPush: true, agitationDuration: 'PT0S', agitationDuration2: 'PT0S'
    };
    service = jasmine.createSpyObj('ComponentsService', [
      'obtenerComponentes', 'obtenerComponentesCompleto', 'guardaComponente'
    ]);
    service.obtenerComponentes.and.returnValue(of({ data: [] } as any));
    service.obtenerComponentesCompleto.and.callFake(() => of({ data } as any));
    service.guardaComponente.and.returnValue(of({} as any));

    await TestBed.configureTestingModule({
      imports: [ComponentesModalComponent, NoopAnimationsModule],
      providers: [
        MessageService,
        { provide: ComponentsService, useValue: service },
        { provide: AuthService, useValue: { isOperador: () => false } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ComponentesModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  async function render(): Promise<HTMLInputElement> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('#empujeAgua');
  }

  async function load(): Promise<HTMLInputElement> {
    component.id = 'TEST01';
    component.obtenerComponentesCompleto();
    component.modoChange('paragon');
    return render();
  }

  it('carga el valor y permite editar y guardar true o false', async () => {
    const check = await load();
    expect(check.checked).toBeTrue();
    expect(check.disabled).toBeFalse();
    check.click();
    await render();
    (component as any).guardarComponente$().subscribe();
    expect(service.guardaComponente.calls.mostRecent().args[0].waterPush).toBeFalse();
    check.click();
    await render();
    (component as any).guardarComponente$().subscribe();
    expect(service.guardaComponente.calls.mostRecent().args[0].waterPush).toBeTrue();
    expect(service.guardaComponente.calls.mostRecent().args[0].version).toBe(3);
  });

  it('mantiene el valor guardado al editar Prebatch 1 y deshabilita el check', async () => {
    await load();
    component.modoChange('prebatch1');
    const check = await render();
    expect(check.disabled).toBeTrue();
    (component as any).guardarComponente$().subscribe();
    expect(service.guardaComponente.calls.mostRecent().args[0].waterPush).toBeTrue();
  });

  it('inicia desmarcado para datos sin la bandera y luego limpia el formulario', async () => {
    delete data.waterPush;
    const check = await load();
    expect(check.checked).toBeFalse();
    check.click();
    await render();
    component.inicializaComponentes();
    const reset = await render();
    expect(reset.checked).toBeFalse();
    expect(reset.disabled).toBeTrue();
  });

  it('respeta la lectura del operador y permite el check en líquidos para usuarios autorizados', async () => {
    data.type = 2;
    data.t01 = false;
    data.ibc = true;
    const check = await load();
    expect(check.disabled).toBeFalse();
    component.soloLectura = true;
    expect((await render()).disabled).toBeTrue();
    expect(check.checked).toBeTrue();
  });
});
