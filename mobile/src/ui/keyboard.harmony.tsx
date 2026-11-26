import type { ReactNode } from 'react'
import { KeyboardAvoidingView as RNKeyboardAvoidingView, type KeyboardAvoidingViewProps } from 'react-native'

export function KeyboardProvider({ children }: { children: ReactNode }) {
  return <>{children}</>
}

export function KeyboardAvoidingView({ behavior = 'height', ...rest }: KeyboardAvoidingViewProps) {
  return <RNKeyboardAvoidingView behavior={behavior} {...rest} />
}
