// PrimeNG 17 registra Escape al abrir cada p-dialog, no al cambiar closeOnEscape.
// El formulario padre no debe recibir la misma tecla que su confirmación/lista.
const childOverlaySelector = '.icap-layer-confirm, .p-dropdown-panel, .p-datepicker:not(.p-datepicker-inline), .p-overlaypanel, .p-autocomplete-panel, .p-multiselect-panel';

export function hasChildOverlay(event: KeyboardEvent): boolean {
  const target = event.target;
  return (target instanceof Element && !!target.closest(childOverlaySelector)) ||
    !!document.querySelector(childOverlaySelector);
}
