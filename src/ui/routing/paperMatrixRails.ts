import { trackLeftCalc as baseLeft, trackWidthCalc as baseWidth } from '../sliderSystem';
/** The value stays visible beside the editable rail. The exact same reserved
 * width is applied to pointer hit geometry, including dual-range handles. */
export const trackLeftCalc=(norm:number)=>baseLeft(norm).replace('100%', '(100% - var(--cp-rail-reserve, 0px))');
export const trackWidthCalc=(norm:number)=>baseWidth(norm).replace('100%', '(100% - var(--cp-rail-reserve, 0px))');
export function paperTrackRect(element:HTMLElement):DOMRect {
  const box=element.getBoundingClientRect();
  const reserve=Number.parseFloat(getComputedStyle(element).getPropertyValue('--cp-rail-reserve'))||0;
  return new DOMRect(box.x,box.y,Math.max(1,box.width-reserve),box.height);
}
