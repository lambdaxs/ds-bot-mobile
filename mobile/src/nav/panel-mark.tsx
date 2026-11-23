import { createElement as h } from 'react'
import Svg, { Circle, Path, Rect } from 'react-native-svg'

// The six plugin marks, drawn to the same grid as the other icons (viewBox 20x20,
// 1.6 stroke, round caps) so the discover grid reads as one family.
export function PanelMark({ kind, size = 24, color = '#333' }: { kind: 'book' | 'chart' | 'games' | 'cloud' | 'activity' | 'music'; size?: number; color?: string }) {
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
  }
}
