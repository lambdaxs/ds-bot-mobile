// The plugin panels this team installed: they are web apps, so the phone opens them in
// the panel screen's WebView. Ids match the desktop sidebar's panel ids.
export interface Panel {
  id: string
  label: string
  desc: string
  icon: 'book' | 'chart' | 'games' | 'cloud' | 'activity' | 'music'
  tint: string
}

export const PANELS: Panel[] = [
  { id: 'knowledge-base', label: '知识库', desc: '笔记、搜索、图片', icon: 'book', tint: '#3b82f6' },
  { id: 'home-dashboard', label: '家庭看板', desc: '网络与设备状态', icon: 'chart', tint: '#10b981' },
  { id: 'games', label: '游戏库', desc: '冰雪友情、英雄时代', icon: 'games', tint: '#8b5cf6' },
  { id: 'cloud-drive', label: '云盘', desc: '文件、分享、打印', icon: 'cloud', tint: '#0ea5e9' },
  { id: 'ops-board', label: '运维大盘', desc: '项目与服务体检', icon: 'activity', tint: '#f59e0b' },
  { id: 'music', label: '音乐', desc: '云盘里的音乐库', icon: 'music', tint: '#ec4899' },
]
