import { createElement as h } from 'react'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import type { PanelIconKind } from './panels.ts'

// Plugin panel icons, drawn to the same 20x20 grid (1.6 stroke, round caps) so
// both known and dynamically discovered DSH plugins read as one family.
export function PanelMark({ kind, size = 24, color = '#333' }: { kind: PanelIconKind | string; size?: number; color?: string }) {
  const common = { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', stroke: color, strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (kind) {
    case 'book':
      return h(Svg, common, h(Path, { d: 'M4 3.5h6a2 2 0 0 1 2 2v11H6a2 2 0 0 0-2 2z' }), h(Path, { d: 'M12 5.5a2 2 0 0 1 2-2h2v13h-2a2 2 0 0 0-2 2' }))
    case 'chart':
      return h(Svg, common, h(Path, { d: 'M3.5 16.5V4' }), h(Path, { d: 'M3.5 16.5H17' }), h(Path, { d: 'M6.5 13l3-4 2.5 2.5L16 6' }))
    case 'games':
      return h(Svg, common, h(Rect, { x: 2.5, y: 6.5, width: 15, height: 9, rx: 4.5 }), h(Path, { d: 'M6.5 11h3M8 9.5v3' }), h(Circle, { cx: 13.5, cy: 10.5, r: 0.9, fill: color, stroke: 'none' }), h(Circle, { cx: 15.5, cy: 12.2, r: 0.9, fill: color, stroke: 'none' }))
    case 'cloud':
      return h(Svg, common, h(Path, { d: 'M6 15.5h8a3.5 3.5 0 0 0 .3-7 4.8 4.8 0 0 0-9.2-.6A3.6 3.6 0 0 0 6 15.5z' }))
    case 'activity':
      return h(Svg, common, h(Path, { d: 'M2.5 11h3.5l2-5 3 10 2.5-6.5 1.7 3.5h2.3' }))
    case 'music':
      return h(Svg, common, h(Circle, { cx: 6.5, cy: 14, r: 2.2 }), h(Circle, { cx: 14, cy: 12, r: 2.2 }), h(Path, { d: 'M8.7 14V6.5l7.5-2V12' }))
    case 'terminal':
      return h(Svg, common, h(Rect, { x: 2.8, y: 4, width: 14.4, height: 12, rx: 2.5 }), h(Path, { d: 'M6 8.5l2.5 2-2.5 2M10.5 12.5h3.5' }))
    case 'folder':
      return h(Svg, common, h(Path, { d: 'M3 6.2a1.7 1.7 0 0 1 1.7-1.7h3.6l1.7 1.8h5.3A1.7 1.7 0 0 1 17 8v6.8a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 14.8z' }))
    case 'globe':
      return h(Svg, common, h(Circle, { cx: 10, cy: 10, r: 6.8 }), h(Path, { d: 'M3.4 10h13.2M10 3.2c2.2 2.1 2.2 11.5 0 13.6M10 3.2c-2.2 2.1-2.2 11.5 0 13.6' }))
    case 'sparkles':
      return h(Svg, common, h(Path, { d: 'M10 3.2l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z' }), h(Path, { d: 'M15.8 3.6v2.4M14.6 4.8h2.4' }))
    default:
      return h(Svg, common, h(Rect, { x: 3.2, y: 3.2, width: 5.4, height: 5.4, rx: 1.4 }), h(Rect, { x: 11.4, y: 3.2, width: 5.4, height: 5.4, rx: 1.4 }), h(Rect, { x: 3.2, y: 11.4, width: 5.4, height: 5.4, rx: 1.4 }), h(Rect, { x: 11.4, y: 11.4, width: 5.4, height: 5.4, rx: 1.4 }))
  }
}
