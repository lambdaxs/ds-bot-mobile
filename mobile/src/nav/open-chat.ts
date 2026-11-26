import { CommonActions, StackActions, type NavigationAction, type NavigationState, type PartialState } from '@react-navigation/core'
import type { ChatTarget } from '../screens/TeamList.tsx'

type OpenChatNav = {
  dispatch: (action: NavigationAction) => void
  getState?: () => NavigationState | PartialState<NavigationState> | undefined
}

// Opens a chat from either the root tabs, a modal sheet (Needs / Settings), a pushed
// detail screen, or the top NoticeBanner. Keeps `Tabs` at the root when `Chat` is not
// yet in the stack, and pops/updates `Chat` in place when it already is.
export function openChat(navigation: OpenChatNav, target?: ChatTarget) {
  const routes = navigation.getState?.()?.routes
  const hasChat = Array.isArray(routes) && routes.some(route => route.name === 'Chat')
  const topName = Array.isArray(routes) && routes.length > 0 ? routes[routes.length - 1]?.name : undefined
  if (!hasChat && topName === 'Tabs') {
    navigation.dispatch(CommonActions.navigate('Chat', target))
    return
  }
  navigation.dispatch(StackActions.popTo('Chat', target, target === undefined ? { merge: true } : undefined))
}

type StateLike = NavigationState | PartialState<NavigationState> | undefined

// Which chat is currently visible on top of the root stack, accounting for the
// launch state before explicit route params are set (where Chat falls back to the
// first Main Bot).
export function activeChatTarget(state: StateLike, fallbackBotId?: string): ChatTarget | undefined {
  const index = state?.index ?? 0
  const top = state?.routes?.[index]
  if (top?.name !== 'Chat') return undefined
  const params = top.params as Partial<ChatTarget> | undefined
  if ((params?.kind === 'bot' || params?.kind === 'room' || params?.kind === 'agent') && typeof params.id === 'string' && params.id !== '') {
    return { kind: params.kind, id: params.id }
  }
  return fallbackBotId ? { kind: 'bot', id: fallbackBotId } : undefined
}
